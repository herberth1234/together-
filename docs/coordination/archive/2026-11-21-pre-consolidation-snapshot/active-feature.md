# Active Feature

## Space invitation / joining
- **Status:** implemented and reviewed locally. **Awaiting PO approval to apply 0002 manually.** Not applied.
- **Approved product decisions:** see decisions.md (2026-11-21 P3, Priority)

### Requirements / acceptance criteria (draft, from README + PO decisions)
- R1. A signed-in user can enter an invite code in the UI and submit it.
- R2. Valid code, user not yet a member: user becomes a `member`, the invite's `uses` goes up by 1, and the user is directed to the Space.
- R3. Valid code, user already a member: **no** use consumed, existing role kept, the user is told they are already a member and directed to the Space. (APPROVED)
- R4. Invalid, expired, revoked or exhausted code: a clear error, no membership change, no use consumed.
- R5. Code input is case- and whitespace-tolerant (the RPC already does `upper(trim(code))`).
- R6. Concurrent joins cannot push `uses` past `max_uses` (already handled by `for update`; must be preserved).
- R7. Unauthenticated users can't join and are sent to log in.
- R8. Migration 0001 is preserved. Changes go in a new numbered migration.

### Open questions (for the plan / PO)
- Q1. "Directed to the Space": no per-Space route exists (`src/app` has only `/`, `/login`, `/signup`, `/spaces`). Redirect to `/spaces` (highlighting the Space), or build a minimal `/spaces/[id]`?
- Q2. Entry point: a code field on `/spaces` only, or also a shareable link (`/join?code=...` or `/join/[code]`)? Should login return the user to the join flow afterwards?
- Q3. An existing member entering an expired or exhausted code for their own Space: show the error (the code is not valid), or recognize them anyway?
- Q4. RPC return shape change: drop and recreate `join_space_with_code` (needs a destructive `drop function`) or add a new RPC?

### In scope / out of scope
- In: join RPC fix, join UI, redirect, error states.
- Out: member management, invite revocation UI, grocery management, privilege hardening (P4), `created_by` changes (P5).

### Plan (architect + reviewer amendments)
- **Migration** `supabase/migrations/0002_join_space_status.sql`, one transaction: `drop function if exists public.join_space_with_code(text)` (no cascade), recreate it as security definer with `search_path = ''`, then `revoke all from public, anon` and `grant execute to authenticated`. Safe to re-run. 0001 untouched.
- **Contract:** `supabase.rpc("join_space_with_code", { code })` returns `[{ space_id: uuid, status: "joined" | "already_member", role: "owner" | "admin" | "member" }]`. Errors (P0001): "You must be signed in." / "That invite code is invalid, expired, or has reached its limit." **Amendment 1:** the client treats `42501`/HTTP 401 as signed out and redirects to `/login`.
- **Logic:** `for update` lock kept; `already_member` writes nothing; `joined` inserts one member row and does `uses + 1`. Q3 ordering per the PO's decision.
- **Frontend** (`src/components/spaces-client.tsx` only): a join form with its own busy flag; on success, `router.refresh()`, re-sync the list from props, highlight and scroll to the Space card in a `useEffect` once it exists, and show a joined / already-a-member notice (**Amendment 4**).
- **Verification additions:** `has_function_privilege` checks for anon (false) and authenticated (true) (**Amendment 2**), and a `begin … rollback` SQL smoke test as owner and as a non-member (**Amendment 3**).
- **Order:** PO runs the check queries → backend writes 0002 → reviewer → PO applies → frontend → reviewer → coordinator runs tsc, lint and build → PO runs the manual test checklist (architect-position.md §7).

### Implementation (2026-11-21)
- backend-engineer: `supabase/migrations/0002_join_space_status.sql` (Option M; verification SQL in a commented block at the end of the file).
- frontend-engineer: `src/components/spaces-client.tsx` (join form, F1 renders props directly, notice/highlight, 42501/401 → /login).
- Coordinator checks: tsc 0, lint 0 (known page.tsx warning), build 0.
- Local SQL tests (coordinator): a PGlite (Postgres 17) harness loads the production dump, applies 0002 and runs 37 checks: **37 passed, 0 failed**. A control run without 0002 fails the bug checks, so the harness detects the defect. Harness: scratchpad `sqltest/test.mjs`, not in the repo.
- Not tested: real concurrency, PostgREST's HTTP status for anon, the browser UI.
- Code review: Approve with fixes (2 MEDIUM, 1 LOW). All three fixed; follow-up review: **Approve** (join-implementation-review.md).
- Verification blocks (DO + RESULT exception) run verbatim locally: 7/7 pass, nothing persisted. Rollback recipe tested: restores the exact production body and privileges; 0002 re-applies cleanly.
- Final coordinator checks: tsc 0, lint 0 (known warning), build 0.
- Deployment order: **apply 0002 before deploying the UI.**
- Backlog (cosmetic): `tabIndex={-1}` on every card shows an outline on click (spaces-client.tsx:155).
