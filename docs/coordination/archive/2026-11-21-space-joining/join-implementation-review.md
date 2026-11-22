# Reviewer: Join implementation review

**Date:** 2026-11-21
**Scope:** `supabase/migrations/0002_join_space_status.sql` (the whole file: header, rollback recipe and verification block) and `src/components/spaces-client.tsx` (read in full).
**Checked against:** architect-position.md §3.3/§4, reviewer-position.md amendments 1-4, decisions.md (2026-11-21), the production dump `supabaseremote_public_schema.sql` (function body :111-129, constraints :461-472, triggers :517-541, grants :790-792, default privileges :884-887), and `src/app/spaces/page.tsx`.
**Not executed by me:** I relied on the coordinator's tsc/lint/build results and the PGlite harness (37/37 passing).

**Verdict: Approve with fixes.** The SQL matches §3.3 line for line, and I found no correctness or security defect in it. Before the PO applies anything, fix the verification block (M1) and deal with deployment ordering (M2).

## Verified correct
- **SQL matches the spec.** It is a single transaction with an exact-signature drop and no cascade. Every column reference is alias-qualified. `on conflict do nothing` has no target, which is valid because the PK (dump :471-472) is the only unique constraint on `space_members`. FOUND is evaluated right after each `select into` / `insert`. Each `return query` is followed by `return;`. `search_path = ''` is set, and all names are fully qualified. Nothing depends on the function, and there are no triggers on `space_members` or `space_invitations`, so the drop is safe.
- **Concurrency.** `for update` re-reads the latest row version under READ COMMITTED. The membership and validity checks run as fresh statements after the lock is granted. Two different codes for the same user are handled by the FOUND=false re-select. No deadlock path exists, because each transaction locks only its own invite row.
- **Grants.** `revoke ... from public, anon` and `grant ... to authenticated`. `service_role` keeps EXECUTE through the default privileges (dump :887). This is harmless.
- **Rollback recipe.** It restores the production body exactly. The production body uses `on conflict (space_id, user_id)`, which is valid there because the old function has no OUT parameters. The grant to `authenticated` is restored, and default privileges (:885-887) give `anon` and `service_role` back, which matches production grants :790-792. Ownership becomes `postgres` when the recipe is run from the SQL Editor. The warning about reverting the UI is present.
- **Frontend contract.** The shape guard checks `space_id` and `status`. 401, 42501 and the signed-out message redirect to `/login`. Only P0001 messages are shown to the user; everything else gets the generic text. Each flow has its own busy flag (`joining`), reset in `finally`. The submit button is disabled while a join is running and when the input is empty. The notice and highlight are derived from props. The scroll-once ref is reset on every submit, so a second join of the same Space scrolls again. Dismissing the notice clears both the notice and the highlight.
- **F1.** Removing the optimistic create insert is not a regression. Create already calls `router.refresh()`. The only cost is a refresh round trip before the new card appears.
- **Empty-state "I have an invite code" button.** Not scope creep. A brand-new invitee always lands on the empty state, so this is the main R1 entry point under Q2a.

## Findings

[MEDIUM] supabase/migrations/0002_join_space_status.sql:155-205: the smoke-test output may be invisible, and running it line by line could commit for real (suspected)
  Problem: The Supabase SQL Editor shows only the result of the last statement in a run, and each b-block ends with `rollback;`. If the PO instead runs highlighted lines one at a time, each run may use a separate pooled connection. In that case `begin` and `set local` would not carry over to the next run.
  Failure scenario: The PO runs (b1) or (b2) in full, sees "Success. No rows returned", and cannot check the expected row or the uses_before/after values. A plpgsql runtime error would still show up, so the block does catch errors. Alternatively, the PO runs (b2) line by line, and the join and the uses increment commit permanently.
  Suggested fix: Rewrite each smoke test as a single `do $$ ... $$` block. It should read uses_before, call the RPC, read uses_after, and finish with `raise exception 'RESULT: % % % before=% after=%', ...`. That shows the values and forces a rollback in one execution. Add a header note: "run each block as one execution, never line by line". The (a) privilege check is fine as written.

[MEDIUM] src/components/spaces-client.tsx:81: if the UI ships before 0002, joins succeed silently and burn uses
  Problem: The old production function returns a bare uuid, and it has already inserted the membership and incremented `uses`. The guard rejects the uuid and shows the generic error, and the component never calls `router.refresh()`.
  Failure scenario: The new UI is deployed and 0002 is not yet applied. The user is told "Couldn't join" even though they did join. They retry, the P3 bug consumes another use, and they get the error again.
  Suggested fix: Make the deployment order explicit in the PO's apply instructions: apply 0002 first, then deploy the UI. Optionally, also call `router.refresh()` in the guard-failure branch. The reverse order (0002 applied, old UI still deployed) is safe, because the old UI never calls the RPC.

[LOW] src/components/spaces-client.tsx:83: focus is lost after a successful join
  Problem: `setShowJoin(false)` unmounts the form while the submit button has focus, so focus falls to `<body>`. The notice is announced through `aria-live`, but keyboard users lose their place.
  Suggested fix: Move focus to the highlighted card (give it `tabIndex={-1}`) in the scroll effect, or move it to the "Join a Space" toggle.

## Not reviewed / could not verify
- Real concurrency (PGlite uses a single connection), PostgREST's actual status for anon (expected 401/42501, and both are handled), and the browser UI. Manual tests §7 #2-#11 are still needed after the apply, plus the new R7 test: sign out in another tab, then submit a code.
- SQL Editor behaviour for explicit `begin` and multi-statement output (M1 is marked suspected).
- Pre-existing issues, out of scope: raw `e.message` in the create and invite errors, and "Invite people" being shown to members.

## Action required (architect / coordinator)
- M1: backend-engineer revises the verification block. This changes comments only, so the function itself needs no re-review.
- M2: add "apply 0002 before deploying the UI" to the PO instructions. The optional refresh is for the frontend-engineer.
- L1: frontend-engineer's discretion.

## Follow-up review (2026-11-21)

**Scope:** only the changes since the review above: the 0002 verification section (:144-314), the M2 branch in `spaces-client.tsx` (:84-92) and the L1 focus handling (:43, :50-58, :91, :133, :155). The executable SQL (:69-142) was re-read in full.

**Verdict: Approve.** M1, M2 and L1 are resolved, and the fixes introduce no new defects.

- **Executable SQL (:69-142).** It matches every point recorded under "Verified correct": alias-qualified columns, a target-less `on conflict`, FOUND checked right after each statement, `return;` after each `return query`, `search_path = ''`, and revoke from public/anon with grant to authenticated. I could not byte-diff it against the earlier revision because the file is untracked, so this confirmation is by logic, not by diff.
- **M1, resolved.** Each (b) block is a single DO statement, so it is atomic no matter how the editor batches or pools connections. Every path ends in an exception: `RESULT:`/`SETUP:`, a placeholder left unreplaced (uuid cast error), or an RPC error. The whole statement is therefore rolled back, and that includes the non-local `reset role`, so nothing leaks into the pooled session. Running `set local role` inside a DO block is valid because the block is not security definer. In Supabase, `postgres` is a member of `authenticated` and has BYPASSRLS, so the before and after reads behave the same. In b3, the inner handler starts after `set local role`, so catching the error keeps the role until `reset role`. The instructions are clear: one block per execution, never line by line, and how to read RESULT versus other errors.
- **M2, resolved.** On an unexpected shape the code refreshes, keeps the form and code, and shows a message that discourages a blind retry.
- **L1, resolved.** Focus is parked on the toggle while the form is still mounted. The effect runs on every refresh, but the `scrolledFor` guard plus the null check after dismiss prevent focus stealing on unrelated refreshes, such as after creating a Space. Focus moves only once, when the joined card arrives.
- **[LOW, optional] spaces-client.tsx:155.** Every card has `tabIndex={-1}` together with a `focus:` outline. Clicking empty space on any card therefore draws the green outline on it. To avoid that, set `tabIndex={highlightId===space.id ? -1 : undefined}`. This is cosmetic and does not block.

**Still unverified:** that the real SQL Editor displays the RESULT error text (PO to confirm when applying), browser focus behaviour, and manual tests §7. M2's deployment-order note (apply 0002 before the UI) still applies.
