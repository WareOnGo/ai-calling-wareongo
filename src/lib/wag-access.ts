import { Pool, type PoolConfig } from "pg";
import { databaseTls } from "./database-tls";

type WagAccess = { email: string; is_active: boolean; callDashboardAccess: boolean; adminAccess: boolean };
const globalForWag = globalThis as unknown as { __wagAuthPool?: Pool };

export function wagDatabaseConfig(env: Record<string, string | undefined> = process.env): PoolConfig {
  if (!env.WAG_DATABASE_URL) throw new Error("WAG_DATABASE_URL is required for CallOnGo access checks");
  let url: URL;
  try { url = new URL(env.WAG_DATABASE_URL); }
  catch { throw new Error("Invalid WAG_DATABASE_URL"); }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) throw new Error("Invalid WAG_DATABASE_URL");
  for (const key of [...url.searchParams.keys()]) {
    if (key.startsWith("ssl") || ["pgbouncer", "connection_limit"].includes(key)) url.searchParams.delete(key);
  }
  return {
    connectionString: url.toString(),
    ssl: ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      ? false : databaseTls(url.hostname, { DATABASE_SSL_CA: env.WAG_DATABASE_SSL_CA }),
    max: 2,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 5_000,
    query_timeout: 7_000,
    idleTimeoutMillis: 10_000,
    allowExitOnIdle: true,
    application_name: "callongo_wag_auth",
  };
}

function wagPool(): Pool {
  if (!globalForWag.__wagAuthPool) {
    globalForWag.__wagAuthPool = new Pool(wagDatabaseConfig());
    globalForWag.__wagAuthPool.on("error", () => console.error("[auth] WAG connection unavailable"));
  }
  return globalForWag.__wagAuthPool;
}

/** One fresh roster query per selection. Count all matches before applying permissions. */
export async function wagCallEmails(emails: readonly string[]): Promise<Set<string>> {
  const keys = [...new Set(emails.map(email => email.trim().toLowerCase()).filter(Boolean))];
  if (!keys.length) return new Set();
  const pool = wagPool();
  let rows: WagAccess[];
  try {
    ({ rows } = await pool.query<WagAccess>(
      `select lower(email) as email, is_active, "callDashboardAccess", "adminAccess"
         from public."VerifiedNumber" where lower(email) = any($1::text[])`,
      [keys],
    ));
  } catch {
    // Driver errors can include connection details. The callback reports an
    // unavailable lookup and existing-session guards deny access.
    throw new Error("WAG access lookup unavailable");
  }
  const seen = new Set<string>(), allowed = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.email)) allowed.delete(row.email);
    else if (row.is_active === true && (row.callDashboardAccess === true || row.adminAccess === true)) {
      allowed.add(row.email);
    }
    seen.add(row.email);
  }
  return allowed;
}

export async function hasWagCallAccess(email: string): Promise<boolean> {
  return (await wagCallEmails([email])).has(email.trim().toLowerCase());
}

/** Exercise all four grants and detect a reader that cannot see any eligible rows. */
export async function wagReady(): Promise<boolean> {
  try {
    const result = await wagPool().query(`select 1 from public."VerifiedNumber"
      where email is not null and trim(email) <> '' group by lower(email)
      having count(*) = 1 and bool_and(is_active and ("callDashboardAccess" or "adminAccess")) limit 1`);
    return result.rows.length > 0;
  } catch {
    return false;
  }
}
