import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

pg.types.setTypeParser(20, Number); // bigint
const [repo, ...rest] = process.argv.slice(2);
const option = name => { const i = rest.indexOf(name); return i < 0 ? null : rest[i + 1]; };
const read = name => readFileSync(join(repo, "supabase/migrations", name), "utf8").replace(/\r/g, "");
const dumpPath = option("--dump"), broken = option("--break");

// ------------------------------------------------------------ temporary server
const native = join(dirname(fileURLToPath(import.meta.url)), "node_modules/@embedded-postgres/linux-x64/native");
const work = mkdtempSync(join(tmpdir(), "pg0004-"));
const port = await new Promise(done => { const s = createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => done(p)); }); });
const password = randomUUID();
writeFileSync(join(work, "pw"), password, { mode: 0o600 });
execFileSync(join(native, "bin/initdb"), ["-D", join(work, "data"), "-U", "supabase_admin", "-A", "scram-sha-256", "--pwfile", join(work, "pw"), "-E", "UTF8", "--locale=C", "--locale-provider=builtin", "--builtin-locale=C.UTF-8"], { stdio: "ignore" });
const ctl = (...args) => execFileSync(join(native, "bin/pg_ctl"), ["-D", join(work, "data"), "-w", ...args], { stdio: "ignore" });
ctl("-l", join(work, "log"), "-o", `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories= -c fsync=off`, "start");
const clients = [];
const connect = async (user = "postgres") => { const c = new pg.Client({ host: "127.0.0.1", port, user, password, database: "postgres" }); c.on("error", () => {}); await c.connect(); clients.push(c); return c; };

let passed = 0;
const failures = [];
const ok = (name, condition, detail) => { if (condition) passed++; else { failures.push(name); console.log("FAIL ", name, detail === undefined ? "" : JSON.stringify(detail)); } };

async function main() {
  // Like Supabase: "postgres" is not a superuser, but bypasses row security.
  const admin = await connect("supabase_admin");
  await admin.query(`create role postgres login bypassrls createrole password '${password}'; alter database postgres owner to postgres; alter schema public owner to pg_database_owner;`);
  await admin.query("create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; grant anon, authenticated, service_role to postgres");
  const db = await connect();
  const rows = async (q, p = []) => (await db.query(q, p)).rows;

  // ---------------------------------------------------------- Supabase stand-ins + existing schema
  await db.query(`create schema extensions; create extension pgcrypto schema extensions; create schema auth;
    grant usage on schema auth, public to anon, authenticated, service_role;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb, deleted_at timestamptz); alter table auth.users enable row level security;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(nullif(current_setting('request.jwt.claims',true),'')::json->>'sub','')::uuid $$;
    grant execute on function auth.uid() to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
    set search_path = public, extensions;`);
  if (dumpPath) {
    await db.query(readFileSync(dumpPath, "utf8").replace(/\r/g, ""));
    await db.query("set row_security = on; set check_function_bodies = on; set search_path = public, extensions;");
    await db.query(read("0001_foundation.sql").match(/drop trigger if exists on_auth_user_created[\s\S]*?handle_new_user\(\);/)[0]);
  } else await db.query(read("0001_foundation.sql"));
  await db.query(read("0002_join_space_status.sql"));
  await db.query(read("0003_reuse_space_invite.sql"));

  // Everything in public, so we can prove 0004 changes nothing that existed.
  const snapshot = async () => new Map((await rows(`
    select 'fn '||p.oid::regprocedure k, pg_get_functiondef(p.oid)||coalesce(p.proacl::text,'') v from pg_proc p where p.pronamespace='public'::regnamespace
    union all select 'col '||c.oid::regclass||'.'||a.attname, format_type(a.atttypid,a.atttypmod)||a.attnotnull||coalesce(pg_get_expr(d.adbin,d.adrelid),'') from pg_class c join pg_attribute a on a.attrelid=c.oid and a.attnum>0 left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum where c.relnamespace='public'::regnamespace and c.relkind='r'
    union all select 'rel '||c.oid::regclass, c.relrowsecurity||coalesce(c.relacl::text,'') from pg_class c where c.relnamespace='public'::regnamespace
    union all select 'pol '||tablename||policyname, cmd||roles::text||coalesce(qual,'')||coalesce(with_check,'') from pg_policies where schemaname='public'
    union all select 'con '||conrelid::regclass||conname, pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace
    union all select 'trg '||tgrelid::regclass||tgname, pg_get_triggerdef(oid) from pg_trigger where not tgisinternal`)).map(r => [r.k, r.v]));
  const before = await snapshot();

  // Which existing links stop an account from being deleted? Run before and after 0004.
  const tryDelete = async uid => { await db.query("begin"); try { await db.query("delete from auth.users where id=$1", [uid]); await db.query("commit"); return "deleted"; } catch (e) { await db.query("rollback"); return e.constraint ?? `error ${e.code}`; } };
  const accountMatrix = async money => {
    const out = {};
    for (const kind of ["joined only", "created a Space", "made an invite", ...(dumpPath ? ["started a grocery list", "added a grocery item", "bought a grocery item", "added a category"] : [])]) {
      const [o, m] = [randomUUID(), randomUUID()]; await db.query("insert into auth.users(id,email) values($1,'o@t'),($2,'m@t')", [o, m]);
      const act = async (uid, q, p) => { await db.query("begin"); await db.query("set local role authenticated"); await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: uid })]); const r = (await db.query(q, p)).rows; await db.query("commit"); return r[0]; };
      const sp = (await act(o, "select id from create_space('H')", [])).id; await db.query("insert into space_members(space_id,user_id,role) values($1,$2,'admin')", [sp, m]);
      if (money) { const e = randomUUID(); await act(m, "select record_expense($1,$2,'E',1000,$3,$4)", [e, sp, m, [o, m]]); await act(o, "select record_settlement($1,$2,$3,$4,200)", [randomUUID(), sp, o, m]); await act(m, "select set_my_space_name($1,'Em')", [sp]); }
      if (kind === "made an invite") await act(m, "select * from create_space_invite($1)", [sp]);
      if (kind === "started a grocery list") await act(m, "insert into grocery_lists(space_id,name) values($1,'G')", [sp]);
      if (kind.includes("grocery item")) { const l = (await act(o, "insert into grocery_lists(space_id,name) values($1,'G') returning id", [sp])).id; const i = (await act(kind.startsWith("added") ? m : o, "insert into grocery_items(list_id,name) values($1,'I') returning id", [l])).id; if (kind.startsWith("bought")) await act(m, "update grocery_items set is_purchased=true where id=$1", [i]); }
      if (kind === "added a category") await act(m, "insert into grocery_categories(space_id,name) values($1,'Pets')", [sp]);
      out[kind] = await tryDelete(kind === "created a Space" ? o : m);
    }
    return out;
  };
  const accountsBefore = await accountMatrix(false);

  // ---------------------------------------------------------- apply 0004
  let sql = read("0004_expenses.sql");
  const swap = { // each must match, so a stale mutation can't silently do nothing
    lock: [/select pg_catalog\.pg_advisory_xact_lock\([\s\S]*?0\)\);/, "select null::void;"],
    dependency: [/and t\.seq > record_seq/, "and t.seq > record_seq and false"],
    overpay: [/if total_cents > -public\.finance_net[\s\S]*?receiver_id\) then/, "if false then"],
    membership: [/if exists \(select 1 from unnest\(people\) p where not[\s\S]*?\) then/, "if false then"],
    rls: [/alter table public\.expenses enable row level security;/, ""],
    leftover: [/ \+ case when u\.pos <= total_cents % n then 1 else 0 end/, ""],
    cancelperm: [/if not \(rec\.recorded_by = auth\.uid\(\)\n\s+or \(not public\.finance_account_exists\(rec\.recorded_by\)\n\s+and \(auth[\s\S]*?\) then/, "if false then"],
    recorder: [/if auth\.uid\(\) not in \(payer_id, receiver_id\) then/, "if false then"],
    names: [/if position\('@' in clean\) > 0 then/, "if false then"],
    namestable: [/ and position\('@' in name\) = 0/, ""],
    namelock: [/  perform public\.finance_lock\(target_space_id\);  -- name changes.*\n/, ""],
    total: [/create constraint trigger expenses_guard_total[\s\S]*?create constraint trigger expense_splits_guard_total[\s\S]*?;/, ""],
    remove: [/create or replace trigger expenses_guard_delete[\s\S]*?;/, ""],
    edit: [/create or replace trigger expenses_guard_update[\s\S]*?;/, ""],
    softread: [/select public\.finance_is_active_member\(target_space_id, \(select auth\.uid\(\)\)\);/, "select public.is_space_member(target_space_id);"],
    grants: [/revoke all on table public\.space_member_names[\s\S]*?authenticated;/, ""],
  }[broken];
  if (broken) { if (!swap || !swap[0].test(sql)) throw new Error("unknown break: " + broken); sql = sql.replace(...swap); }
  await db.query(sql);
  const after = await snapshot();
  ok("0004 changes nothing that already existed", [...before].every(([k, v]) => after.get(k) === v), [...before].filter(([k, v]) => after.get(k) !== v).map(x => x[0]));

  // ---------------------------------------------------------- helpers
  const run = async (client, role, uid, q, p) => {
    await client.query("begin");
    try {
      await client.query(`set local role ${role}`);
      await client.query("select set_config('request.jwt.claims',$1,true)", [uid ? JSON.stringify({ sub: uid }) : ""]);
      const out = await client.query(q, p);
      await client.query("commit");
      return { rows: out.rows, count: out.rowCount };
    } catch (e) { await client.query("rollback"); return { err: e.message, code: e.code }; }
  };
  const as = (uid, q, p = []) => run(db, "authenticated", uid, q, p);
  const user = async () => { const id = randomUUID(); await db.query("insert into auth.users(id,email) values($1,$2)", [id, `secret.${id}@mail.test`]); return id; };
  const home = async n => {
    const people = []; for (let i = 0; i < n; i++) people.push(await user());
    const id = (await as(people[0], "select id from create_space('Home')")).rows[0].id;
    for (const p of people.slice(1)) await db.query("insert into space_members(space_id,user_id) values($1,$2)", [id, p]);
    return { id, people };
  };
  const expense = (uid, space, cents, payer, who, id = randomUUID(), text = "Dinner", c = db) => run(c, "authenticated", uid, "select record_expense($1,$2,$3,$4,$5,$6) id", [id, space, text, cents, payer, who]);
  const pay = (uid, space, from, to, cents, id = randomUUID(), c = db) => run(c, "authenticated", uid, "select record_settlement($1,$2,$3,$4,$5) id", [id, space, from, to, cents]);
  const cancelE = (uid, id, c = db) => run(c, "authenticated", uid, "select cancel_expense($1)", [id]);
  const cancelS = (uid, id, c = db) => run(c, "authenticated", uid, "select cancel_settlement($1)", [id]);
  const balances = async space => new Map((await rows("select * from finance_balances($1)", [space])).map(r => [r.user_id, r.balance_cents]));
  const sum = map => [...map.values()].reduce((a, b) => a + b, 0);
  const idOf = r => r.rows?.[0]?.id;
  // Replays active records in order: every payment must have been valid when it was made.
  const historyValid = async space => {
    const ev = await rows(`select seq,'e' t,id,paid_by a,null::uuid b,amount_cents c from expenses where space_id=$1 and canceled_at is null
      union all select seq,'s',id,from_user,to_user,amount_cents from settlements where space_id=$1 and canceled_at is null order by seq`, [space]);
    const net = new Map(); const add = (u, v) => net.set(u, (net.get(u) ?? 0) + v);
    for (const e of ev) {
      if (e.t === "e") { add(e.a, e.c); for (const s of await rows("select * from expense_splits where expense_id=$1", [e.id])) add(s.user_id, -s.share_cents); }
      else { if (e.c > -(net.get(e.a) ?? 0) || e.c > (net.get(e.b) ?? 0)) return false; add(e.a, e.c); add(e.b, -e.c); }
    }
    return true;
  };

  // ---------------------------------------------------------- splitting
  { const { id, people: [A, B, C] } = await home(3);
    const same = async (cents, who, payer = A) => { const r = await expense(A, id, cents, payer, who); return (await rows("select share_cents from expense_splits where expense_id=$1 order by user_id", [idOf(r)])).map(x => x.share_cents); };
    ok("$10 / 3 = 3.34 3.33 3.33", String(await same(1000, [C, A, B])) === "334,333,333");
    ok("1 cent / 3 = 1 0 0", String(await same(1, [A, B, C])) === "1,0,0");
    ok("2 cents / 3 = 1 1 0", String(await same(2, [A, B, C])) === "1,1,0");
    ok("payer need not share", String(await same(501, [B, C])) === "251,250");
    ok("biggest amount works", (await same(100000000, [A, B, C])).reduce((a, b) => a + b, 0) === 100000000);
    ok("balances total zero", sum(await balances(id)) === 0);
    for (let i = 0; i < 200; i++) {
      const cents = 1 + Math.floor(Math.random() * 99999), who = [A, B, C].slice(0, 2 + (i % 2)), got = await same(cents, who, C);
      if (got.reduce((a, b) => a + b, 0) !== cents || Math.max(...got) - Math.min(...got) > 1) ok("200 random splits", false, [cents, got]);
    }
    ok("200 random splits add up", sum(await balances(id)) === 0); }

  // ---------------------------------------------------------- worked example, settlements
  { const { id, people: [A, B, C] } = await home(3);
    await expense(A, id, 3000, A, [A, B, C]);
    let m = await balances(id);
    ok("example: +20 -10 -10", m.get(A) === 2000 && m.get(B) === -1000 && m.get(C) === -1000, [...m]);
    ok("partial payment", !(await pay(B, id, B, A, 400)).err);
    ok("receiver may record", !(await pay(A, id, C, A, 1000)).err);
    m = await balances(id);
    ok("example: +6 -6 0", m.get(A) === 600 && m.get(B) === -600 && m.get(C) === 0, [...m]);
    const bad = async (name, r, text) => { const x = await r; ok(name, x.err?.includes(text), x); };
    await bad("overpay refused", pay(B, id, B, A, 601), "more than");
    await bad("paying when nothing is owed refused", pay(C, id, C, A, 1), "more than");
    await bad("reverse payment refused", pay(A, id, A, B, 1), "more than");
    await bad("zero refused", pay(B, id, B, A, 0), "at least");
    await bad("negative refused", pay(B, id, B, A, -5), "at least");
    await bad("null amount refused", pay(B, id, B, A, null), "at least");
    await bad("self payment refused", pay(B, id, B, B, 5), "two different");
    await bad("third person can't record a payment", pay(C, id, B, A, 5), "Only the payer");
    await bad("null record id refused", pay(B, id, B, A, 5, null), "record id");
    ok("refusals changed nothing", String([...await balances(id)]) === String([...m]));
    ok("exact payoff works", !(await pay(B, id, B, A, 600)).err);
    ok("all square", [...(await balances(id)).values()].every(v => v === 0));
    ok("history is valid", await historyValid(id)); }

  // ---------------------------------------------------------- expense input + attribution
  { const { id, people: [A, B] } = await home(2), other = await home(2), X = other.people[0];
    const bad = async (name, r, text) => { const x = await r; ok(name, x.err?.includes(text), x); };
    await bad("outside payer", expense(A, id, 100, X, [A, B]), "payer must");
    await bad("outside participant", expense(A, id, 100, A, [A, X]), "must be a member");
    await bad("repeated person", expense(A, id, 100, A, [B, B]), "once");
    await bad("nobody", expense(A, id, 100, A, []), "once");
    await bad("null people", expense(A, id, 100, A, null), "once");
    await bad("null person", expense(A, id, 100, A, [B, null]), "once");
    await bad("only the payer", expense(A, id, 100, A, [A]), "other than");
    await bad("null payer", expense(A, id, 100, null, [A, B]), "payer must");
    for (const n of [0, -1, 100000001, null]) await bad(`amount ${n}`, expense(A, id, n, A, [B]), "Amount");
    for (const t of ["", "   ", "x".repeat(121), null]) await bad(`description ${t?.length}`, expense(A, id, 1, A, [B], randomUUID(), t), "Description");
    await bad("outsider can't add", expense(X, id, 100, A, [A, B]), "not a member");
    await bad("outsider can't pay", pay(X, id, X, A, 1), "not a member");
    await bad("missing Space", expense(A, randomUUID(), 100, A, [B]), "not a member");
    await bad("signed in without id", expense(null, id, 100, A, [B]), "signed in");
    const key = randomUUID(), first = await expense(B, id, 500, A, [A, B], key);
    ok("any member records for any payer", !first.err, first);
    const row = (await rows("select * from expenses where id=$1", [key]))[0];
    ok("recorder kept", row.recorded_by === B && row.paid_by === A);
    ok("same request again saves once", idOf(await expense(B, id, 500, A, [B, A], key)) === key && (await rows("select * from expenses where space_id=$1", [id])).length === 1);
    await bad("same id, different content", expense(B, id, 501, A, [A, B], key), "already used");
    await bad("same id, other person", expense(A, id, 500, A, [A, B], key), "already used");
    await bad("same id, other Space", expense(X, other.id, 500, X, other.people, key), "already used");
    const sk = randomUUID(); await pay(B, id, B, A, 100, sk);
    ok("same payment again saves once", idOf(await pay(B, id, B, A, 100, sk)) === sk && (await rows("select * from settlements where space_id=$1", [id])).length === 1);
    await bad("payment id reused", pay(B, id, B, A, 99, sk), "already used"); }

  // ---------------------------------------------------------- canceling
  { const { id, people: [A, B, C] } = await home(3), X = (await home(1)).people[0];
    const bad = async (name, r, text) => { const x = await r; ok(name, x.err?.includes(text), x); };
    const e1 = idOf(await expense(B, id, 3000, A, [A, B, C]));
    const s1 = idOf(await pay(B, id, B, A, 400)), s2 = idOf(await pay(C, id, C, A, 300));
    const e2 = idOf(await expense(A, id, 900, A, [A, B, C]));
    await bad("expense blocked by later payments", cancelE(B, e1), "newest first");
    await bad("older payment blocked by newer one", cancelS(B, s1), "newest first");
    ok("expense after all payments can be canceled", !(await cancelE(A, e2)).err);
    await bad("cancel twice refused", cancelE(A, e2), "already canceled");
    await bad("receiver can't cancel payer's record", cancelS(A, s2), "not allowed");
    await bad("owner can't cancel another live recorder's expense", cancelE(A, e1), "not allowed");
    await bad("outsider sees 'not found'", cancelE(X, e1), "not found");
    await bad("outsider payment 'not found'", cancelS(X, s1), "not found");
    await bad("missing record 'not found'", cancelE(A, randomUUID()), "not found");
    await bad("signed in without id", cancelE(null, e1), "signed in");
    ok("newest payment first", !(await cancelS(C, s2)).err);
    await bad("expense still blocked", cancelE(B, e1), "newest first");
    ok("then the older payment", !(await cancelS(B, s1)).err);
    ok("debt comes back", (await balances(id)).get(B) === -1000);
    ok("then the expense", !(await cancelE(B, e1)).err);
    ok("all zero after canceling", [...(await balances(id)).values()].every(v => v === 0));
    const kept = (await rows("select * from expenses where space_id=$1", [id]));
    ok("canceled records kept with who and when", kept.length === 2 && kept.every(r => r.canceled_by && r.canceled_at) && (await rows("select * from expense_splits where expense_id=$1", [e1])).length === 3 && (await rows("select * from settlements where space_id=$1 and canceled_by=recorded_by", [id])).length === 2);
    const f = await home(2); const e = idOf(await expense(f.people[0], f.id, 100, f.people[0], f.people)); await pay(B, id, B, A, 1);
    ok("another Space's payments don't block", !(await cancelE(f.people[0], e)).err); }

  // ---------------------------------------------------------- deleted accounts
  for (const soft of [false, true]) {
    const del = uid => db.query(soft ? "update auth.users set deleted_at=now() where id=$1" : "delete from auth.users where id=$1", [uid]);
    const tag = soft ? "soft-deleted: " : "deleted: ";
    const { id, people: [O, A, B, C] } = await home(4);
    const e1 = idOf(await expense(A, id, 4000, B, [O, A, B, C]));
    const s1 = idOf(await pay(A, id, A, B, 1000)), s2 = idOf(await pay(O, id, O, B, 1000));
    await as(O, "select list_space_members($1)", [id]); await as(A, "select set_my_space_name($1,'Ana')", [id]);
    const was = await balances(id); await del(A); const now = await balances(id);
    ok(tag + "account deletion isn't blocked and balances stay the same", [...was].every(([u, v]) => (now.get(u) ?? 0) === v), [[...was], [...now]]);
    ok(tag + "records still readable with original ids", (await as(O, "select * from expenses where id=$1 and recorded_by=$2", [e1, A])).count === 1 && (await as(O, "select * from expense_splits where user_id=$1", [A])).count === 1);
    const list = (await as(O, "select * from list_space_members($1)", [id])).rows;
    ok(tag + "not listed (shown as Former member)", !list.some(r => r.user_id === A) && list.length === 3, list);
    ok(tag + "can't be added to new expenses", (await expense(O, id, 100, O, [O, A])).err?.includes("must be a member") && (await expense(O, id, 100, A, [O])).err?.includes("payer must"));
    ok(tag + "old session can't write", (await expense(A, id, 100, O, [O])).err?.includes("not a member"));
    ok(tag + "dependency rule still applies", (await cancelS(B, s1)).err?.includes("newest first"));
    ok(tag + "recorder cancels newest", !(await cancelS(O, s2)).err);
    ok(tag + "third person can't cancel", (await cancelS(C, s1)).err?.includes("not allowed"));
    ok(tag + "owner can't while the other participant exists", (await cancelS(O, s1)).err?.includes("not allowed"));
    ok(tag + "other participant can cancel", !(await cancelS(B, s1)).err);
    ok(tag + "plain member can't cancel that expense", (await cancelE(C, e1)).err?.includes("not allowed"));
    ok(tag + "owner can cancel that expense", !(await cancelE(O, e1)).err);
    const r = (await rows("select recorded_by,canceled_by from expenses where id=$1", [e1]))[0];
    ok(tag + "recorder and canceler both kept", r.recorded_by === A && r.canceled_by === O);
    // both participants gone; a debt with a former member
    await expense(O, id, 2000, B, [B, C]); const s3 = idOf(await pay(C, id, C, B, 300));
    await expense(O, id, 600, C, [O, C]); await del(B);
    ok(tag + "debt to a former member can be settled", !(await pay(C, id, C, B, 100)).err);
    const last = (await rows("select id from settlements where space_id=$1 order by seq desc limit 1", [id]))[0].id;
    await del(C);
    ok(tag + "owner cancels when both are gone", !(await cancelS(O, last)).err && !(await cancelS(O, s3)).err);
    ok(tag + "balances still total zero, history valid", sum(await balances(id)) === 0 && await historyValid(id));
  }

  // ---------------------------------------------------------- names
  { const { id, people: [A, B, C] } = await home(3), X = (await home(1)).people[0];
    const list = async uid => (await as(uid, "select * from list_space_members($1)", [id])).rows;
    const setName = (uid, n) => as(uid, "select set_my_space_name($1,$2) n", [id, n]);
    let l = await list(A);
    ok("fallback names, you and role", String(l.map(r => r.label)) === "Member 1,Member 2,Member 3" && l[0].is_you && l[0].role === "owner" && !l[0].has_chosen_name, l);
    ok("emails never appear", !JSON.stringify(l).includes("secret") && !/mail\.test/.test(JSON.stringify(l)));
    const numB = l.find(r => r.user_id === B).label;
    ok("name is cleaned", (await setName(A, "  Ana   Maria ")).rows?.[0].n === "Ana Maria");
    for (const n of ["", "   ", null, "x".repeat(31), "a@b.co", "＠x", "You", "FORMER member", "member 2", "Member2", "Ｍember 7", "A​na", "A‮na", "ㅤ"]) { const r = await setName(B, n); ok("refused name " + JSON.stringify(n), (/[@\uFF20]/.test(n ?? "") ? /^Name can't contain @/ : /1-30 characters|aren't allowed|different name/).test(r.err ?? ""), [n, r]); }
    for (const [n, why] of [["a@b", "@"], ["", "empty"], [" Al", "untrimmed"], ["x".repeat(31), "too long"]]) {
      const r = await run(db, "service_role", null, "update space_member_names set name=$2 where user_id=$1", [B, n]); ok("table itself refuses name: " + why, r.code === "23514", r); }
    ok("table itself refuses a duplicate", (await run(db, "service_role", null, "update space_member_names set name='ANA MARIA' where user_id=$1", [B])).code === "23505");
    ok("30 letters and accents allowed", !(await setName(B, "é".repeat(30))).err && !(await setName(B, "Zoë O'Neil-李")).err);
    ok("same name, other case refused", (await setName(B, "ANA maria")).err?.includes("taken"));
    ok("lookalike width refused", (await setName(B, "Ａna Maria")).err?.includes("taken"));
    ok("re-saving own name in new case works", (await setName(A, "ana maria")).rows?.[0].n === "ana maria");
    const o = await home(1); ok("same name in another Space works", !(await as(o.people[0], "select set_my_space_name($1,'ana maria')", [o.id])).err);
    ok("outsider can't list or name", (await as(X, "select * from list_space_members($1)", [id])).err?.includes("not a member") && (await as(X, "select set_my_space_name($1,'Xi')", [id])).err?.includes("not a member"));
    const D = await user(); await db.query("insert into space_members(space_id,user_id,joined_at) values($1,$2,'2000-01-01')", [id, D]);
    l = await list(C);
    ok("numbers stay put when someone joins", l.find(r => r.user_id === D).label === "Member 4" && numB === "Member " + (l.findIndex(r => r.user_id === B) + 1) && l.find(r => r.user_id === C).label === "Member 3" === (numB === "Member 2"), l);
    ok("accents: other case refused", !(await setName(C, "Élan")).err && (await setName(D, "éLAN")).err?.includes("taken"));
    for (const n of ["El", "You", "Member 2"]) for (const c of [0xe0041, 0xe0100, 0xfff9, 0x1d173, 0x200d]) ok("hidden character refused", !!(await setName(D, n + String.fromCodePoint(c))).err, [n, c]);
    await db.query("delete from auth.users where id=$1", [D]); const E = await user(); await db.query("insert into space_members(space_id,user_id) values($1,$2)", [id, E]);
    ok("a deleted person's number is never reused", (await list(E)).find(r => r.user_id === E).label === "Member 5");
    await db.query("delete from space_members where space_id=$1 and user_id=$2", [id, C]);
    ok("a departed person's name is freed", !(await setName(E, "élan")).err); }

  // ---------------------------------------------------------- privacy + direct access
  { const { id, people: [A, B] } = await home(2), X = (await home(2)).people[0];
    await expense(A, id, 1000, A, [A, B]); await pay(B, id, B, A, 100); await as(A, "select list_space_members($1)", [id]);
    for (const t of ["expenses", "expense_splits", "settlements"]) {
      ok("member reads " + t, (await as(B, `select * from ${t}`)).count > 0);
      const r = await as(X, `select * from ${t}`); ok("outsider reads no " + t, r.count === 0, r);
    }
    ok("outsider can't get balances", (await as(X, "select * from get_space_balances($1)", [id])).err?.includes("not a member"));
    ok("member gets balances", (await as(B, "select * from get_space_balances($1)", [id])).count === 2);
    for (const t of ["expenses", "expense_splits", "settlements", "space_member_names"]) for (const role of ["authenticated", "anon"])
      for (const [verb, q] of [["insert", `insert into ${t} default values`], ["update", `update ${t} set space_id=null`.replace(t === "expense_splits" ? "space_id" : "\0", "expense_id")], ["delete", `delete from ${t}`], ["truncate", `truncate ${t} cascade`]]) {
        const r = await run(db, role, role === "anon" ? null : A, q, []); ok(`${role} can't ${verb} ${t}`, r.code === "42501", r); }
    for (const t of ["expenses", "expense_splits", "settlements", "space_member_names"]) ok("anon can't read " + t, (await run(db, "anon", null, `select * from ${t}`, [])).code === "42501");
    ok("names table closed to members", (await as(A, "select * from space_member_names")).code === "42501");
    ok("sequence closed", (await as(A, "select nextval('space_finance_seq')")).code === "42501");
    const fns = await rows(`select p.oid::regprocedure::text f, p.prosecdef sd, array_to_string(p.proconfig,';') cfg, has_function_privilege('anon',p.oid,'execute') an, has_function_privilege('authenticated',p.oid,'execute') au
      from pg_proc p where pronamespace='public'::regnamespace`);
    const fresh = fns.filter(x => !before.has("fn " + x.f));
    ok("18 new functions", fresh.length === 18, fresh.length);
    ok("all SECURITY DEFINER with empty search_path", fresh.every(x => x.sd && x.cfg === 'search_path=""'), fresh);
    ok("signed-out visitors can run none", fresh.every(x => !x.an));
    ok("helpers closed, 7 actions + 1 read check open", fresh.filter(x => x.au).length === 8 && fresh.filter(x => x.f.startsWith("finance_") && !x.f.startsWith("finance_can_read")).every(x => !x.au));
    ok("owner can't erase a Space with money history", (await as(A, "delete from spaces where id=$1", [id])).code === "23503");
    const empty = await home(2); await as(empty.people[0], "select list_space_members($1)", [empty.id]);
    ok("owner can still delete a Space without money history", (await as(empty.people[0], "delete from spaces where id=$1", [empty.id])).count === 1);
  }

  // ---------------------------------------------------------- account deletion: 0004 adds no new block
  { const now = await accountMatrix(true);
    ok("account deletion: same result before 0004 and after it, with money records", JSON.stringify(now) === JSON.stringify(accountsBefore), [accountsBefore, now]);
    ok("a member with expenses, payments and a name can delete their account", now["joined only"] === "deleted", now);
    const expected = { "joined only": "deleted", "created a Space": dumpPath ? "grocery_categories_created_by_fkey" : "spaces_created_by_fkey", "made an invite": "deleted", ...(dumpPath ? { "started a grocery list": "grocery_lists_created_by_fkey", "added a grocery item": "grocery_items_added_by_fkey", "bought a grocery item": "grocery_items_purchased_by_fkey", "added a category": "grocery_categories_created_by_fkey" } : {}) };
    ok("account deletion: every result is the expected one", JSON.stringify(now) === JSON.stringify(expected), now);
    // The creator's way out: delete the Space first, then the account.
    const plain = await home(2); await as(plain.people[0], "delete from spaces where id=$1", [plain.id]);
    ok("way out, no money records: creator deletes Space, then account", await tryDelete(plain.people[0]) === "deleted");
    const used = await home(2); const ue = idOf(await expense(used.people[0], used.id, 100, used.people[0], used.people)); await cancelE(used.people[0], ue);
    ok("way out is closed by one money record, even canceled", (await as(used.people[0], "delete from spaces where id=$1", [used.id])).code === "23503" && (await tryDelete(used.people[0])).endsWith("_created_by_fkey"));
    // Soft deletion is never blocked, but can leave a Space without a working owner.
    const g = await home(3), [O, M, L] = g.people; await expense(L, g.id, 3000, L, [O, M, L]); const sp = idOf(await pay(O, g.id, O, L, 100));
    await db.query("update auth.users set deleted_at=now() where id = any($1)", [[O, L]]);
    ok("no owner left: payment between two deleted people can't be canceled", (await cancelS(M, sp)).err?.includes("not allowed") && (await cancelS(O, sp)).err?.includes("not found"));
    ok("no owner left: history readable, balances total zero", (await as(M, "select * from settlements where id=$1", [sp])).count === 1 && sum(await balances(g.id)) === 0);
    ok("no owner left: new records and paying a former member still work", !(await pay(M, g.id, M, L, 1000)).err);
    const links = await rows("select conrelid::regclass t from pg_constraint where confrelid='auth.users'::regclass and conrelid in ('expenses'::regclass,'expense_splits'::regclass,'settlements'::regclass,'space_member_names'::regclass)");
    ok("no 0004 table links to auth.users", links.length === 0, links);
    console.log("ACCOUNT DELETION", JSON.stringify(now)); }

  // ---------------------------------------------------------- Space deletion, separately
  for (const kind of ["active expense", "canceled expense", "payment", "all canceled"]) {
    const { id, people: [O, M] } = await home(2); const e = idOf(await expense(O, id, 1000, O, [O, M]));
    if (kind === "canceled expense") await cancelE(O, e);
    if (kind === "payment" || kind === "all canceled") { const p = idOf(await pay(M, id, M, O, 100)); if (kind === "all canceled") { await cancelS(M, p); await cancelE(O, e); } }
    ok(`Space with ${kind}: owner can't delete`, (await as(O, "delete from spaces where id=$1", [id])).code === "23503");
    ok(`Space with ${kind}: server role and admin can't delete`, (await run(db, "service_role", null, "delete from spaces where id=$1", [id])).code === "23503" && await db.query("delete from spaces where id=$1", [id]).then(() => false, x => x.code === "23503"));
    ok(`Space with ${kind}: plain member deletes nothing`, (await as(M, "delete from spaces where id=$1", [id])).count === 0);
    ok(`Space with ${kind}: everything still there`, (await as(M, "select * from spaces where id=$1", [id])).count === 1 && (await as(M, "select * from expenses where id=$1", [e])).count === 1);
  }

  // ---------------------------------------------------------- former members, removed members, soft-deleted
  { const { id, people: [O, A, B] } = await home(3); const e = idOf(await expense(A, id, 3000, O, [O, A, B])); const s = idOf(await pay(A, id, A, O, 500));
    const reads = async uid => (await Promise.all(["expenses", "expense_splits", "settlements"].map(async t => (await run(db, "authenticated", uid, `select * from ${t}`, [])).count))).reduce((x, y) => x + y, 0);
    ok("current member reads", await reads(A) === 5);
    await db.query("delete from space_members where space_id=$1 and user_id=$2", [id, A]);
    ok("removed member reads nothing", await reads(A) === 0);
    const tries = [await expense(A, id, 100, O, [B]), await pay(A, id, A, O, 1), await cancelE(A, e), await cancelS(A, s), await as(A, "select * from get_space_balances($1)", [id]), await as(A, "select * from list_space_members($1)", [id]), await as(A, "select set_my_space_name($1,'Al')", [id])];
    ok("removed member can do none of the 7 actions", tries.every(r => /not a member|not found/.test(r.err ?? "")), tries);
    ok("removed member's share still counts", (await balances(id)).get(A) === -500 && sum(await balances(id)) === 0);
    await db.query("update auth.users set deleted_at=now() where id=$1", [B]);
    ok("soft-deleted account reads nothing", await reads(B) === 0);
    const n = await run(db, "authenticated", null, "select * from expenses", []); ok("no user id reads nothing", n.count === 0, n); }

  // ---------------------------------------------------------- tampering, even by the trusted server role
  { const { id, people: [A, B] } = await home(2); const e = idOf(await expense(A, id, 1000, A, [A, B])); const s = idOf(await pay(B, id, B, A, 100));
    const server = (q, p) => run(db, "service_role", null, q, p);
    for (const [name, q, p] of [
      ["change amount", "update expenses set amount_cents=5 where id=$1", [e]], ["change payer", "update expenses set paid_by=$2 where id=$1", [e, B]],
      ["change share", "update expense_splits set share_cents=1 where expense_id=$1", [e]], ["change payment", "update settlements set amount_cents=1 where id=$1", [s]],
      ["change recorder", "update settlements set recorded_by=to_user where id=$1", [s]], ["delete expense", "delete from expenses where id=$1", [e]],
      ["delete share", "delete from expense_splits where expense_id=$1", [e]], ["delete payment", "delete from settlements where id=$1", [s]], ["truncate", "truncate expenses cascade", []],
      ["add extra share", "insert into expense_splits values($1,$2,5)", [e, randomUUID()]],
      ["expense without shares", "insert into expenses(id,space_id,seq,description,amount_cents,paid_by,recorded_by) values($1,$2,-1,'x',5,$3,$3)", [randomUUID(), id, A]],
    ]) { const r = await server(q, p); ok("server role can't " + name, /can only be canceled|can't be deleted|must add up/.test(r.err ?? ""), r); }
    await cancelS(B, s); ok("can't un-cancel", !!(await server("update settlements set canceled_at=null,canceled_by=null where id=$1", [s])).err);
    ok("tampering changed nothing", (await balances(id)).get(A) === 500 && sum(await balances(id)) === 0);
    const all = await rows("select e.id from expenses e left join expense_splits s on s.expense_id=e.id group by e.id having e.amount_cents is distinct from sum(s.share_cents)");
    ok("every expense in the database equals its shares", all.length === 0, all); }

  // ---------------------------------------------------------- existing features after 0004
  { const { id, people: [O, M] } = await home(2), X = (await home(1)).people[0];
    const code = (await as(O, "select * from create_space_invite($1)", [id])).rows[0].invite_code;
    ok("invite reuse still works", (await as(O, "select * from create_space_invite($1)", [id])).rows[0].invite_code === code);
    ok("rejoining still works", (await as(M, "select * from join_space_with_code($1)", [code])).rows[0].status === "already_member");
    ok("joining still works", (await as(X, "select * from join_space_with_code($1)", [code])).rows[0].status === "joined");
    ok("renaming a Space still works", (await as(O, "update spaces set name='New' where id=$1 returning id", [id])).count === 1);
    ok("own profile still readable", (await as(M, "select * from profiles")).count === 1);
    if (dumpPath) {
      const l = (await as(M, "insert into grocery_lists(space_id,name) values($1,'G') returning id", [id])).rows[0].id;
      const i = (await as(O, "insert into grocery_items(list_id,name) values($1,'Milk') returning id", [l])).rows[0].id;
      ok("grocery check-off still works", (await as(M, "update grocery_items set is_purchased=true where id=$1 returning purchased_by", [i])).rows[0].purchased_by === M);
      ok("grocery history still works", (await as(O, "select * from grocery_purchase_history where space_id=$1", [id])).count === 1);
      ok("grocery edit and delete still work", (await as(O, "update grocery_items set name='Oat' where id=$1 returning id", [i])).count === 1 && (await as(M, "delete from grocery_items where id=$1 returning id", [i])).count === 1);
    }
    const own = await home(1); await as(own.people[0], "select list_space_members($1)", [own.id]);
    const blocked = async uid => { try { await db.query("delete from auth.users where id=$1", [uid]); return false; } catch (x) { return x.code; } };
    ok("a Space creator's account was already blocked by 0001", ["23503", "23001"].includes(await blocked(own.people[0])));
    await as(own.people[0], "delete from spaces where id=$1", [own.id]);
    ok("creator with no money history can still delete Space, then account", await blocked(own.people[0]) === false); }

  // ---------------------------------------------------------- simultaneous requests (two real connections)
  const c1 = await connect(), c2 = await connect();
  let raced = 0, bothPaid = 0, broke = 0, nameTies = 0, dupes = 0, numbers = 0;
  for (let i = 0; i < 25; i++) {
    const { id, people: [A, B] } = await home(2);
    const e = idOf(await expense(A, id, 1000, A, [A, B]));
    const two = await Promise.all([pay(B, id, B, A, 500, randomUUID(), c1), pay(A, id, B, A, 500, randomUUID(), c2)]);
    if (two.filter(r => !r.err).length !== 1) bothPaid++;
    const s = (await rows("select id,recorded_by from settlements where space_id=$1", [id]))[0]; await cancelS(s.recorded_by, s.id);
    await Promise.all([cancelE(A, e, c1), pay(B, id, B, A, 500, randomUUID(), c2)]);
    if (!await historyValid(id) || sum(await balances(id)) !== 0) broke++;
    const key = randomUUID(); await Promise.all([expense(A, id, 100, A, [B], key, "Tea", c1), expense(A, id, 100, A, [B], key, "Tea", c2)]);
    if ((await rows("select * from expenses where id=$1", [key])).length !== 1) dupes++;
    { const h = await home(3), [P, Q, G] = h.people; await Promise.all([expense(P, h.id, 900, P, [P, Q, G], randomUUID(), "Tea", c1), db.query("delete from auth.users where id=$1", [G])]);
      if (sum(await balances(h.id)) !== 0) raced++; }
    const l = await Promise.all([run(c1, "authenticated", A, "select * from list_space_members($1)", [id]), run(c2, "authenticated", B, "select * from list_space_members($1)", [id])]);
    if (l.some(r => r.err || r.rows.length !== 2)) numbers++;
    const n = await Promise.all([run(c1, "authenticated", A, "select set_my_space_name($1,'Sam')", [id]), run(c2, "authenticated", B, "select set_my_space_name($1,'sam')", [id])]);
    if (n.filter(r => !r.err).length !== 1) nameTies++;
  }
  ok("25x two payments at once: exactly one wins", bothPaid === 0, bothPaid);
  ok("25x account deleted during a save: balances total zero", raced === 0, raced);
  ok("25x cancel and pay at once: history stays valid", broke === 0, broke);
  ok("25x double click: saved once", dupes === 0, dupes);
  ok("25x first listing at once works", numbers === 0, numbers);
  ok("25x same name at once: one wins", nameTies === 0, nameTies);

  // Forced overlap: the first request pauses mid-save, so the second must wait for it.
  const overlap = async (firstUid, firstQ, firstP, second) => {
    await c1.query("begin; set local role authenticated");
    await c1.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: firstUid })]);
    await c1.query(firstQ, firstP);
    let finished = false; const waiting = second().then(r => { finished = true; return r; });
    await new Promise(r => setTimeout(r, 300)); const waited = !finished;
    await c1.query("commit"); return { waited, result: await waiting };
  };
  { const { id, people: [A, B] } = await home(2); const swap = [];
    await as(A, "select list_space_members($1)", [id]);
    const o = await overlap(A, "select set_my_space_name($1,'Temp')", [id], () => run(c2, "authenticated", B, "select set_my_space_name($1,'Other')", [id]));
    ok("forced overlap: name changes take turns", o.waited && !o.result.err, o);
    await as(A, "select set_my_space_name($1,'Ana')", [id]); await as(B, "select set_my_space_name($1,'Bob')", [id]);
    for (let i = 0; i < 60; i++) { const [x, y] = i % 2 ? ["Ana", "Bob"] : ["Bob", "Ana"];
      const r = await Promise.all([run(c1, "authenticated", A, "select set_my_space_name($1,$2)", [id, x]), run(c2, "authenticated", B, "select set_my_space_name($1,$2)", [id, y])]);
      swap.push(...r.filter(q => q.err && !q.err.includes("taken"))); }
    ok("60x swapping names: no deadlock", swap.length === 0, swap[0]); }
  { const { id, people: [A, B] } = await home(2); const e = idOf(await expense(A, id, 1000, A, [A, B]));
    let o = await overlap(B, "select record_settlement($1,$2,$3,$4,$5)", [randomUUID(), id, B, A, 500], () => pay(A, id, B, A, 500, randomUUID(), c2));
    ok("forced overlap: second payment waits, then is refused", o.waited && o.result.err?.includes("more than"), o);
    o = await (async () => { const s = (await rows("select id from settlements where space_id=$1 and canceled_at is null", [id]))[0].id; await cancelS(B, s);
      return overlap(B, "select record_settlement($1,$2,$3,$4,$5)", [randomUUID(), id, B, A, 500], () => cancelE(A, e, c2)); })();
    ok("forced overlap: cancel waits, then is refused", o.waited && o.result.err?.includes("newest first"), o);
    const other = await home(2);
    o = await overlap(A, "select record_expense($1,$2,'Tea',100,$3,$4)", [randomUUID(), id, A, [B]], () => expense(other.people[0], other.id, 100, other.people[0], other.people, randomUUID(), "Tea", c2));
    ok("different Spaces don't wait for each other", !o.waited && !o.result.err, o); }

  // ---------------------------------------------------------- 1,500 random actions, checked every time
  { const { id, people } = await home(5); const pick = a => a[Math.floor(Math.random() * a.length)];
    const model = new Map(people.map(p => [p, 0])), done = []; let bad = 0, saved = 0, canceled = 0, refused = 0;
    const apply = (r, sign) => { for (const [u, v] of r.moves) model.set(u, model.get(u) + sign * v); };
    for (let i = 0; i < 1500; i++) {
      const kind = Math.random();
      if (kind < 0.4) { const payer = pick(people), who = people.filter(() => Math.random() < 0.5), cents = 1 + Math.floor(Math.random() * 20000), by = pick(people);
        const r = await expense(by, id, cents, payer, who);
        const valid = who.length > 0 && !(who.length === 1 && who[0] === payer); if (valid === !!r.err) bad++;
        if (!r.err) { saved++; const sorted = [...who].sort(), rec = { t: "e", id: idOf(r), by, live: true, moves: [[payer, cents], ...sorted.map((u, k) => [u, -(Math.floor(cents / who.length) + (k < cents % who.length ? 1 : 0))])] }; done.push(rec); apply(rec, 1); }
      } else if (kind < 0.75) { const from = pick(people), to = pick(people), by = pick([from, to]), cents = 1 + Math.floor(Math.random() * 15000);
        const valid = from !== to && cents <= -model.get(from) && cents <= model.get(to); const r = await pay(by, id, from, to, cents);
        if (valid === !!r.err) bad++;
        if (!r.err) { saved++; const rec = { t: "s", id: idOf(r), by, live: true, moves: [[from, cents], [to, -cents]] }; done.push(rec); apply(rec, 1); } else refused++;
      } else if (done.length) { const k = Math.random() < 0.5 ? Math.max(0, done.length - 1 - Math.floor(Math.random() * 4)) : Math.floor(Math.random() * done.length), rec = done[k];
        const by = Math.random() < 0.8 ? rec.by : pick(people), valid = by === rec.by && rec.live && !done.slice(k + 1).some(x => x.t === "s" && x.live);
        const r = await (rec.t === "e" ? cancelE : cancelS)(by, rec.id); if (valid === !!r.err) bad++;
        if (!r.err) { canceled++; rec.live = false; apply(rec, -1); } else refused++; }
      const m = await balances(id); if (sum(m) !== 0 || people.some(p => m.get(p) !== model.get(p))) bad++;
      if (i % 100 === 0 && !await historyValid(id)) bad++;
    }
    ok(`1,500 random actions match a separate calculator (${saved} saved, ${canceled} canceled, ${refused} refused)`, bad === 0 && saved > 100 && canceled > 20, { bad, saved, canceled, refused });
    ok("history valid after random actions", await historyValid(id)); }

  // ---------------------------------------------------------- re-run and rollback
  if (!broken) {
    const count = (await rows("select count(*)::int n from expenses"))[0].n;
    await db.query(sql); ok("re-running keeps data and permissions", (await rows("select count(*)::int n from expenses"))[0].n === count && JSON.stringify([...await snapshot()].sort()) === JSON.stringify([...after].sort()));
    const recipe = sql.split("\n").filter(l => l.startsWith("--   ")).map(l => l.slice(5)).join("\n"), from = recipe.lastIndexOf("begin;");
    await db.query(recipe.slice(from, recipe.indexOf("commit;", from) + 7));
    const back = await snapshot();
    ok("rollback restores the old database exactly", JSON.stringify([...back].sort()) === JSON.stringify([...before].sort()));
    await db.query(sql); ok("can be applied again after rollback", (await rows("select to_regclass('public.expenses') t"))[0].t === "expenses");
  }
  // ---------------------------------------------------------- what if the OLD links were relaxed? (temporary database only)
  if (!broken) {
    await db.query("alter table spaces alter created_by drop not null, drop constraint spaces_created_by_fkey, add constraint spaces_created_by_fkey foreign key (created_by) references auth.users(id) on delete set null");
    if (dumpPath) for (const [t, c] of [["grocery_lists", "created_by"], ["grocery_items", "added_by"], ["grocery_items", "purchased_by"], ["grocery_categories", "created_by"]])
      await db.query(`alter table ${t} alter ${c} drop not null, drop constraint ${t}_${c}_fkey, add constraint ${t}_${c}_fkey foreign key (${c}) references auth.users(id) on delete set null`);
    const m = await accountMatrix(true); ok("with old links relaxed, every account can be deleted", Object.values(m).every(v => v === "deleted"), m);
    const { id, people: [O, A, B] } = await home(3); const e = idOf(await expense(O, id, 3000, O, [O, A, B])); await pay(A, id, A, O, 400); const s2 = idOf(await pay(B, id, B, O, 100)); await cancelS(B, s2);
    const was = await balances(id); ok("creator's account deletes", await tryDelete(O) === "deleted");
    const now = await balances(id);
    ok("creator gone: balances unchanged and total zero", [...was].every(([u, v]) => now.get(u) === v) && sum(now) === 0);
    ok("creator gone: remaining members read all history", (await as(A, "select * from expenses")).count === 1 && (await as(B, "select * from expense_splits")).count === 3 && (await as(A, "select * from settlements")).count === 2);
    const x = (await as(A, "select * from expenses where id=$1", [e])).rows[0], y = (await as(A, "select * from settlements where id=$1", [s2])).rows[0];
    ok("creator gone: recorder and canceler kept", x.recorded_by === O && x.paid_by === O && y.canceled_by === B);
    ok("creator gone: not listed, so shown as Former member", (await as(A, "select * from list_space_members($1)", [id])).rows.every(r => r.user_id !== O));
    ok("creator gone: debts can still be settled", !(await pay(B, id, B, O, 1000)).err);
    ok("creator gone: Space still can't be deleted", await db.query("delete from spaces where id=$1", [id]).then(() => false, q => q.code === "23503"));
    ok("creator gone: nobody can cancel the creator's expense (no owner left)", (await cancelE(A, e)).err?.includes("not allowed"));
  }
  console.log(`${(await rows("show server_version"))[0].server_version} | ${dumpPath ? "production schema" : "migrations 0001-0003"}${broken ? " | BROKEN: " + broken : ""} | ${passed} passed, ${failures.length} failed`);
}

try { await main(); } catch (e) { failures.push("crash"); console.log("CRASH", e.message, e.where ?? ""); }
finally { await Promise.allSettled(clients.map(c => c.end())); try { ctl("-m", "immediate", "stop"); } catch { /* already stopped */ } rmSync(work, { recursive: true, force: true }); }
process.exitCode = failures.length ? 1 : 0;
