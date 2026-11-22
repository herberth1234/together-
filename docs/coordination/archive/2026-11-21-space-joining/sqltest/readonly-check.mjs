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
const pre = readFileSync(new URL("./preflight.sql", import.meta.url), "utf8");
const save = `select pg_get_functiondef(p.oid) as current_definition,
       coalesce(p.proacl::text, 'NULL = default privileges ' || acldefault('f', p.proowner)::text) as current_acl,
       pg_get_userbyid(p.proowner) as owner
from pg_proc p where p.oid = 'public.join_space_with_code(text)'::regprocedure;`;
// 1. syntax + read-only: inside a READ ONLY transaction any write raises 25006
await db.exec("begin transaction read only");
let r1; try { r1 = await db.query(pre); ok("preflight parses and runs inside READ ONLY transaction", r1.rows.length === 25, String(r1.rows.length)); } catch (e) { ok("preflight in READ ONLY txn", false, e.code + " " + e.message); }
let r2; try { r2 = await db.query(save); ok("save-definition query runs inside READ ONLY transaction", r2.rows.length === 1); } catch (e) { ok("save query in READ ONLY txn", false, e.message); }
await db.exec("rollback");
// sanity: prove the READ ONLY guard actually bites
await db.exec("begin transaction read only");
try { await db.query("create table t_probe(x int)"); ok("guard check: write rejected in READ ONLY txn", false); } catch (e) { ok("guard check: a write IS rejected in READ ONLY txn (" + e.code + ")", e.code === "25006"); }
await db.exec("rollback");
// 2. results
ok("25 rows, numbered 1..25 with no duplicates", JSON.stringify(r1.rows.map(r => r["#"])) === JSON.stringify([...Array(25).keys()].map(i => i + 1)));
ok("0 CHECK rows against the production dump", r1.rows.filter(r => r.ok === "CHECK").length === 0, JSON.stringify(r1.rows.filter(r => r.ok === "CHECK")));
// 3. save-definition captures definition + ACL, and the definition is re-executable
const d = r2.rows[0];
ok("definition is a full CREATE OR REPLACE FUNCTION with SECURITY DEFINER and search_path", /CREATE OR REPLACE FUNCTION public\.join_space_with_code\(code text\)/.test(d.current_definition) && /SECURITY DEFINER/.test(d.current_definition) && /SET search_path TO ''/.test(d.current_definition));
ok("ACL captured and names anon/authenticated", /anon=X/.test(d.current_acl) && /authenticated=X/.test(d.current_acl), d.current_acl);
console.log("  ACL:", d.current_acl, " owner:", d.owner);
const before = (await db.query(`select md5(replace(prosrc, chr(13), '')) m from pg_proc where proname='join_space_with_code'`)).rows[0].m;
await db.exec(`begin; drop function public.join_space_with_code(text);`); await db.exec(d.current_definition); await db.exec("commit");
const after = (await db.query(`select md5(replace(prosrc, chr(13), '')) m from pg_proc where proname='join_space_with_code'`)).rows[0].m;
ok("saved definition recreates the identical function body", before === after);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
