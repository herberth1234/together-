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
await db.exec(m1.match(/drop trigger if exists on_auth_user_created[\s\S]*?handle_new_user\(\);/)[0]);
const q = async s => (await db.query(s)).rows[0];
const defSql = `select pg_get_functiondef('public.join_space_with_code(text)'::regprocedure) d,
  has_function_privilege('anon','public.join_space_with_code(text)','execute') a,
  has_function_privilege('authenticated','public.join_space_with_code(text)','execute') u,
  has_function_privilege('service_role','public.join_space_with_code(text)','execute') s`;
const orig = await q(defSql);
const m2 = readFileSync(m2Path, "utf8");
await db.exec(m2);
const recipe = m2.split("\n").filter(l => /^--   /.test(l)).map(l => l.slice(5)).join("\n");
const rb = recipe.slice(recipe.indexOf("begin;"), recipe.indexOf("commit;") + 7);
await db.exec(rb);
const back = await q(defSql);
const norm = s => s.replace(/\s+/g, " ").trim();
ok("rollback restores the exact production function body", norm(back.d) === norm(orig.d));
ok("rollback restores production privileges (anon/auth/service_role)", back.a === orig.a && back.u === orig.u && back.s === orig.s, JSON.stringify({orig:{a:orig.a,u:orig.u,s:orig.s}, back:{a:back.a,u:back.u,s:back.s}}));
await db.exec(m2);
ok("0002 can be re-applied after a rollback", /space_id uuid/.test((await q(`select pg_get_function_result('public.join_space_with_code(text)'::regprocedure) r`)).r));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
