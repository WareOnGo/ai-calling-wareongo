import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasWagCallAccess, wagCallEmails, wagDatabaseConfig, wagReady } from "./wag-access";

const mocks = vi.hoisted(() => ({ query: vi.fn(), on: vi.fn(), pool: vi.fn() }));
vi.mock("pg", () => ({ Pool: class {
  query = mocks.query;
  on = mocks.on;
  constructor(config: unknown) { mocks.pool(config); }
} }));

const allowed = { email: "caller@example.com", is_active: true, callDashboardAccess: true, adminAccess: false };
const resetPool = () => { delete (globalThis as { __wagAuthPool?: unknown }).__wagAuthPool; };

beforeEach(() => {
  vi.resetAllMocks();
  resetPool();
  vi.stubEnv("WAG_DATABASE_URL", "postgres://test:test@127.0.0.1/wag_test");
  vi.stubEnv("ADMIN_EMAILS", "");
  mocks.query.mockResolvedValue({ rows: [allowed] });
});
afterEach(() => { resetPool(); vi.unstubAllEnvs(); });

describe("WAG Calls permission", () => {
  it("reads the current roster using an exact, case-insensitive email match", async () => {
    expect(await hasWagCallAccess(" Caller@Example.com ")).toBe(true);
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining("where lower(email) = any($1::text[])"), [["caller@example.com"]]);
  });

  it.each([
    ["missing identity", []],
    ["ambiguous identity", [allowed, allowed]],
    ["inactive identity", [{ ...allowed, is_active: false, adminAccess: true }]],
    ["no Calls grant", [{ ...allowed, callDashboardAccess: false }]],
    ["unknown active status", [{ ...allowed, is_active: null }]],
    ["nonboolean grant", [{ ...allowed, callDashboardAccess: "true" }]],
  ])("denies %s", async (_label, rows) => {
    mocks.query.mockResolvedValue({ rows });
    expect(await hasWagCallAccess("caller@example.com")).toBe(false);
  });

  it("WAG admins inherit Calls permission", async () => {
    mocks.query.mockResolvedValue({ rows: [{ ...allowed, callDashboardAccess: false, adminAccess: true }] });
    expect(await hasWagCallAccess("caller@example.com")).toBe(true);
  });

  it("ignores stale copies of WAG administrator emails", async () => {
    vi.stubEnv("WAG_ADMIN_EMAILS", " Caller@Example.com , another@example.com");
    mocks.query.mockResolvedValue({ rows: [{ ...allowed, callDashboardAccess: false }] });
    expect(await hasWagCallAccess("caller@example.com")).toBe(false);
  });

  it("checks a whole selection once and excludes duplicates even with one active match", async () => {
    const other = { ...allowed, email: "other@example.com" };
    mocks.query.mockResolvedValue({ rows: [allowed, other, { ...allowed, is_active: false }, allowed] });
    const emails = await wagCallEmails([allowed.email, other.email, " Other@example.com ", "missing@example.com"]);
    expect([...emails]).toEqual([other.email]);
    expect(mocks.query).toHaveBeenCalledOnce();
  });

  it("marks a missing connection, failed lookup or empty roster as unavailable", async () => {
    vi.stubEnv("WAG_DATABASE_URL", "");
    expect(await wagReady()).toBe(false);
    vi.stubEnv("WAG_DATABASE_URL", "postgres://test:test@127.0.0.1/wag_test");
    mocks.query.mockRejectedValueOnce(new Error("lookup error")).mockResolvedValueOnce({ rows: [] });
    expect(await wagReady()).toBe(false);
    expect(await wagReady()).toBe(false);
    expect(await wagReady()).toBe(true);
  });

  it("CallOnGo's bootstrap admin list cannot grant WAG access", async () => {
    vi.stubEnv("ADMIN_EMAILS", "caller@example.com");
    mocks.query.mockResolvedValue({ rows: [{ ...allowed, callDashboardAccess: false }] });
    expect(await hasWagCallAccess("caller@example.com")).toBe(false);
  });

  it("reuses connections while observing a revoke on the very next lookup", async () => {
    expect(await hasWagCallAccess("caller@example.com")).toBe(true);
    mocks.query.mockResolvedValue({ rows: [{ ...allowed, callDashboardAccess: false }] });
    expect(await hasWagCallAccess("caller@example.com")).toBe(false);
    expect(mocks.pool).toHaveBeenCalledOnce();
    expect(mocks.query).toHaveBeenCalledTimes(2);
  });

  it("reports failed lookups without leaking driver connection details or granting access", async () => {
    mocks.query.mockRejectedValue(new Error("connection failed postgres://private:secret@database"));
    await expect(hasWagCallAccess("caller@example.com")).rejects.toThrow("WAG access lookup unavailable");
    mocks.query.mockResolvedValue({ rows: [allowed] });
    expect(await hasWagCallAccess("caller@example.com")).toBe(true);
  });

  it("does not query for an empty identity", async () => {
    expect(await hasWagCallAccess(" ")).toBe(false);
    expect(mocks.pool).not.toHaveBeenCalled();
  });
});

describe("WAG connection configuration", () => {
  it("requires the WAG connection and never falls back to the caller database", () => {
    expect(() => wagDatabaseConfig({ DATABASE_URL: "postgres://caller/db" })).toThrow("WAG_DATABASE_URL is required");
  });

  it.each(["invalid", "https://example.com"])("rejects invalid database configuration: %s", value => {
    expect(() => wagDatabaseConfig({ WAG_DATABASE_URL: value })).toThrow("Invalid WAG_DATABASE_URL");
  });

  it("verifies remote TLS even when the caller database or URL disables it", () => {
    const config = wagDatabaseConfig({
      WAG_DATABASE_URL: "postgres://reader:fixture@remote.example/db?sslmode=disable&sslrootcert=bad&pgbouncer=true&connection_limit=30",
      DATABASE_SSL: "insecure", DATABASE_SSL_CA: "unrelated CA", WAG_DATABASE_SSL_CA: "WAG\\nCA",
    });
    expect(config.ssl).toEqual({ rejectUnauthorized: true, ca: "WAG\nCA" });
    expect(new URL(config.connectionString!).search).toBe("");
    expect(config.connectionTimeoutMillis).toBeLessThanOrEqual(5_000);
    expect(config.statement_timeout).toBeLessThanOrEqual(5_000);
  });

  it("supports disposable loopback PostgreSQL without TLS", () => {
    expect(wagDatabaseConfig().ssl).toBe(false);
  });
});
