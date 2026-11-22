# STATE

What is true **now**. The coordinator is the only writer. Last updated: **2026-11-21**.
History: `PROGRESS.md`. Approved decisions: `DECISIONS.md` (referenced as A1, B4, …). Evidence: `archive/README.md`.

---

## 1. Active feature: Space joining with an invite code

**Status: implemented and reviewed locally. Migration 0002 is NOT applied to production. Waiting for the PO's approval to apply it by hand (B5).**

| Item | State |
|---|---|
| `supabase/migrations/0002_join_space_status.sql` | Reviewed (Approve), tested, production preflight passed. Committed `dfaae07` on `feature/space-joining` (pushed 2026-11-22). **Not applied.** |
| `src/components/spaces-client.tsx` | Join UI built and reviewed (Approve). Committed `d6b64d7`, pushed. **Do not deploy before 0002 is applied.** |
| Local SQL tests | 37/37 behavior, 7/7 verification blocks, 3/3 rollback; a control run reproduces the bug. Harness: `archive/2026-11-21-space-joining/sqltest/` |
| Not verified | Real concurrency, PostgREST's HTTP status for anon, the browser UI, a real SQL Editor run |

**Issue added to scope (2026-11-21, PO browser test):** a join succeeds in Supabase, but the UI shows "We couldn't confirm the result…".
- **Root cause (reproduced):** production still runs the **old** `join_space_with_code`, which returns a bare uuid. A read-only anonymous probe returned `P0001 "You must be signed in."`; with 0002 applied it would be refused with a permission error (42501).
- The UI was deployed and tested before 0002, against the deployment order. The new-contract shape guard correctly rejects the bare uuid and shows the M2 fallback message.
- Side effect: under the old function, every test join, including re-joins by existing members, consumed an invite use (the P3 bug).
- **Fix chosen (B10):** apply 0002; no frontend compatibility path. **Now:** preflight package ready and reviewed (Approve with fixes, applied). Queries: `archive/2026-11-21-space-joining/preflight.sql` and `postflight.sql`, validated locally (18 OK / 0 CHECK each). **Production preflight run by the PO (2026-11-21): all expected checks OK.**
  - Body md5 `2e8c2f17…` matches 0001, so production has no manual edits.
  - PUBLIC, anon and authenticated all have EXECUTE. No dependents, no triggers. Owner `postgres`. PG 17.11. Session role `postgres`. No migration history table.
  - Info: 3 invites (3 live), 4 uses consumed; 4 Spaces / 7 members / **3 shared Spaces**, so the latent grocery gaps already apply to real shared Spaces (PO approved proceeding).
- **Git:** branch `feature/space-joining`, with **only** `supabase/migrations/0002_join_space_status.sql` staged. The staged blob sha256 `c1c699e1…` is identical to the reviewed file, and all tests were re-run on it (37/37, 7/7, 3/3, postflight 18/0). **Committed** as `dfaae07` and pushed with the rest of the work on `feature/space-joining` (2026-11-22). **Waiting for the PO's separate explicit approval to apply 0002 to production.**

**Acceptance criteria** (from README and A1–A4):
- R1 A signed-in user can submit an invite code on `/spaces`.
- R2 A non-member with a live code becomes `member`, `uses` +1, and the Space is highlighted.
- R3 An existing member (even with an expired, revoked or exhausted code) gets "already a member", keeps their role, and no use is consumed (A1, A2).
- R4 A non-member with a missing or dead code gets one generic error, with no writes.
- R5 Input is case- and whitespace-tolerant.
- R6 `uses` never exceeds `max_uses`.
- R7 Signed-out users are sent to `/login`.
- R8 0001 is untouched.

Contract, test checklist and spec: `archive/2026-11-21-space-joining/architect-position.md` §3.3, §4, §7.

**Migration approval boundary (B5, B7, C2):**
- The coordinator and specialists never apply SQL to production.
- `supabase db push` and `supabase migration repair` are prohibited.
- The PO applies 0002 by hand in the SQL Editor after approving it.
- Deployment order: **apply 0002 before deploying the UI.**

**Next actions:**
1. **PO:** approve or reject applying 0002.
2. **PO, if approved:**
   - paste the whole file into the SQL Editor;
   - run the privilege check (expect `false | true`);
   - run verification blocks (b1) and (b2) one at a time (expect `RESULT: status=already_member role=owner …` and `RESULT: status=joined role=member …`);
   - report the outputs. The steps are in the 0002 file header and its commented verification section.
3. **PO:** deploy the UI, then run the manual browser checks (join from a second account, re-enter the code, a made-up code, signed out in another tab).
4. **Coordinator:** on success, mark the feature complete in `PROGRESS.md` and tick the backlog items.

**Production preflight status:**
- **Done:** the live-schema gate (B3) was satisfied by the 2026-11-21 dump comparison. The production `join_space_with_code` is identical to `0001:113-130`.
- **Not yet run** (recommended by the alignment audit; not run, not blocking under the PO's approval):
  - confirm the dump is still current;
  - existing grocery data counts (Q10);
  - the number of Spaces with more than one member;
  - CLI migration history (`to_regclass('supabase_migrations.schema_migrations')`);
  - the `auth.users` signup trigger.
- Queries: `archive/2026-11-21-alignment-audit/audit-backend.md` §7 (Q1–Q12).

## 2. Blockers
1. **The Supabase MCP isn't authenticated**, so agents can't inspect the live DB. Workaround: the PO runs `supabase db dump` or read-only SQL and shares the output.
2. **Permissions are enforced only by prompts.** `settings.local.json` has no deny rules, and frontend-engineer has unrestricted Bash. Mitigation: D1 (git check after every run). Fix: P9.
3. Agent tool lists are broader than their instructions. Accepted for the MVP (C6: P9 stopped); the mitigation is D1, a git check after every run.

## 3. Open decisions (PO)
| # | Decision | Blocks |
|---|---|---|
| — | **Apply 0002 to production** (final SQL, review and tests presented on 2026-11-21) | Completing the join feature |
| P2 | Authenticate the Supabase MCP (read-only; note the OAuth scope includes `secrets:read`), or keep sharing dumps and query output by hand | Agent visibility of the live DB |
| P4 | Privilege hardening (`spaces` column grants, revoking anon/PUBLIC defaults): when | Permission remediation |
| P5 | `created_by` semantics: nullable with `set null`, or ownership transfer. **Also covers the grocery FKs** (`grocery_categories.created_by`, `grocery_lists.created_by`, `grocery_items.added_by`/`purchased_by`) | Account deletion |
| P6 | Member-management role rules (who can remove or promote whom, ownership transfer) | Member management |
| P7 | Type generation method (recommended: `npx supabase gen types typescript --linked --schema public` into one committed file) | Typed clients |
| P11 | Origin and future of the production grocery schema (kept provisionally per A6; origin under investigation) | Grocery work, baseline file |
| P12 | Capture a grocery baseline migration in the repo (must be a no-op if applied) | Repo can rebuild production |

## 4. Deferred: grocery
- **Production:** 4 tables, 5 functions, 7 triggers and 13 policies, in no migration. `create_default_grocery_categories` seeds 10 categories on every Space insert. It's kept provisionally (A6): no feature development and no changes to its production objects (A5, A6).
- **Pending:** an origin investigation (P11) and a decision on a repo baseline (P12).
- **Latent risks to resolve before any grocery UI:** forgeable `added_by`/`purchased_by`; moving a list across Spaces gets around the admin-only delete; incomplete purchase history; cross-Space category references; FKs that block user deletion (P5). Detail: `archive/2026-11-21-alignment-audit/alignment-audit.md` §2, §4.

## 5. Backlog by module
`[x]` = implemented and verified by code inspection or local tests. **(suggestion)** = proposed by an agent or the coordinator, not approved by the PO.

**0. Engineering foundation**
- [x] `npx tsc --noEmit` passes
- [x] `npm run lint` runs and passes
- [x] Middleware applies the @supabase/ssr no-cache headers
- [x] Live schema compared with `0001_foundation.sql` (via `supabase db dump`; 0001 objects match)
- [ ] (suggestion) Middleware keeps cookies from earlier setAll calls across rebuilds (LOW, pre-existing, unreachable today)
- [ ] Generated `database.types.ts` + typed clients (P7; recommended after join)
- [ ] (suggestion) `.gitattributes` to stop CRLF churn
- [ ] Repo represents the production grocery schema (P12)
- [ ] Investigate the origin of the grocery schema (P11)
- [ ] Update CLAUDE.md (grants are no-ops, the CLI is linked, the grocery layer); gitignore `supabase/.temp/`; move the dump file into a known location
- [ ] RLS / role-boundary tests (README "before production")

**1. Auth & session**
- [x] Email/password signup and login · [x] Session refresh in middleware · [x] Degraded mode without env vars
- [ ] (suggestion) `/auth/callback` route for auto sign-in after email confirmation

**2. Profiles**
- [x] Profile row created on signup (trigger)
- [ ] (suggestion) Co-members can see each other's display names (needed for a member list)

**3. Spaces**
- [x] Authenticated Spaces page · [x] Create a Space · [x] Creator becomes owner · [x] RLS restricts Space data to members
- [ ] Space deletion UI (owner only)
- [ ] Fix the home page Spaces query (`src/app/page.tsx:21-24`: wrong order column, no user filter, result unused)

**4. Invitations & joining** ← active
- [x] Owners/admins create and copy an invite code
- [ ] Join a Space with an invite code: implemented locally, awaiting the 0002 apply and UI deploy
- [ ] Re-join by an existing member (even with an expired code): no use consumed, role kept, recognized, `/spaces` with the Space highlighted (A1–A3): implemented locally, awaiting the apply
- [ ] (suggestion) Hide "Invite people" for plain members; busy state on invite (UX only)
- [ ] (suggestion, cosmetic) `tabIndex={-1}` on every Space card shows an outline on click (`spaces-client.tsx:155`)

**5. Member management**
- [ ] Member removal · [ ] Role management
- [ ] (suggestion) Leave Space, transfer ownership, last-owner guard, revoke invite

**6. Shopping lists** (production schema exists, kept provisionally; no development until the PO approves)
- [ ] (suggestion) Fix the latent grocery policy gaps before any grocery UI
- [ ] Shared shopping lists · [ ] Realtime sync between members

**7. Expenses**
- [ ] Expense splitting · [ ] Settlement

**8. AI recipes**
- [ ] AI photo/recipe workflow

**Later** (README "not implemented yet")
- [ ] Push notifications · [ ] Recurring bills · [ ] Native mobile builds

## 6. Unknowns
- Whether the production dump is still current, and who created the grocery schema.
- CLI migration history (whether `supabase_migrations.schema_migrations` exists).
- The `auth.users` signup trigger and the `pgcrypto` schema (outside the public dump).
- Supabase Auth settings: email confirmation, Site URL, redirect URLs, minimum password length.
- 8 `npm audit` advisories (7 moderate, 1 high) in existing packages, not yet assessed.
