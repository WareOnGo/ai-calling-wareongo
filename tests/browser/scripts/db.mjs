// Disposable local PostgreSQL only. Apply the same tracked migrations as CI.
import { execFileSync } from "node:child_process";
import { readFileSync,mkdirSync } from "node:fs";
import { APP_DIR, CONTAINER, PGPORT, DB_URL, WAG_DB_NAME } from "../lib/env.mjs";
const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: "utf8", ...opts });
const psql = sql => sh("podman", ["exec", "-i", CONTAINER, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-tA"], { input: sql });
const seedWag = () => sh("podman", ["exec", "-i", CONTAINER, "psql", "-U", "postgres", "-d", WAG_DB_NAME, "-v", "ON_ERROR_STOP=1", "-q"],
  { input: readFileSync(new URL("./wag-seed.sql", import.meta.url), "utf8") });
const migrate = () => {
  const exists = psql("select to_regclass('public.bolna_call_logs') is not null").trim() === "t";
  sh(process.execPath, ["database/migrate.mjs", ...(!exists ? ["--init"] : [])], {
    cwd: APP_DIR, stdio: "inherit", env: { ...process.env, DIRECT_URL: DB_URL, DATABASE_URL: DB_URL, DATABASE_SSL: "disable" },
  });
};
async function up() {
  try { sh("podman", ["container", "exists", CONTAINER]); sh("podman", ["start", CONTAINER]); }
  catch { const dataDir=process.env.EVAL_DATA_DIR; if(dataDir)mkdirSync(dataDir,{recursive:true}); sh("podman", ["run", "-d", "--name", CONTAINER, ...(dataDir?["-v",`${dataDir}:/var/lib/postgresql/data:Z`]:[]), "-e", `POSTGRES_PASSWORD=${new URL(DB_URL).password}`, "-p", `127.0.0.1:${PGPORT}:5432`, "docker.io/library/postgres:17-alpine"]); }
  // The image starts a temporary socket-only server during initdb. Wait for
  // the final TCP listener before starting migrations or creating the WAG DB.
  for (let i = 0; i < 60; i++) {
    try {
      sh("podman", ["exec", CONTAINER, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", "postgres"]);
      break;
    } catch (error) {
      if (i === 59) throw error;
      await new Promise(r => setTimeout(r, 1000));
    }
  }
  migrate();
  if (psql(`select 1 from pg_database where datname='${WAG_DB_NAME}'`).trim() !== "1") psql(`create database ${WAG_DB_NAME}`);
  seedWag();
}
const cmd = process.argv[2];
if (cmd === "up") await up();
else if (cmd === "migrate") migrate();
else if (cmd === "seed") { psql(readFileSync(new URL("./seed.sql", import.meta.url), "utf8")); seedWag(); }
else if (cmd === "down") sh("podman", ["stop", CONTAINER]);
else if (cmd === "reset") {
  psql("drop schema public cascade; create schema public;"); migrate();
  psql(readFileSync(new URL("./seed.sql", import.meta.url), "utf8"));
  seedWag();
} else throw new Error("usage: db.mjs up|down|seed|migrate|reset");
