# Architect: Plan for Space invitation / joining

**Date:** 2026-11-21
**Status:** PLAN, not approved. Only the PO approves. The one approved input is decisions.md P3, the re-join rule: no use consumed, role kept, user directed to the Space.
**Inputs read:** `CLAUDE.md`, `.claude/coordination/active-feature.md` (R1-R8, Q1-Q4), `.claude/coordination/decisions.md`, `supabase/migrations/0001_foundation.sql`, `src/app/page.tsx`, `src/app/spaces/page.tsx`, `src/app/login/page.tsx`, `src/components/spaces-client.tsx`, `src/components/auth-form.tsx`, `src/middleware.ts`, `src/lib/supabase/client.ts`.

## 0. Live database verification

**Not performed.** No Supabase MCP tools (`list_tables`, `list_migrations`) are exposed in this architect session, so I checked everything against the file `0001_foundation.sql` only. Git also shows `0001` as modified since the initial commit, so drift between the file and the live DB is possible. Before 0002 is applied, the PO should run these read-only queries in the SQL Editor and send back the output:

```sql
-- Q-A. Every public function: signature, return type, security definer, search_path, body. Also catches overloads.
select p.oid::regprocedure as signature, pg_get_function_result(p.oid) as returns,
       p.prosecdef as security_definer, p.proconfig, pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('join_space_with_code','create_space','create_space_invite','is_space_member','is_space_admin');

-- Q-B. Who can EXECUTE them (expect: anon present = the Supabase default privilege is still in effect).
select routine_name, grantee, privilege_type
from information_schema.routine_privileges
where routine_schema = 'public'
  and routine_name in ('join_space_with_code','create_space','create_space_invite','is_space_member','is_space_admin')
order by routine_name, grantee;

-- Q-C. Columns of the two tables the RPC touches.
select table_name, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public' and table_name in ('space_invitations','space_members')
order by table_name, ordinal_position;

-- Q-D. Constraints (expect space_members_pkey on (space_id,user_id), invite_code unique, role/max_uses/uses checks).
select conrelid::regclass as tbl, conname, pg_get_constraintdef(oid) as def
from pg_constraint
where conrelid in ('public.space_members'::regclass, 'public.space_invitations'::regclass)
order by 1, 2;

-- Q-E. RLS status and policies (expect select-only policies on both tables, no insert/update).
select c.relname, c.relrowsecurity from pg_class c
where c.oid in ('public.space_members'::regclass, 'public.space_invitations'::regclass);
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies where schemaname = 'public' and tablename in ('space_members','space_invitations');
```

**Gate:** if Q-A shows more than one `join_space_with_code` overload, or a body that differs from `0001:113-130`, stop and re-plan before 0002 is written.

## 1. Goal & scope

**In scope:**
- A new migration `0002` that fixes `join_space_with_code`, so that an existing member consumes no use and the RPC returns a status.
- A join-by-code UI on `/spaces`.
- After joining, directing the user to the Space.
- Error states.

**Out of scope:**
- Member management.
- An invite revocation UI.
- Grocery management.
- Privilege hardening of `spaces` (P4).
- `created_by` changes (P5).
- The "Invite people" button being shown to plain members (`spaces-client.tsx:63`).
- A per-Space page, unless the PO picks Q1 option b.
- A shareable link, unless the PO picks Q2 option b.

## 2. Current state

- **The table:** `space_invitations` is defined at `0001:32-42`. `invite_code` is unique and upper-case hex (:35). `max_uses` is 1-100 (:38), `uses >= 0` (:39), and `revoked_at` is nullable (:40). There is no `uses <= max_uses` CHECK.
- **The membership key:** the `space_members` PK is `(space_id, user_id)` (:28). The role check is at :26.
- **The function:** `join_space_with_code(code text) returns uuid` (:113-130).
  - It rejects a null `auth.uid()` (:118).
  - It locks the invitation with the validity filter inside the WHERE, using `for update` (:119-122).
  - It returns one combined error message for any failure (:123).
  - The insert uses `on conflict do nothing` (:126), and then `uses = uses + 1` runs **unconditionally** (:127). **This is the P3 bug:** a re-join burns a use. The role is not changed.
- **Helpers:** `is_space_member` and `is_space_admin` (:61-79) are security definer with `search_path = ''`.
- **RLS:**
  - `space_members` can be read by members (:153-154).
  - `space_invitations` can be read by admins only (:156-157).
  - Neither table has an insert or update policy.
- **Grants:** `0001` grants `execute ... join_space_with_code(text) to authenticated` (:165) but never revokes it from `public` or `anon`. Only the two helpers get a `revoke ... from public` (:159-160). With Supabase's default privileges, `anon` most likely still has EXECUTE (check with Q-B). The function fails closed for `anon` at :118.
- **Callers:** nothing in `src/` calls `join_space_with_code`. The only RPC calls are `create_space` (`spaces-client.tsx:25`) and `create_space_invite` (`spaces-client.tsx:43`). Both unwrap the result with `Array.isArray(data) ? data[0] : data` (:27, :45).
- **Routes:** the app has only `/`, `/login`, `/signup` and `/spaces`. There is no `/spaces/[id]` and no `/join`.
- **Server page:** `/spaces` redirects to `/` when Supabase is unconfigured (`spaces/page.tsx:12`) and to `/login` when there is no user (:14). It fetches the user's memberships with the server client (:15).
- **Client state bug that matters here:** `spaces-client.tsx:12` copies `initialSpaces` into `useState` once and never re-syncs. After `router.refresh()`, a newly joined Space would **not appear**. Create only works today because it inserts optimistically (:28). Join can't do that, because it doesn't know the Space's name.
- **Login:** `auth-form.tsx:25,30` hard-codes `router.push("/spaces")`. There is **no** `next` or return-URL support, and `login/page.tsx:2` passes no params.
- **Middleware:** `src/middleware.ts` only refreshes the session and does no route protection, so it needs no change.

## 3. Design

### 3.1 Q4: how to change the return type. Recommendation: Option A (drop and recreate under the same name, inside one explicit transaction)

| Option | Pros | Cons |
|---|---|---|
| **A. `drop function` + `create function`, same name** | One function and one name. The buggy version stops existing. Postgres DDL is transactional, so wrapping both statements in `begin; ... commit;` means other sessions see either the old function or the new one, never neither. That removes the "window" concern. No caller exists today, so nothing breaks. | It is a destructive statement and needs PO approval at apply time. Grants are lost and must be re-applied in the same transaction. Rollback is another drop and create. |
| B. New name (e.g. `join_space`), old one left in place | Purely additive. | The buggy `join_space_with_code` stays callable by `authenticated` (and probably `anon`). You'd end up with two names for one operation forever. You could patch the old body with `create or replace` (same `uuid` return), but then there are two bodies to keep in sync. |
| C. Keep `returns uuid` | No DDL risk. | "Already member" can't be expressed in a uuid. The client would have to query `space_members` before the call. That is racy, it's an extra round trip, and the logic would live in the client, which goes against the "DB is the boundary" rule. Alternatively, abuse a raised notice or exception for a success path. |

**Recommendation: A.** Wrap it in `begin`/`commit`, use `drop function if exists public.join_space_with_code(text);` (the exact signature, **no `cascade`**, so the drop fails safely if anything unexpected depends on it), and re-apply the grants inside the same transaction.

### 3.2 Q3: order of the membership check vs. the validity check (PO decides)

- **Option M ("membership first").** Lock the invitation by code alone (`for update`). If the caller is already a member of `invitation.space_id`, return `already_member` **even if** the code is expired, revoked or exhausted. Otherwise check validity and raise the combined error.
  - Pros: P3 reads "valid invite code", so this goes further than P3 requires. It is friendlier to a member re-using an old link. There is no security cost: the caller already has full read access to the Space.
  - Cons: it is slightly looser than the strict wording. A member can tell that a dead code exists for their own Space, which is a negligible leak.
- **Option V ("validity first", matching 0001's current order).** Keep the validity filter in the WHERE. An expired, revoked or exhausted code gives the error even for an existing member.
  - Pros: strict, and it matches P3 literally.
  - Cons: a confusing error for a member ("invalid code" for their own Space).
- **Both options:**
  - A non-existent code and a dead code give the **same** message to non-members, so there is no code-enumeration oracle.
  - No use is consumed on any `already_member` path.
- **Architect lean:** M. The PO must choose, because it changes R3/R4 test outcomes. With V, test 9 in §7 expects the error instead.

### 3.3 Function specification (backend-engineer authors the file; this is the normative spec)

File: `supabase/migrations/0002_join_space_status.sql`. It contains only the statements below, in this order:

```sql
begin;

drop function if exists public.join_space_with_code(text);

create function public.join_space_with_code(code text)
returns table(space_id uuid, status text, role text)
language plpgsql security definer set search_path = ''
as $$
declare
  invitation public.space_invitations%rowtype;
  existing_role text;
begin
  if auth.uid() is null then raise exception 'You must be signed in.'; end if;

  -- Option M: lock by code only. (Option V: keep 0001's validity filter here and drop the later validity IF.)
  select i.* into invitation from public.space_invitations i
  where i.invite_code = upper(trim(code))
  for update;
  if not found then raise exception 'That invite code is invalid, expired, or has reached its limit.'; end if;

  select sm.role into existing_role from public.space_members sm
  where sm.space_id = invitation.space_id and sm.user_id = auth.uid();
  if found then
    return query select invitation.space_id, 'already_member'::text, existing_role;
    return;
  end if;

  if invitation.revoked_at is not null or invitation.expires_at <= now() or invitation.uses >= invitation.max_uses then
    raise exception 'That invite code is invalid, expired, or has reached its limit.';
  end if;

  insert into public.space_members (space_id, user_id, role)
  values (invitation.space_id, auth.uid(), 'member')
  on conflict do nothing;            -- no conflict target: see note 1
  if not found then                  -- the same user joined concurrently via a different code
    select sm.role into existing_role from public.space_members sm
    where sm.space_id = invitation.space_id and sm.user_id = auth.uid();
    return query select invitation.space_id, 'already_member'::text, existing_role;
    return;
  end if;

  update public.space_invitations i set uses = i.uses + 1 where i.id = invitation.id;
  return query select invitation.space_id, 'joined'::text, 'member'::text;
end;
$$;

revoke all on function public.join_space_with_code(text) from public, anon;
grant execute on function public.join_space_with_code(text) to authenticated;

commit;
```

Notes for the backend-engineer:

1. **OUT-parameter ambiguity.** `returns table(space_id, status, role)` creates plpgsql variables with those names. Every column reference must be alias-qualified (`i.`, `sm.`). `on conflict (space_id, user_id)` raises "column reference is ambiguous" in this setting, which is why the spec uses `on conflict do nothing` with no target. The PK at `0001:28` is the only unique constraint on the table. Don't use `#variable_conflict`.
2. **Concurrency (R6).**
   - `for update` on the invitation row serialises every join on the same code.
   - Under READ COMMITTED, the waiting transaction gets the latest row version. Its membership and validity checks run as new statements after the lock is granted, so they see the first transaction's committed insert and its `uses` value.
   - So `uses` can't pass `max_uses`, and the same user racing on the same code gets `joined` once and `already_member` once.
   - The same user racing via **two different codes** for one Space is covered by the `not found` branch after the insert (only one insert succeeds, and only that one increments).
3. **Grants.** `create function` after a drop picks up Supabase's default privileges (EXECUTE for `anon`, `authenticated` and `service_role`). That is why the spec revokes from `public, anon` explicitly. This narrows `anon` compared with `0001:165`, which is intended.
4. **Not part of 0002:** no table changes, no new policies, and no edits to `0001`. A `uses <= max_uses` CHECK is optional defence in depth. Leave it out, because it falls under P4 hardening.
5. **Schema cache.** Supabase reloads the PostgREST schema on DDL. If the RPC returns PGRST202 right after the apply, run `notify pgrst, 'reload schema';`.
6. **Rollback.** Run `begin; drop function public.join_space_with_code(text);`, then re-run `0001:113-130`, then re-run the grant at `0001:165`, then `commit;`.

### 3.4 Q1: "directed to the Space"

- **(a) Smallest viable, recommended.** Stay on `/spaces`:
  1. After the RPC succeeds, call `router.refresh()`.
  2. Highlight the joined Space's card (ring and `scrollIntoView`).
  3. Show a notice: "You joined {name}." or "You're already a member of {name} ({role})."
  - No new route is needed.
  - Hold the redirect target in one constant or helper, so that switching to `/spaces/{id}` later is a one-line change.
- **(b)** A minimal `/spaces/[id]` server page. It would do the auth check, `select` the Space under RLS, and call `notFound()` when the Space isn't visible.
  - This is more scope: a new route, the degraded-mode handling repeated, and empty content until grocery or expenses exist.
  - Defer it until a feature needs a per-Space page.

### 3.5 Q2: entry point and return-after-login

- **(a) Smallest viable, recommended for this milestone.**
  - A "Join a Space" button and code form on `/spaces`, next to "Create a Space".
  - R7 is already satisfied: signed-out users hitting `/spaces` are redirected to `/login` (`spaces/page.tsx:14`), and the RPC rejects a null uid.
  - There is no link and no `next` param.
  - "Invite people" keeps copying only the code (`spaces-client.tsx:47`).
- **(b) Follow-up, only if the PO wants share links.**
  - `/join?code=XXXX`: a server page that does the auth check and degraded-mode handling, then passes `code` to a client component that pre-fills the input and requires an explicit submit (no auto-join on GET).
  - `auth-form.tsx` gains a `next` param. It must be validated as a relative path: it starts with `/`, doesn't start with `//` or `/\`, and falls back to `/spaces`. Otherwise it is an open redirect.
  - `login/page.tsx` and `signup/page.tsx` pass `searchParams`.
  - The invite copy changes to a URL.
  - Known gap: signup with email confirmation loses `next`, because no `/auth/callback` route exists.

## 4. Contract (frontend depends on exactly this)

**Call:**
```ts
const { data, error } = await supabase.rpc("join_space_with_code", { code: input });
```
- The argument is named `code` and is a `text`. Send the raw input. The DB applies `upper(trim())` (R5). The client may also trim, and should block an empty submit.

**Return:** the RPC returns a table, so supabase-js returns an **array** with one row: `[{ space_id: string /* uuid */, status: "joined" | "already_member", role: "owner" | "admin" | "member" }]`. The `joined` status always has role `member`. Unwrap it with the existing pattern:
```ts
const row = Array.isArray(data) ? data[0] : data;
if (!row || typeof row !== "object" || !("status" in row)) throw new Error("Couldn't join the Space.");
```
The guard also catches the pre-0002 function, which returns a bare uuid string.

**Errors:** both are raised with SQLSTATE `P0001`, and `error.message` is the exact text below.

| Message | When |
|---|---|
| `You must be signed in.` | No session |
| `That invite code is invalid, expired, or has reached its limit.` | The code doesn't exist, or it is revoked, expired or exhausted, and the caller is not a member (under Option V, also when the caller is a member) |

- If `error.code === "P0001"`, show `error.message`. Otherwise show a generic "Couldn't join the Space. Please try again." Don't surface raw Postgres or PostgREST text.
- On "You must be signed in.", use `router.push("/login")`.

**Side effects:**
- `joined`: one `space_members` row and `uses + 1`.
- `already_member`: no writes at all.
- Error: no writes at all.

**Reads after joining:** the existing `space_members` / `spaces` select in `spaces/page.tsx:15` returns the new Space under the existing RLS (`0001:143-144`, `:153-154`). No new read policy is needed.

## 5. Work breakdown

| # | Owner | Task | Files | Depends on |
|---|---|---|---|---|
| 0 | PO | Run queries Q-A to Q-E (§0) and send back the output | none | none |
| B1 | [backend-engineer] | Write `0002_join_space_status.sql` per §3.3 with the Q3 option the PO chose | `supabase/migrations/0002_join_space_status.sql` (new file only) | 0, PO decides Q3/Q4 |
| B2 | code-reviewer | Review B1 | none | B1 |
| B3 | PO | Approve and apply 0002 by hand in the SQL Editor (the whole file in one run), then re-run Q-A/Q-B to confirm the `returns table`, no anon grant, and authenticated granted | none | B2 |
| F1 | [frontend-engineer] | `spaces-client.tsx`: re-sync the list from `initialSpaces` after `router.refresh()`, e.g. `useEffect(() => setSpaces(initialSpaces), [initialSpaces])`. Create must keep working. | `src/components/spaces-client.tsx` | none (can start now) |
| F2 | [frontend-engineer] | `spaces-client.tsx`: a "Join a Space" toggle and form (code input with `autoCapitalize="characters"`, `autoComplete="off"`, `maxLength≈32`, busy state, empty-submit guard). Call the RPC per §4, unwrap, then `router.refresh()`, show the notice, and highlight `space_id` (Q1a). Use the same form and pill styles as the create form at :60. | `src/components/spaces-client.tsx` | F1. Can be built against the contract before B3, **but must not be verified or merged until B3 is applied** (before that, the guard makes every join show the generic error) |
| F3 | [frontend-engineer] (only if Q2b) | `/join` page, plus validated `next` in `auth-form.tsx` and the login/signup pages | `src/app/join/page.tsx`, a new client component in `src/components/`, `src/components/auth-form.tsx`, `src/app/login/page.tsx`, `src/app/signup/page.tsx` | F2 |
| R | code-reviewer | Review F1/F2 (and F3), then the coordinator runs tsc, lint and build | none | F2 |

- **File ownership:** backend touches only `supabase/migrations/0002_*.sql`. Frontend touches only `src/components/spaces-client.tsx` (plus the F3 files if approved). `src/app/spaces/page.tsx` needs no change under Q1a/Q2a.
- The backend and frontend file sets don't overlap, so B1 and F1/F2 can run in parallel once the contract is fixed.
- **Degraded mode:** under Q1a/Q2a, nothing changes (`/spaces` still redirects to `/` when unconfigured). If F3 is built, `/join` must copy the `try { createClient } catch { redirect("/") }` pattern from `spaces/page.tsx:12`.

## 6. Risks & conflicts

1. **The destructive DDL in 0002 (Option A)** needs explicit PO approval at apply time. Mitigations: run it in one transaction, use the exact signature, no `cascade`, and a rollback is documented (§3.3 note 6).
2. **Drift** between the live DB and the `0001` file (it shows as modified in git) is unverified until Q-A to Q-E are run.
3. **The ambiguous-column trap** with `returns table` (§3.3 note 1). If missed, it shows up at runtime and not at apply time, because plpgsql bodies are only checked when they run. Test 2 in §7 catches it.
4. **Grants on recreate:** if the `revoke ... anon` line is dropped, `anon` gets EXECUTE through the defaults. It is low impact (the function fails closed at the uid check), but it is a regression against the intent.
5. **The stale client list** (`spaces-client.tsx:12`): without F1, a successful join looks like nothing happened.
6. **Exact error-message matching:** the frontend keys only on `P0001` and the "signed in" text. If backend changes either message, that is a contract break and needs a coordinated change.
7. **Q2b open-redirect risk:** any `next` param must be validated (§3.5).
8. **Out-of-scope trap:** members still see "Invite people" and get a raw RPC error (`spaces-client.tsx:50,63`). It is not fixed here. Don't let F2 grow into role-gating.

## 7. Manual test checklist

**Setup:**
- Users A (owner of Space S), B (not a member), C and D (not members).
- A creates code K with the default `max_uses` of 20.
- Read `uses` in the SQL Editor with `select uses, max_uses, expires_at, revoked_at from public.space_invitations where invite_code = 'K';`. This is read-only.

| # | Req | Steps | Expected |
|---|---|---|---|
| 1 | R1 | B signs in and opens `/spaces` | The join form is visible and submits |
| 2 | R2 | B enters K | Status `joined`. S appears in B's list with the `member` badge and is highlighted, with the notice "You joined S". `uses` goes from 0 to 1. |
| 3 | R3 | B enters K again | `already_member`, role `member`, the notice, S highlighted. `uses` is still 1. |
| 4 | R3 | A (the owner) enters K | `already_member`, role `owner` (not downgraded). `uses` is still 1. |
| 5 | R5 | C enters `"  k  "` (lower case, padded) | `joined` |
| 6 | R4 | D enters `NOTACODE` | The combined error. No membership. No `uses` change on any row. |
| 7 | R4 | PO sets K2's `expires_at` in the past (a SQL Editor write, PO-only test step), then D enters K2 | The combined error. No change. |
| 8 | R4 | The same with K3 `revoked_at = now()`, and with K4 `uses = max_uses` | The combined error. No change. |
| 9 | R3/Q3 | B enters expired K2 for S | Option M: `already_member`, no change. Option V: the combined error, no change. |
| 10 | R6 | K5 with `max_uses = 1`. C2 and D submit at the same moment in two browsers | Exactly one gets `joined`, the other gets the error. `uses = 1`. |
| 11 | R7 | Signed out, open `/spaces` | Redirect to `/login`. (Optional: call the RPC with the anon key and expect a permission error after 0002.) |
| 12 | R8 | `git diff supabase/migrations/0001_foundation.sql` | Unchanged by this feature. 0002 exists. Q-A shows the `returns table` signature. Q-B shows no `anon`. |
| 13 | Degraded | Unset the env vars and run `npm run dev` | `/` renders and `/spaces` redirects to `/` |
| 14 | Regression | Create a Space and copy an invite | Still works. The new Space shows after refresh (F1). |

## 8. Open questions for the PO

1. **Q3:** Option M (members are recognised even with a dead code) or Option V (strict)?
2. **Q4:** Approve Option A (drop and recreate in one transaction) as the destructive step in 0002?
3. **Q1:** Accept (a), meaning stay on `/spaces` with a highlight, for now?
4. **Q2:** Accept (a), a code field only? Or should (b), share links with return-after-login, be in this milestone?
5. Run queries Q-A to Q-E now, or authenticate the read-only MCP (P2)?

### Agent Sign-off
- **Agent:** architect
- **Position:** Plan only. Recommends Option A for Q4, leans Option M for Q3 (PO decides), and (a) for Q1 and Q2. Nothing is approved.
- **Confidence:** HIGH on the code-level findings and the function logic. MEDIUM on runtime behaviour (no DB access, nothing executed). LOW on live-DB parity until Q-A to Q-E are run.
