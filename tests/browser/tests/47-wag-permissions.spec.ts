import { execFileSync } from "node:child_process";
import { test, expect } from "./fixtures";
import { BOOTSTRAP, CONTAINER, EMPLOYEE, PORT, WAG_DB_NAME } from "../lib/env.mjs";
import { sessionCookie } from "../lib/session.mjs";

function sql(statement: string, database = WAG_DB_NAME) {
  return execFileSync("podman", ["exec", "-i", CONTAINER, "psql", "-U", "postgres", "-d", database,
    "-q", "-tA", "-v", "ON_ERROR_STOP=1"], { input: statement, encoding: "utf8" }).trim();
}

test.describe("WAG controls CallOnGo entry", () => {
  test("revoking Calls blocks existing employee pages, reads and writes; restoring it reuses the same session", async ({ employeePage: page }) => {
    await page.goto("/dashboard/my");
    await expect(page).toHaveURL(/\/dashboard\/my$/);
    expect((await page.request.get("/api/calls/export")).status()).toBe(200);
    const before = sql("select remarks from bolna_assignments where id=1", "postgres");

    sql(`update public."VerifiedNumber" set "callDashboardAccess"=false where email='${EMPLOYEE.email}'`);
    expect((await page.request.get("/api/calls/export")).status()).toBe(401);
    expect((await page.request.get("/api/raw/export")).status()).toBe(401);
    expect((await page.request.patch("/api/my-work/assignments/1", { data: { remarks: "must not save", revision: 0 } })).status()).toBe(401);
    expect(sql("select remarks from bolna_assignments where id=1", "postgres")).toBe(before);
    await page.reload();
    await expect(page).toHaveURL(/\/$/);

    sql(`update public."VerifiedNumber" set "callDashboardAccess"=true where email='${EMPLOYEE.email}'`);
    await page.goto("/dashboard/my");
    await expect(page).toHaveURL(/\/dashboard\/my$/);
    expect((await page.request.get("/api/calls/export")).status()).toBe(200);
  });

  test("WAG deactivation blocks a CallOnGo admin and their user-management API", async ({ adminPage: page }) => {
    expect((await page.request.get("/api/users")).status()).toBe(200);
    sql('update public."VerifiedNumber" set is_active=false where email=\'admin@eval.test\'');
    expect((await page.request.get("/api/users")).status()).toBe(403);
    expect((await page.request.post("/api/users", { data: { email: "unwanted@eval.test", role: "admin" } })).status()).toBe(403);
    expect(sql("select count(*) from bolna_app_users where email='unwanted@eval.test'", "postgres")).toBe("0");
    await page.goto("/dashboard/team/access");
    await expect(page).toHaveURL(/\/$/);
  });

  for (const state of ["missing", "ambiguous"]) {
    test(`denies an active CallOnGo member with ${state === "ambiguous" ? "an" : "a"} ${state} WAG identity`, async ({ employeePage: page }) => {
      if (state === "missing") sql(`delete from public."VerifiedNumber" where email='${EMPLOYEE.email}'`);
      else sql(`insert into public."VerifiedNumber" select upper(email),is_active,"callDashboardAccess","adminAccess" from public."VerifiedNumber" where email='${EMPLOYEE.email}'`);
      expect((await page.request.get("/api/calls/export")).status()).toBe(401);
      await page.goto("/dashboard/my");
      await expect(page).toHaveURL(/\/$/);
    });
  }

  test("WAG admin inherits entry permission without changing their local employee role", async ({ employeePage: page }) => {
    sql(`update public."VerifiedNumber" set "callDashboardAccess"=false,"adminAccess"=true where email='${EMPLOYEE.email}'`);
    await page.goto("/dashboard/my");
    await expect(page).toHaveURL(/\/dashboard\/my$/);
    expect((await page.request.get("/api/calls/export")).status()).toBe(200);
    expect((await page.request.get("/api/users")).status()).toBe(403);
    await page.goto("/dashboard/team/access");
    await expect(page).toHaveURL(/\/dashboard\/my$/);
  });

  test("the CallOnGo access API cannot grant missing WAG permission", async ({ adminPage, browser }) => {
    sql('update public."VerifiedNumber" set "callDashboardAccess"=false where email=\'newstarter@eval.test\'');
    expect((await adminPage.request.post("/api/users", { data: { email: "newstarter@eval.test", role: "admin", active: true } })).status()).toBe(200);
    const context = await browser.newContext();
    try {
      await context.addCookies([sessionCookie("newstarter@eval.test", PORT) as never]);
      expect((await context.request.get("/api/users")).status()).toBe(403);
      sql('update public."VerifiedNumber" set "callDashboardAccess"=true where email=\'newstarter@eval.test\'');
      expect((await context.request.get("/api/users")).status()).toBe(200);
    } finally { await context.close(); }
  });

  test("bootstrap cannot bypass WAG after every local admin is removed", async ({ browser }) => {
    sql("delete from bolna_app_users where role='admin'", "postgres");
    sql(`update public."VerifiedNumber" set "callDashboardAccess"=false where email='${BOOTSTRAP.email}'`);
    const context = await browser.newContext();
    try {
      await context.addCookies([sessionCookie(BOOTSTRAP.email, PORT) as never]);
      expect((await context.request.get("/api/users")).status()).toBe(403);
      const page = await context.newPage();
      await page.goto("/dashboard");
      await expect(page).toHaveURL(/\/$/);
    } finally { await context.close(); }
  });

  test("unavailable WAG lookup denies an existing session and recovers without cached grants", async ({ adminPage: page }) => {
    expect((await page.request.get("/api/users")).status()).toBe(200);
    expect((await page.request.get("/api/health")).status()).toBe(200);
    sql('revoke select (email,is_active,"callDashboardAccess","adminAccess") on public."VerifiedNumber" from callongo_wag_reader');
    try {
      const health = await page.request.get("/api/health");
      expect(health.status()).toBe(503);
      expect(await health.json()).toMatchObject({ ok: false, db: "up", wag: "unavailable" });
      expect((await page.request.get("/api/users")).status()).toBe(403);
      await page.goto("/dashboard/team/access");
      await expect(page).toHaveURL(/\/$/);
    } finally {
      sql('grant select (email,is_active,"callDashboardAccess","adminAccess") on public."VerifiedNumber" to callongo_wag_reader');
    }
    expect((await page.request.get("/api/users")).status()).toBe(200);
    expect(await (await page.request.get("/api/health")).json()).toMatchObject({ ok: true, wag: "up" });
  });

  test("revoking access after preview blocks both single and round-robin saves and preserves ownership", async ({ adminPage: page }) => {
    const body = { entity_type: "record", assignee: EMPLOYEE.email, filters: { q: "Latha" } };
    const preview = await page.request.post("/api/assignments/preview", { data: body });
    expect(preview.status()).toBe(200);
    const { previewHash } = await preview.json();
    const owners = () => sql("select id,assignee,state,revision from bolna_assignments order by id", "postgres");
    const before = owners();
    sql(`update public."VerifiedNumber" set "callDashboardAccess"=false where email='${EMPLOYEE.email}'`);
    const roundRobin = { entity_type: "call", assignees: ["raj@eval.test", EMPLOYEE.email], filters: {}, reassign: true };
    for (const data of [{ ...body, previewHash }, roundRobin]) {
      for (const path of ["/api/assignments/preview", "/api/assignments"]) {
        const response = await page.request.post(path, { data });
        expect(response.status()).toBe(409);
        expect((await response.json()).code).toBe("CALLER_UNAVAILABLE");
      }
    }
    expect(owners()).toBe(before);
    expect(sql("select count(*) from bolna_assignment_batches", "postgres")).toBe("0");
    for (const grid of ["raw", "calls"]) {
      await page.goto("/dashboard/" + grid);
      await page.locator(".btn-assign").click();
      const options = page.getByRole("dialog").locator("select option");
      await expect(options.filter({ hasText: "Raj Eval" })).toHaveCount(1);
      await expect(options.filter({ hasText: "Priya Eval" })).toHaveCount(0);
    }
    await page.goto("/dashboard/team/access");
    const person = page.locator(".person").filter({ hasText: EMPLOYEE.email });
    await expect(person).toContainText("No WAG Calls access");
    await expect(person).toContainText("2 open");
    sql(`update public."VerifiedNumber" set "callDashboardAccess"=true where email='${EMPLOYEE.email}'`);
    expect((await page.request.post("/api/assignments", { data: body })).status()).toBe(200);
  });

  test("inactive WAG accounts cannot receive reopened tasks, but admins can still unassign", async ({ adminPage: page }) => {
    const bulk = { action: "reopen", ids: ["2"] };
    const initial = await (await page.request.post("/api/assignments/bulk", { data: bulk })).json();
    expect(initial.eligible).toBe(1);
    sql(`update public."VerifiedNumber" set is_active=false where email='${EMPLOYEE.email}'`);
    const preview = await page.request.post("/api/assignments/bulk", { data: bulk });
    expect(await preview.json()).toMatchObject({ eligible: 0, skippedInactive: 1 });
    expect((await page.request.patch("/api/assignments/bulk", { data: { ...bulk, previewHash: initial.previewHash } })).status()).toBe(409);
    const employee = encodeURIComponent(EMPLOYEE.email);
    for (const path of ["/api/assignments/2", "/api/my-work/assignments/2?employee=" + employee]) {
      const response = await page.request.patch(path, { data: { state: "open", revision: 0 } });
      expect((await response.json()).code).toBe("CALLER_UNAVAILABLE");
    }
    const move = await page.request.post("/api/board/move?employee=" + employee, {
      data: { tasks: [{ id: "2", revision: 0 }], stage: "inbound" },
    });
    expect((await move.json()).code).toBe("CALLER_UNAVAILABLE");
    expect(sql("select state from bolna_assignments where id=2", "postgres")).toBe("done");
    expect((await page.request.delete("/api/assignments/1")).status()).toBe(200);
  });
});
