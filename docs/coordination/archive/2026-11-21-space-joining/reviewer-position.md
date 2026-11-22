# Reviewer Position: Plan challenge for Space invitation / joining

> P10 review (middleware cache headers): its outcome is recorded in `progress.md`.

**Date:** 2026-11-21
**Scope:** This reviews a plan, not code. No code exists yet.
**Read in full:** `.claude/coordination/architect-position.md`, `active-feature.md`, `decisions.md`, `supabase/migrations/0001_foundation.sql`, `src/components/spaces-client.tsx`, `src/app/spaces/page.tsx`, `CLAUDE.md`, and `package.json` (for versions).
**Limits:** I had no database access and could not execute anything. My statements about Postgres and PostgREST behaviour come from documented semantics and have not been tested against the live project.

**Verdict: Approve with fixes.** The SQL design is sound: drop and recreate, the lock, the race handling, and the grants. Before implementation starts, the contract and the verification steps need the four changes marked MEDIUM below.

## Parts I approve (verified against 0001 and Postgres semantics)
- **Q4 Option A.** `create or replace` cannot change a return type, so a drop is unavoidable. Wrapping it in `begin/commit` leaves no window where the function is missing, because DDL is transactional. Using the exact signature with no `cascade` is correct. 0002 can be re-run safely, because `drop if exists` + `create` + revoke/grant is idempotent.
- **Grants.** On Supabase, `postgres` has default privileges that grant EXECUTE on new functions in `public` to `anon`, `authenticated` and `service_role`, and Postgres also grants EXECUTE to PUBLIC by default. `revoke all ... from public, anon` removes both paths. `service_role` keeps EXECUTE, which is harmless because the app never uses it. Doing the revoke and grant inside the same transaction leaves no gap.
- **Race handling (R6, P3).**
  - Same code, same user: `for update` serialises the calls. Under READ COMMITTED, the membership select and the validity check run as new statements after the lock is granted, so they see the first transaction's committed insert and its `uses`. The result is `joined` once and `already_member` once, with one use consumed.
  - Different codes, same user: the second insert waits on the PK index entry. After the first transaction commits, the second hits `on conflict do nothing`, so FOUND is false. Its re-select runs with a new snapshot and sees the row. It reports `already_member` and does not increment. Neither ordering can deadlock, because each transaction only updates its own locked invite.
  - Option V: the validity filter in the WHERE gets re-checked against the latest row version, so it also stays correct.
- **`on conflict` with no target.** The ambiguity concern is real: OUT columns `space_id` and `role` shadow the table columns inside the ON CONFLICT target list. The PK is the only unique constraint, so leaving out the target is equivalent. The INSERT column list and the UPDATE SET target are not subject to variable substitution. Every other reference is alias-qualified. (Optional: `on conflict on constraint space_members_pkey do nothing` is more explicit, and Q-D confirms the constraint name.)
- **Option M leak analysis.** The extra information is limited to "this dead code belongs to a Space I'm already in". Plain members cannot read `space_invitations` (it is admin-only, `0001:156`), so this is new to them, but they would have to guess a 40-bit code to learn it. That is negligible. Non-members get the same message for a missing code and a dead code, so there is no enumeration oracle. Returning `role` and `space_id` is safe, because the caller can already read both through RLS (`0001:153`).
- **Locking the invite row for already-member callers.** The lock lasts only for the RPC's own transaction, and callers can't hold it open. This is acceptable.
- **Q1a/Q2a scope.** It is minimal and nothing from outside R1-R8 is added. Revoking `anon` is a justified side effect of the recreate, not P4 scope creep. Whether Q1a counts as "directed to the Space" is a PO interpretation, and the plan correctly leaves it open as Q1.

## Findings (required plan changes)

[MEDIUM] Contract §4: the "signed out" path in the UI is unreachable after 0002
  Problem: Once `anon` loses EXECUTE, a browser with no session or an expired session sends the anon key. PostgREST rejects the call with SQLSTATE `42501` ("permission denied for function join_space_with_code", HTTP 401) before the function body runs. The message `You must be signed in.` (P0001) can then only come from an `authenticated` JWT with no `sub`, which in practice never happens.
  Failure scenario: The session expires while the user is on `/spaces`, and they submit a code. The UI shows the generic "Couldn't join…" error and never redirects to `/login`. That violates R7's "sent to log in".
  Plan change: In §4, treat `error.code === "42501"` (or HTTP status 401) the same as the "signed in" message and send the user to `/login` with `router.push("/login")`. Alternatively, call `supabase.auth.getUser()` before the RPC, or when it fails with a non-P0001 error. Add a test: sign out in another tab, then submit a code, and expect the redirect.

[MEDIUM] §5 B3 / §7 test 12: the grant check can pass while `anon` still has EXECUTE
  Problem: The checklist says "Q-B shows no anon". `anon` also inherits any grant to PUBLIC, and `information_schema.routine_privileges` only lists rows where the current role is the grantor or grantee. A missing `anon` row is therefore not proof.
  Plan change: Add a definitive check after the apply:
  `select has_function_privilege('anon','public.join_space_with_code(text)','execute') as anon_exec, has_function_privilege('authenticated','public.join_space_with_code(text)','execute') as auth_exec;` The expected result is `false` / `true`. Also expect no `PUBLIC` row in Q-B.

[MEDIUM] §3.3 risk 3: the ambiguity and runtime errors are only caught by a UI test, after the PO's apply
  Problem: plpgsql bodies are not validated by `create function`. A missed alias only shows up on the first call, which in the plan is UI test 2, and that is blocked on F2.
  Plan change: After applying, the PO runs a side-effect-free smoke test in the SQL Editor:
  `begin; set local role authenticated; select set_config('request.jwt.claims', '{"sub":"<A-uuid>","role":"authenticated"}', true); select * from public.join_space_with_code('<K>'); rollback;`
  A is the owner, so the expected result is `already_member | owner`. Repeat with B's uuid to exercise the insert path, and expect `joined`. The `rollback` undoes the insert and the use. This exercises every branch with no lasting writes. Also note that if any statement in 0002 fails, the PO must run `rollback;` before retrying, because the editor session is left in an aborted transaction. (That last point is suspected, not verified. It depends on how the SQL Editor manages the session.)

[MEDIUM] §3.4 / F2: "You joined {name}" and the highlight can't be done the way they are described
  Problem: The RPC returns only `space_id`, and `router.refresh()` returns `void`, so there is nothing to await. The name only becomes available when the refreshed `initialSpaces` arrives, and `scrollIntoView` before that point targets a card that doesn't exist yet.
  Plan change: Store `joinedId` and `joinStatus` in state. At render time, derive the notice text from `spaces.find(s => s.id === joinedId)`, with a fallback such as "You joined the Space." until the card is present. Run the scroll and highlight in a `useEffect` keyed on `[spaces, joinedId]`, and only when the card exists. Use a separate `joining` busy flag, so that the create form's "Creating…" label doesn't flip during a join, and disable the submit button while joining to prevent double submits.

[LOW] F1: re-syncing the list
  `useEffect(() => setSpaces(initialSpaces), [initialSpaces])` works, because each refresh produces a new array. It costs an extra render, and it can briefly overwrite an optimistic create with the pre-refresh list. A simpler option is to drop the `spaces` state, render `initialSpaces` directly, and remove the optimistic insert at `:28` (create already calls `router.refresh()`). Either approach is acceptable. The frontend engineer should pick one and note it.

[LOW] Contract §4: the shape guard
  The "detect the pre-0002 bare uuid" framing is noise. Keep the guard anyway, because `data` from the untyped client is effectively `any`, and the guard is what narrows it under strict TS. Tighten it to check `status === "joined" || status === "already_member"` and that `typeof space_id === "string"`.

[LOW] Rollback recipe (§3.3 note 6)
  The recipe is correct and faithful: it restores the 0001 body and grant, the default privileges give `anon` back, and the P3 bug comes back too. Add one line saying that the F2 UI must be reverted or hidden at the same time. Otherwise every join shows the generic error.

[LOW, backlog, not blocking] Enumeration and rate limiting
  Codes are 40 bits, PostgREST has no RPC rate limit, and admins can mint unlimited 20-use codes (every "Invite people" click creates a new one, at `spaces-client.tsx:43`). Today the risk is small, but it grows with the number of active codes. Log this under P4 hardening: per-Space caps on active invites, or reusing an unexpired invite in `create_space_invite`.

## Check queries Q-A to Q-E
Q-A, Q-C, Q-D and Q-E detect what they claim. Q-A catches overloads and body drift, but the PO has to compare the bodies by hand. Q-B is not enough on its own: see the second MEDIUM finding. The gate in §0 is correct.

## Not reviewed / could not verify
- Live-DB parity: Q-A to Q-E have not been run.
- The real PostgREST error code and status for an anon caller after 0002. I expect `42501` and 401. Confirm both during the new R7 test.
- How the SQL Editor handles a failed explicit `begin`.
- After implementation, the coordinator runs `npx tsc --noEmit`, `npm run lint` and `npm run build`, then the reviewer reviews `0002_join_space_status.sql` and `spaces-client.tsx`.

## Action required (for architect)
Before PO approval, fold the four MEDIUM findings into the plan: the 42501 redirect in the contract, `has_function_privilege` in B3 and test 12, the SQL-Editor smoke test in B3, and the derived notice/highlight with a separate busy flag in F2. The LOW items are at the implementers' discretion. Q1, Q3 and Q4 remain PO decisions. I have no objection to Option M or to Option A.
