# Alignment audit: repository vs production (consolidated, final)

**Author:** architect. **Date:** 2026-11-21. **Status:** FINAL after reviewer challenge (`alignment-audit-review.md`, verdict "Approve with fixes"). This is a READ-ONLY audit. Nothing is approved; only the PO approves.
**Inputs:** `audit-backend.md`, `audit-frontend.md`, `alignment-audit-review.md`, `architect-position.md` (join plan), `active-feature.md`, `reviewer-position.md`, `backend-position.md`, `decisions.md`, `CLAUDE.md`, `README.md`, `supabase/migrations/0001_foundation.sql` (`M:`), `src/**`, and the production dump `supabaseremote_public_schema.sql` (`D:`).
**Live DB:** no Supabase MCP tools were available, so nothing was checked against the live database. Everything comes from the dump file plus static reading of the code. No queries were run.

Re-verified against the sources:
- **Grocery objects:** 4 tables, 5 functions, 7 triggers and 13 policies. Production has 20 policies, 7 of them from 0001.
- **0001 objects match production.** The one textual difference is at D:384, where pg_dump qualifies `gen_random_bytes` as `extensions.gen_random_bytes`. That is not drift.
- **Grants:** the 0001 grants (M:161-170) are redundant. The two `revoke ... from public` statements (M:159-160) did take effect (D:776, D:783). No other function revokes PUBLIC, including `join_space_with_code` (D:790-792).

---

## 1. Production-to-codebase mapping

Status key:
- **OK**: in 0001 and used correctly.
- **OK-unused**: in 0001, not used by `src/`.
- **DEFECT**: used incorrectly.
- **UNREP**: in production, but in no migration.

TS types: there is no `Database` type. Clients are untyped at `src/lib/supabase/client.ts:7`, `server.ts:9` and `middleware.ts:14`.

| Production object | Dump | In 0001? | Repo code that uses it | TS type? | Status |
|---|---|---|---|---|---|
| **Tables** | | | | | |
| profiles | D:369 | M:6 | none (filled by trigger on `signUp`, `auth-form.tsx:23`) | none | OK-unused |
| spaces | D:411 | M:14 | embed in `app/page.tsx:23` and `app/spaces/page.tsx:15` | hand-written 3 times (`page.tsx:5`, `spaces/page.tsx:5`, `spaces-client.tsx:9`) | OK |
| space_members | D:399 | M:23 | `spaces/page.tsx:15` is correct. `page.tsx:21-24` orders by a column that doesn't exist and has no user filter. | `MembershipRow` defined twice with different shapes (`page.tsx:8`, `spaces/page.tsx:8`). `role` is typed `string`. | OK / **DEFECT** (page.tsx) |
| space_invitations | D:381 | M:32 | only through the RPC | none | OK |
| grocery_categories / grocery_lists / grocery_items / grocery_purchase_history | D:294 / 335 / 311 / 351 | no | none. `page.tsx:67-71` shows a static mock only. | none | UNREP |
| **Functions** | | | | | |
| create_space(text,text) → table | D:26 | M:82 | `spaces-client.tsx:25` | untyped | OK. Fires the seed trigger. |
| create_space_invite(uuid) → table | D:47 | M:99 | `spaces-client.tsx:43` | untyped | OK |
| join_space_with_code(text) → uuid | D:111 | M:113 | none in the UI, but anon and authenticated can call it through the API (D:790-791) | none | OK-unused. P3 gap at D:126. |
| handle_new_user() | D:65 | M:46 | indirect, via signUp | n/a | OK. Its trigger can't be seen in the dump (Q1). |
| is_space_member / is_space_admin | D:97 / D:81 | M:61 / M:70 | policies only | n/a | OK |
| seed_space_grocery_categories() | D:187 | no | runs inside every `create_space` call | n/a | UNREP |
| record_grocery_purchase / set_grocery_purchase_details / set_updated_at / validate_grocery_item_category | D:135 / 215 / 236 / 250 | no | none | n/a | UNREP |
| **Triggers** | | | | | |
| on_auth_user_created (auth.users) | not in dump | M:58 | indirect | n/a | UNVERIFIED (Q1) |
| create_default_grocery_categories (AFTER INSERT on spaces) | D:517 | no | runs inside `create_space` | n/a | UNREP. Hidden coupling. |
| 6 grocery triggers | D:521-541 | no | none | n/a | UNREP |
| **Policy groups** | | | | | |
| profiles (2), spaces (3), space_members (1), space_invitations (1) | D:719, 723 / 675, 655, 713 / 679 / 647 | M:138-157 | the reads at `spaces/page.tsx:15` go through them | n/a | OK |
| grocery_categories (4), grocery_lists (4), grocery_items (4), grocery_purchase_history (1) | D:635-709 | no | none | n/a | UNREP. Latent gaps, §4. |
| **Relationships** | | | | | |
| 6 FKs from 0001 | D:606-631 | M:7-36 | the embed relies on `space_members_space_id_fkey` (D:621) | union workaround at `page.tsx:8` | OK |
| 12 grocery FKs, 4 of them NO ACTION to auth.users | D:546-601 | no | none | none | UNREP. Part of P5. |
| **Privileges** | | | | | |
| GRANT ALL to anon (D:758-870); default privileges for future objects (D:874-897) | | 0001 assumes narrow grants | n/a | n/a | Docs wrong (A). RLS is the only boundary. |

Also unrepresented: 7 indexes, 2 uniques and 4 checks on the grocery tables (D:304-344, 432-437, 481-505).

---

## 2. Discrepancies, ranked by how likely they are to make join unreliable

| # | Discrepancy | Evidence | Risk | Status |
|---|---|---|---|---|
| 1 | **Stale Space list after `router.refresh()`.** Without the fix, a successful join shows no change on screen. | `spaces-client.tsx:12` | **Join: high.** Planned as F1. | CONFIRMED |
| 2 | **Two competing "0002" plans.** `backend-position.md:139` (privilege hardening) and `:146` (join stays `→ uuid`) conflict with `active-feature.md:28-29`. Also, `backend-position.md:140` plans to create `set_updated_at()`, which **already exists** in production (D:236) and is used by D:521-529. A plain `create` would fail; a `create or replace` with a different body would silently change grocery behaviour. | as cited | **Join: high** if the backend agent reads the stale file. | CONFIRMED |
| 3 | **Default privileges give new functions anon and PUBLIC EXECUTE** (D:885; no PUBLIC revoke on D:790-792). It fails closed, because the function rejects a null uid (D:117), so this is a contract and UX item. The `revoke ... from public, anon` stays **required in 0002**. After it, an absent or expired session gets `42501`/401 (PGRST301 for an expired JWT), which is why Amendment 1 is needed. | as cited | Join: medium | CONFIRMED |
| 4 | **The CLI is linked, migration history is unknown, and `supabase/.temp/` is not gitignored.** `supabase db push` would try to apply every file, and 0001 fails on its non-idempotent `create policy`. | `supabase/.temp/linked-project.json`, `.gitignore:1-8` | Join: medium (process risk at apply time) | SUSPECTED (Q3) |
| 5 | **Grocery write reach.** The join RPC can **already** be called through the API by anyone holding a code (D:790-791; codes come from `spaces-client.tsx:43-47`). Every member passes the grocery policies (D:659-709). The join UI widens this exposure but does not create it. While Spaces have one member each, it is mostly theoretical. | as cited | Join: low to medium, **conditional on the pre-join check** (§6 step 1) | CONFIRMED mechanism; exposure UNKNOWN |
| 6 | **Grocery schema exists only in production.** The repo can't rebuild production, and CLAUDE.md says shopping lists are not built. | D:187-541 | Join: none. **Grocery: high.** | CONFIRMED |
| 7 | **Latent grocery policy gaps** (§4 C-latent). | D:683, 691, 651 | Join: none unless shared data exists. Grocery: high. | CONFIRMED mechanism |
| 8 | **`create_space` is coupled to the seed trigger.** Today it adds 10 rows per Space and no new failure mode. It would fail only if FORCE RLS were enabled **and** the owner lacks BYPASSRLS (Q5), or if table ownership moved to a non-bypass role. The INSERT policy at D:635 would then reject the seed, because the owner's membership row doesn't exist yet (D:34-38). | D:517, 187-209, 308 | Spaces and hardening work: medium | CONFIRMED (conditional) |
| 9 | **Untyped clients and duplicate types.** `role` is typed `string`, although D:404 restricts it to owner, admin and member. | `page.tsx:5,8`, `spaces/page.tsx:5,8`, `spaces-client.tsx:9` | Join: low (runtime guard). Later features: medium. | CONFIRMED |
| 10 | **Home query** orders by `space_members.created_at` (the column is `joined_at`, D:403), has no user filter, drops the error, and its result is never rendered. | `page.tsx:21-24` | Join: none. High once the home page shows Spaces. | CONFIRMED by schema |
| 11 | **File hygiene.** `supabase/remote_public_schema.sql` is empty, the real dump has a typo'd name at the root, and `tsconfig.tsbuildinfo` is untracked. | as cited | Low | CONFIRMED |
| 12 | **`spaces.updated_at` and `profiles.updated_at` are never maintained.** | D:517-541 | Low | CONFIRMED |

Conflicts between the source reports, resolved:
- **Seed trigger "can fail"** (frontend) vs **"no new failure mode"** (backend). The backend is right for now; #8 states the condition under which it would fail.
- **Anon hardening "out of scope"** (frontend) vs **"must revoke"** (backend). Both are right at different scopes. Each *new* object revokes `public, anon` in its own migration. Re-scoping *existing* objects stays P4.

---

## 3. Database types and application contracts

**Recommendation:**
- **Generated types are the single source of truth.** Generate `src/lib/supabase/database.types.ts` from the linked project and wire `<Database>` into all three client factories.
- **Hand-written types only for narrowing**, in `src/lib/`: `SpaceRole = "owner" | "admin" | "member"` and `JoinStatus = "joined" | "already_member"`.
- **Delete the duplicate local types** once the generated file exists.

**Timing:**
- Generate after 0002 is applied, so the join return type is correct.
- This is not a prerequisite for join. The join UI uses the reviewer's runtime guard (`reviewer-position.md:50`).
- Regenerate after every migration.

**Tooling is PO decision P7:**
- The CLI via `npx` needs PO package approval.
- The MCP route is unavailable as configured: `.mcp.json` has `features=database,docs`, which does not include `development`.

**Current contracts:**
- `create_space` (C-1) and `create_space_invite` (C-2) both match production (`audit-backend.md` §2).
- Don't write any grocery contract until a grocery requirement is approved.

---

## 4. Classification

**(A) Missing documentation, types or migration representation.** None of these needs an application feature.
- A1. Grocery objects are absent from the migrations: 4 tables, 5 functions, 7 triggers, 13 policies, 12 FKs, 7 indexes, 2 uniques and 4 checks.
- A2. CLAUDE.md and README don't mention the grocery schema, the seed trigger in `create_space`, or that RLS is the only boundary (D:826-870). CLAUDE.md edits need the PO.
- A3. The 0001 grant block misrepresents effective privileges, and the default-privilege rule isn't documented.
- A4. No `Database` type; local types are duplicated.
- A5. Hygiene: dump file names, and `supabase/.temp/` and `tsconfig.tsbuildinfo` not gitignored.
- A6. The auth trigger, auth settings and migration history aren't recorded (§7).
- A7. No `updated_at` triggers on spaces and profiles.

**(B) Missing application functionality with an approved requirement**
- B1. The join workflow, per P3 (`decisions.md:13`) and README:73. It has two parts:
  - The join UI.
  - Fixing D:126, where an existing member consumes a use. That violates P3 and is fixed by 0002 itself.
- Nothing else qualifies. Member, role and deletion UI depend on the pending P6. Grocery is deferred (`decisions.md:14`). **The grocery tables do not create a (B) gap.**

**(C) Production defects**
- **C1. Home query** at `page.tsx:21-24`. Current but latent: its result is never rendered.
- **C2. Unscoped `spaces` UPDATE** (P-6, known P4). Admins can rewrite `created_by`.

**C-latent. Grocery risks.** There is no UI and no approved requirement. These need a decision before any grocery feature, and before join only if the pre-join check finds shared data.
- **Defects by the schema's own intent:**
  - **P-7: attribution forgery.** INSERT binds `added_by` (D:659), and the trigger binds `purchased_by` (D:220-222), but UPDATE (D:683) has no column restriction. So `added_by` can be forged through UPDATE, and `purchased_by`/`purchased_at` can be forged on INSERT or on any UPDATE that leaves `is_purchased` out of the SET list.
  - **P-10: privilege bypass, MEDIUM.**
    1. A plain member of shared Space A creates their own Space B (`create_space`).
    2. They set `grocery_lists.space_id = B`. USING passes on A, and WITH CHECK passes on B (D:691).
    3. The list and its items disappear from A. This gets around the admin-only DELETE (D:643).
    4. A's history rows point at a list A's members can no longer read.
- **Intent-dependent:**
  - P-8: insert with `is_purchased=true` skips history.
  - P-9: history inflation with no correction path.
  - P-11: an admin moves a category across Spaces. LOW, because admins can already delete categories (D:639).
  - P-13: existence oracle in the category trigger.

**Design debt pending P5 (not a defect).** User deletion is blocked by `spaces.created_by` RESTRICT (D:631, a deliberate choice in M:18) and by 4 NO ACTION grocery FKs (D:546, 556, 571, 576).
- **P5 must be widened.** The seed trigger makes **every Space creator** the `created_by` of 10 category rows (D:301 default + D:546), whether or not they ever use grocery. Fixing `spaces.created_by` alone will not unblock deletion.
- P5's scope must include D:546, 556, 571 and 576, plus the NOT NULL on `grocery_lists.created_by` (D:340).

---

## 5. Impact on the pending join plan (`architect-position.md`)

1. **Numbering: keep `0002_join_space_status.sql`.** The coordinator has withdrawn its 0003 suggestion.
   - Order doesn't affect the final state. The join function references only 0001 tables, and no grocery object or trigger depends on it (D:111-130, D:517-541).
   - The name is already cited in `active-feature.md:28`, plan §3.3/§5/§7 and `reviewer-position.md`.
   - **Safety comes from two measures, not from the number:**
     - Any future grocery baseline must be a **no-op if applied** to production:
       - Use `if not exists` throughout.
       - Guard policies with `pg_policies` existence checks.
       - Do **not** include a `create or replace function` whose body differs from the dump.
     - Adopt the rule: hand-apply only, **no `supabase db push` and no `migration repair`**.
   - A "do not apply" header alone does not stop the CLI.
2. **anon/PUBLIC revoke: required as specified.** `drop` + `create` picks up the anon default (D:885) and the PUBLIC default. Keep `revoke all ... from public, anon` and `grant ... to authenticated`, plus Amendment 2's `has_function_privilege` check in B3.
3. **Contract:**
   - The return shape is unchanged.
   - Amendment 1 (treat `42501`/401 as signed out) is **required**. It also covers the expired-JWT case (PGRST301), both before and after 0002.
   - No grocery change: the RPC writes only `space_members` and `space_invitations`.
4. **Gate** (`decisions.md:16`): the dump fully answers Q-A to Q-E (Q-A D:111-130, Q-B D:790-792, Q-C D:381-405, Q-D D:391-392/462/472, Q-E D:647/679/742-745), **provided it is complete and current**. Whether the dump satisfies the gate is a PO decision. Q6 is optional before join.
5. **Add to plan §6 (informational):** join widens grocery write reach (§2 #5). It doesn't change scope unless the pre-join check finds shared data.

---

## 6. Recommended alignment sequence

**Before join implementation**

| # | Owner | Step | PO approval? |
|---|---|---|---|
| 1 | PO | Confirm the dump is current and that no other app or client uses this Supabase project. Run two SELECTs: **Q10** (grocery data volume) and `select space_id, count(*) from public.space_members group by 1 having count(*) > 1;`. **Join blocks only if real grocery data or shared Spaces already exist.** In that case, the PO decides on the P-7/P-10 fixes first. Q6 is optional. | n/a (PO action) |
| 2 | PO | Decide: (a) whether the dump satisfies the Q-A to Q-E gate; (b) the join plan's Q1-Q4 and Amendments 1-4. Numbering stays 0002, so no decision is needed there. | **Yes** |
| 3 | Coordinator | Record the decisions. Mark `backend-position.md` superseded, citing both the conflicting 0002 (:139, :146) and the `set_updated_at()` collision (:140 vs D:236). Adopt the no-`db push`/`migration repair` rule. Require future migrations to check the dump for name collisions, not just 0001. | Yes, for the rule |
| 4 | backend-engineer → code-reviewer → PO | Write, review and apply `0002_join_space_status.sql`. Verify with Q-A and `has_function_privilege`. | **Yes** (destructive drop) |
| 5 | frontend-engineer → code-reviewer → coordinator | F1 (the stale-list fix, top join risk) and F2 in `spaces-client.tsx`. They can be built in parallel with step 4 but must not merge before it. Then run tsc, lint and build. | No (already in plan) |

**After join**

| # | Owner | Step | PO approval? |
|---|---|---|---|
| 6 | Coordinator / backend / frontend | Generate types, add the role and status unions, remove the duplicate types. | Yes (P7) |
| 7 | Coordinator | Update CLAUDE.md and README. Fix the dump file names. Gitignore `supabase/.temp/` and `tsconfig.tsbuildinfo`. | Yes (CLAUDE.md, file deletes) |
| 8 | backend → reviewer | Grocery baseline migration (no-op-if-applied, per §5.1). | Yes (whether to capture it) |
| 9 | frontend | Fix or remove the `page.tsx:21-24` query. | No |
| 10 | backend | P4 hardening, then P5 with the widened scope from §4. | Yes (P4, P5) |
| 11 | PO → architect | **Before any grocery feature:** decide the grocery rules (P-7 to P-13), then plan the fixes. | Yes |

Optional: P2 (authenticate the read-only MCP already configured in `.mcp.json`) would let agents run the SELECT queries in place of the PO.

---

## 7. Unknowns that need the PO (deduplicated)

These can't be seen in the dump. Queries Q1-Q12 are SELECT-only, with the full SQL at `audit-backend.md:279-330`.

| Unknown | Query | Needed before |
|---|---|---|
| Is the dump current? Does any other app or client use this project? Who created the grocery schema, and was it intended? | none (PO knowledge) | **Join** (currency, other clients); grocery (intent) |
| Existing grocery data and Spaces with more than one member | Q10 + member count (§6 step 1) | **Join** |
| Migration history | Q3 | Any CLI use |
| Does `postgres` have BYPASSRLS? Table owners and FORCE RLS? | Q5, Q4 | Hardening (§2 #8) |
| Effective EXECUTE per function | Q6 | Optional (currency check) |
| `on_auth_user_created` exists and is enabled | Q1 | Profile work |
| Extensions | Q2 | Baseline |
| Storage buckets, Realtime publication, cron jobs, event triggers, webhooks | Q7, Q8, Q11 | Baseline / grocery |
| Spaces missing the seeded categories | Q9 | Grocery |
| Auth settings: email confirmation, Site URL, minimum password length (client enforces 8, `auth-form.tsx:47`), email templates | Q12 + Dashboard | Auth work |

---

## 8. Reviewer challenge: resolved

| Reviewer item | Correction | How it was applied |
|---|---|---|
| C-2 | Ranking contradicted its own rule | §2 re-ranked by join impact: F1 is #1, competing 0002 #2, revoke #3 (downgraded to medium), CLI #4, grocery reach #5. |
| C-1 | The join RPC is already callable through the API | §1 and §2 #5 reworded: the join UI widens exposure, it doesn't create it. Q10 and the member-count SELECT added to §6 step 1, which blocks join only if shared data exists. |
| C-4 | Grocery gaps are latent, not current defects | §4 moves them to "C-latent". P-7 and P-10 are flagged as contradicting the schema's own intent; P-8, P-9, P-11 and P-13 are intent-dependent. |
| C-3 | P-10 is a privilege bypass | §4: P-10 rated MEDIUM with the bypass scenario against D:643. P-11 stays LOW. |
| C-5 | User deletion is P5 design debt | §4: moved out of (C). P5 scope widened to the 4 grocery FKs and D:340, because of the 10 seeded rows per creator. |
| Finding 9 | FORCE RLS breakage overstated | §2 #8: made conditional on BYPASSRLS (Q5) or an ownership change. |
| Finding 15 / C-8 | Q-B overstated as partial; Q6 not required | §5.4: the dump fully answers Q-A to Q-E if it is current. Q6 is optional in §6 and §7. |
| Finding 16 | "Any member can reach the gaps" overstated | §2 #5: stated as mostly theoretical while Spaces are single-member. |
| C-6 | `set_updated_at()` collision | §2 #2 and §6 step 3 cite `backend-position.md:140` vs D:236 as a further reason to supersede it. Name-collision check against the dump added. |
| C-7 | C1 belongs in (B) | D:126 is now part of B1 and has been removed from (C). |
| Numbering (§3 of review) | Keep 0002; safety comes from idempotence | §5.1: 0002 kept, coordinator's 0003 withdrawn. Baseline must be a no-op if applied, plus the no-push rule. |
| §5 of review (LOW) | `tsconfig.tsbuildinfo`; PGRST301 | Added to A5/§6 step 7, and to §2 #3 and §5.3. |

### Agent Sign-off
- **Agent:** architect
- **Position:**
  - The grocery drift does not block join, unless the pre-join check finds real grocery data or shared Spaces.
  - Keep `0002_join_space_status.sql` with the `public, anon` revoke and Amendment 1.
  - F1 is the top join risk.
  - The grocery objects need representation (A) and a rules decision before any grocery feature, not new features now.
- **Confidence:** HIGH on dump-versus-code findings. MEDIUM on runtime behaviour (nothing was executed). LOW on anything outside `public`, and on dump currency.
