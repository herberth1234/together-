// Runs the commented verification blocks from 0002 (uncommented verbatim) against a local copy.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync } from "node:fs";

const [dumpPath, m1Path, m2Path] = process.argv.slice(2);
const db = new PGlite({ extensions: { pgcrypto } });
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { c ? pass++ : fail++; console.log(`${c ? "PASS" : "FAIL"}  ${n} ${c ? "" : d}`); };

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema extensions; create extension pgcrypto schema extensions;
  create schema auth; grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::json->>'sub', '')::uuid $$;
  grant execute on function auth.uid() to anon, authenticated;`);
await db.exec(readFileSync(dumpPath, "utf8"));
await db.exec(`set row_security = on; set search_path = public, extensions;`);
const m1 = readFileSync(m1Path, "utf8");
const pre = readFileSync(new URL(process.env.Q, import.meta.url), "utf8");
const show = async (label) => {
  const r = await db.query(pre);
  console.log(`\n=== ${label}`);
  for (const row of r.rows) console.log(`${String(row["#"]).padStart(2)} ${row.ok.padEnd(5)} ${row.check_name}: ${row.actual}   [expected ${row.expected}]`);
};
const md5 = async () => (await db.query(`select md5(prosrc) m from pg_proc where proname='join_space_with_code'`)).rows[0].m;
// seed some invitation state to exercise the info rows
const A="00000000-0000-0000-0000-00000000000a"; await db.exec(`insert into auth.users(id,email) values ('${A}','a@x.test'); select set_config('request.jwt.claims','{"sub":"${A}"}',false); set role authenticated;`);
const sp=(await db.query(`select id from public.create_space('S')`)).rows[0].id; await db.query(`select * from public.create_space_invite($1)`,[sp]); await db.exec(`reset role;`);
console.log("MD5_0001 =", await md5());
if (process.env.PHASE==="pre") { await show("PREFLIGHT vs production today"); process.exit(0); }
await db.exec(readFileSync(m2Path, "utf8"));
console.log("\nMD5_0002 =", await md5());
await show("POSTFLIGHT after 0002");
process.exit(0);
