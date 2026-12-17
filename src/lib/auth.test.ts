import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canSignIn, getCurrentUser, getCurrentAdmin } from "./auth";
import { makeToken, verifyToken } from "./session";
import { GET } from "../app/api/auth/google/callback/route";
import { GET as usersApi, POST as updateUserApi } from "../app/api/users/route";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  countActiveAdmins: vi.fn(),
  hasWagCallAccess: vi.fn(),
  listUsers: vi.fn(),
  upsertUser: vi.fn(),
  cookies: { get: vi.fn(), set: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/lib/users", () => ({ getUser: mocks.getUser, countActiveAdmins: mocks.countActiveAdmins,
  listUsers: mocks.listUsers, upsertUser: mocks.upsertUser }));
vi.mock("./wag-access", () => ({ hasWagCallAccess: mocks.hasWagCallAccess }));
vi.mock("next/headers", () => ({ cookies: async () => mocks.cookies }));

const email = "admin@example.com";
const secret = "test-session-secret";
const request = () => new Request("https://dashboard.example.com/api/auth/google/callback?code=test-code&state=test-state", {
  headers: { host: "dashboard.example.com" },
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("ADMIN_EMAILS", email);
  vi.stubEnv("SESSION_SECRET", secret);
  vi.stubEnv("GOOGLE_CLIENT_ID", "test-client");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-google-secret");
  mocks.getUser.mockResolvedValue({ email, name: "Admin", role: "admin", active: true });
  mocks.countActiveAdmins.mockResolvedValue(1);
  mocks.hasWagCallAccess.mockResolvedValue(true);
  mocks.listUsers.mockResolvedValue([]);
  mocks.cookies.get.mockImplementation((name: string) => name === "bp_oauth_state" ? { value: "test-state" } : undefined);
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json({ access_token: "test-google-token" }))
    .mockResolvedValueOnce(Response.json({ email, email_verified: true })));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("WAG permission gate", () => {
  const session = () => mocks.cookies.get.mockImplementation((name: string) =>
    name === "bp_session" ? { value: makeToken(email, secret) } : undefined);

  it.each(["admin", "employee"])("denies a local %s at login without WAG permission", async role => {
    mocks.getUser.mockResolvedValue({ email, name: "Caller", role, active: true });
    mocks.hasWagCallAccess.mockResolvedValue(false);
    const response = await GET(request());
    expect(new URL(response.headers.get("location")!).searchParams.get("error")).toBe("not_allowed");
    expect(mocks.cookies.set).not.toHaveBeenCalled();
    expect(mocks.getUser).not.toHaveBeenCalled();
  });

  it("bootstrap cannot bypass WAG permission", async () => {
    mocks.getUser.mockResolvedValue(null);
    mocks.countActiveAdmins.mockResolvedValue(0);
    mocks.hasWagCallAccess.mockResolvedValue(false);
    expect(await canSignIn(email)).toBe(false);
    expect(mocks.countActiveAdmins).not.toHaveBeenCalled();
  });

  it("bootstrap still works when WAG permits it and there is no local admin", async () => {
    mocks.getUser.mockResolvedValue(null);
    mocks.countActiveAdmins.mockResolvedValue(0);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await canSignIn(email)).toBe(true);
  });

  it("revocation blocks the same signed session and admin read/write APIs on the next request", async () => {
    session();
    expect((await usersApi()).status).toBe(200);
    mocks.listUsers.mockClear();
    mocks.hasWagCallAccess.mockResolvedValue(false);
    expect(await getCurrentUser()).toBeNull();
    expect((await usersApi()).status).toBe(403);
    expect((await updateUserApi(new Request("https://dashboard.example.com/api/users", { method: "POST" }) as never)).status).toBe(403);
    expect(mocks.listUsers).not.toHaveBeenCalled();
    expect(mocks.upsertUser).not.toHaveBeenCalled();
    mocks.hasWagCallAccess.mockResolvedValue(true);
    expect((await usersApi()).status).toBe(200);
  });

  it("WAG access does not promote a local employee", async () => {
    session();
    mocks.getUser.mockResolvedValue({ email, name: "Caller", role: "employee", active: true });
    expect(await getCurrentUser()).toMatchObject({ email, isAdmin: false });
    expect(await getCurrentAdmin()).toBeNull();
    expect((await usersApi()).status).toBe(403);
  });

  it("employee view still narrows a local admin's access", async () => {
    mocks.cookies.get.mockImplementation((name: string) => name === "bp_session" ? { value: makeToken(email, secret) }
      : name === "bp_view" ? { value: `employee:${email}` } : undefined);
    expect(await getCurrentUser()).toMatchObject({ isAdmin: false, canSwitchView: true });
    expect((await usersApi()).status).toBe(403);
  });

  it("WAG lookup failure blocks both new logins and existing sessions", async () => {
    mocks.hasWagCallAccess.mockRejectedValue(new Error("WAG access lookup unavailable"));
    const response = await GET(request());
    expect(new URL(response.headers.get("location")!).searchParams.get("error")).toBe("access_unavailable");
    expect(mocks.cookies.set).not.toHaveBeenCalled();
    session();
    expect(await getCurrentUser()).toBeNull();
    expect((await usersApi()).status).toBe(403);
  });

  it("anonymous requests do not look up WAG permissions", async () => {
    expect(await getCurrentUser()).toBeNull();
    expect(mocks.hasWagCallAccess).not.toHaveBeenCalled();
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("access lookup failures", () => {
  it("does not treat a failed lookup as a missing account or use bootstrap access", async () => {
    const failure = new Error("self-signed certificate in certificate chain");
    mocks.getUser.mockRejectedValue(failure);
    await expect(canSignIn(email)).rejects.toBe(failure);
    expect(mocks.countActiveAdmins).not.toHaveBeenCalled();
  });

  it("keeps an existing session denied during a database outage", async () => {
    mocks.cookies.get.mockReturnValue({ value: makeToken(email, secret) });
    mocks.getUser.mockRejectedValue(new Error("database unavailable"));
    await expect(getCurrentUser()).resolves.toBeNull();
  });

  it("reports unavailable access checks without issuing a session", async () => {
    mocks.getUser.mockRejectedValue(new Error("self-signed certificate in certificate chain"));
    const response = await GET(request());
    expect(response.headers.get("location")).toBe("https://dashboard.example.com/?error=access_unavailable");
    expect(mocks.cookies.set).not.toHaveBeenCalled();
  });

  it.each([null, { email, name: "Admin", role: "admin", active: false }])("still rejects an absent or inactive account: %j", async row => {
    mocks.getUser.mockResolvedValue(row);
    const response = await GET(request());
    expect(new URL(response.headers.get("location")!).searchParams.get("error")).toBe("not_allowed");
    expect(mocks.cookies.set).not.toHaveBeenCalled();
  });

  it("admits an existing active admin and issues a valid session", async () => {
    const response = await GET(request());
    expect(response.headers.get("location")).toBe("https://dashboard.example.com/dashboard");
    expect(mocks.cookies.set).toHaveBeenCalledOnce();
    const [name, token] = mocks.cookies.set.mock.calls[0];
    expect(name).toBe("bp_session");
    expect(verifyToken(token, secret)).toBe(email);
  });
});
