# Reviewer challenge: alignment audit (repository vs production)

**Author:** code-reviewer. **Date:** 2026-11-21. **Status:** read-only challenge. Nothing approved; only the PO approves.
**Target:** `.claude/coordination/alignment-audit.md` (the consolidated report, "AA" below). Sources: `audit-backend.md`, `audit-frontend.md`.
**Read in full:** the dump `supabaseremote_public_schema.sql` (`D:`), `supabase/migrations/0001_foundation.sql` (`M:`), `src/app/page.tsx`, `src/components/spaces-client.tsx`, `decisions.md`, `architect-position.md`, `active-feature.md`, `backend-position.md` (grep), `.gitignore`, `.mcp.json`, `supabase/.temp/*` (listing, plus `linked-project.json` and `pooler-url`). I grepped `src/` for `rpc(`, `.from(` and `grocery`.
**Not done:** no SQL was run and no live DB was queried. Everything here comes from static reading.

## Verdict: **Approve with fixes**

The inventory and the dump citations are accurate. The fixes needed are in classification, ranking and severity, plus two omissions that matter for join:
- The join RPC can already be called through the API today.
- The stale backend roadmap collides with a production function.

---

## 1. Accuracy spot-checks (16)

| # | AA claim | Evidence checked | Result |
|---|---|---|---|
| 1 | 20 policies, of which 13 are grocery (categories 635/639/651/695, lists 643/665/691/705, items 659/669/683/699, history 709) | D:635-723 enumerated | CONFIRMED |
| 2 | 4 tables, 5 functions, 7 triggers | D:294/311/335/351; D:135/187/215/236/250; D:517-541 | CONFIRMED |
| 3 | 7 indexes, 2 uniques, 4 checks unrepresented | D:481-505; D:432, 437; D:304, 327, 328, 344 | CONFIRMED |
| 4 | The `revoke ... from public` at M:159-160 took effect | D:776, D:783 | CONFIRMED |
| 5 | No other function revokes PUBLIC, including join | D:790-792 (grants only) | CONFIRMED |
| 6 | The M:161-170 grants are redundant | D:758-870 already grant ALL to anon and authenticated | CONFIRMED (redundant in effect; they do not narrow anything) |
| 7 | 12 grocery FKs; 4 NO ACTION to auth.users; `spaces.created_by` RESTRICT | D:546/556/571/576 have no ON DELETE clause; D:596 is SET NULL; D:631 is RESTRICT | CONFIRMED |
| 8 | The seed trigger fires AFTER INSERT on spaces, before the owner's membership row exists | D:517 is a row trigger and fires at the end of the D:34-36 statement, before D:37 runs | CONFIRMED |
| 9 | `create_space` "would fail if FORCE RLS were enabled" | D:308 (owner postgres). Whether `postgres` has `rolbypassrls` is not in the dump; BYPASSRLS overrides FORCE RLS | **OVERSTATED.** The failure is conditional on Q5. Reword to "would fail if FORCE RLS were enabled **and** the function owner lacks BYPASSRLS, or ownership moved to a non-bypass role". |
| 10 | Members can forge `added_by`/`purchased_by` | INSERT D:659 **enforces** `added_by = auth.uid()`. UPDATE D:683 has no column restriction. D:537 only fires on `UPDATE OF is_purchased` and only on transitions | CONFIRMED with a nuance. `added_by` can only be forged through UPDATE. `purchased_by`/`purchased_at` can be forged on INSERT and on any UPDATE that leaves `is_purchased` out of the SET list. |
| 11 | Inserting an item with `is_purchased=true` skips history | D:533/537 are `UPDATE OF is_purchased` only. D:541 fires on INSERT but only validates the category | CONFIRMED |
| 12 | History inflation, with no correction path | D:142 inserts on every false->true change; D:709 is SELECT-only; there is no UPDATE/DELETE policy | CONFIRMED mechanism. Whether it is a defect depends on intent (correctly marked SUSPECTED). |
| 13 | Cross-Space category references (P-10, P-11), rated "Low" | D:691 and D:651 allow changing `space_id` to any Space the caller passes `is_space_member`/`is_space_admin` for. D:561 references `id` only, although the composite unique at D:432 exists. D:541 does not fire on a list's `space_id` change | CONFIRMED mechanism; **severity UNDERSTATED** (see C-3) |
| 14 | Home query orders by a column that doesn't exist, has no user filter, and its result is unused | `page.tsx:21-24`; D:399-405 has `joined_at` and no `created_at`; `spaces` is never rendered (L33-85) | CONFIRMED (by schema; not executed) |
| 15 | The dump answers Q-B "only partially; PUBLIC is implicit" | pg_dump emits ACLs as differences from the built-in default. A function with no `REVOKE ... FROM PUBLIC` (D:790) still has PUBLIC EXECUTE | **OVERSTATED.** If the dump is complete and current, it answers Q-B fully. Q6 is a currency check, not a missing fact. |
| 16 | "C4 is reachable through the API by any member today" | Only `create_space` (D:37) and `join_space_with_code` (D:123) insert members | **OVERSTATED as phrased.** See C-1: without someone joining through a direct RPC call, every Space has one member, so there is no second party to forge against. |

---

## 2. Challenges

### [HIGH] C-1. The join RPC is already live, so "once join ships" is the wrong trigger point (AA §2 #4, §4 C4)
- **Problem:** `join_space_with_code` is executable by `authenticated` and `anon` today (D:790-791). Any user holding a code from "Invite people" (`spaces-client.tsx:43-47`) can call it directly through the API (devtools or curl) and become a member.
- **Consequences:**
  - The grocery-write population is gated by having an invite code, not by the join UI. Join does not create the capability. It turns it from obscure into mainstream.
  - Multi-member Spaces may already exist.
  - Grocery data may exist if something other than this repo uses the project. AA itself lists "who created the grocery schema" as unknown.
- **Correction:**
  - Reword AA §2 #4 and C4: the reach exists today via direct RPC, and the join UI widens it.
  - Add two cheap SELECTs to pre-join step 1:
    - Q10 (grocery data volume).
    - `select space_id, count(*) from public.space_members group by 1 having count(*) > 1;`
  - If both come back empty or near zero, the grocery gaps have no victims and join should not be blocked.
  - If real grocery data or multi-member Spaces exist, the PO must decide on policy fixes before join.

### [HIGH] C-2. The ranking contradicts its own criterion (AA §2)
- **Problem:** the table says it is ranked by risk to join, but #11 (stale list, "Join: high") sits below #5, #7, #9, #10, #12 and #14, which are rated "Join: none".
- **Failure scenario:** without F1, a successful join shows no change. This is the single most likely user-visible join failure.
- **Correction:**
  - Re-rank by join impact:
    1. #11 F1
    2. #2 competing 0002
    3. #1 revoke contract (Amendment 1)
    4. #6 CLI push risk
    5. #4 grocery reach
  - Then the grocery and spaces items.
  - Also downgrade #1 from "high" to **medium**. The anon EXECUTE is fail-closed (D:117), so this is a contract/UX item, not a reliability risk, provided Amendment 1 is adopted.

### [MEDIUM] C-3. P-10 is a privilege bypass, not a "Low" integrity quirk (AA §4 C5)
- **Problem:** AA treats cross-Space moves as needing membership in two Spaces. Any user can create their own Space (`create_space`), so the precondition is always met.
- **Failure scenario:**
  1. A plain member of shared Space A runs `update grocery_lists set space_id = '<own Space B>' where id = '<A's list>'`.
  2. USING `is_space_member(A)` passes, and WITH CHECK `is_space_member(B)` passes (D:691).
  3. The list and its items vanish from A. This defeats the admin-only DELETE (D:643).
  4. A's history rows keep pointing at a list A's members can no longer read.
- **Correction:**
  - Split C5. P-10 becomes MEDIUM (it circumvents D:643). P-11 stays LOW, because admins can already delete categories (D:639).
  - Both become reachable post-join or via C-1, and only matter once grocery data exists.

### [MEDIUM] C-4. The grocery gaps are latent risks, not current production defects (AA §4 C4/C5, §2 #7)
- **Problem:** there is no grocery UI, no approved grocery requirement (`decisions.md:14`) and probably no second party (C-1).
- **Correction:** keep P-7 and P-10 flagged as **defects by the schema's own stated intent**, but latent:
  - P-7 contradicts the intent shown by D:659 (INSERT binds `added_by`) and D:220-222 (the trigger binds `purchased_by`).
  - P-10 contradicts D:643.
- Move P-8's history-skip half and P-9/P-13 to "intent-dependent". Treating P-8 as CONFIRMED-defect while P-9 is SUSPECTED is inconsistent; both depend on intended semantics. The `purchased_by`-forgeable-on-INSERT half of P-8 belongs with P-7.
- Gate all of them before any grocery feature (AA step 11 already does this). Gate them before join only if the C-1 queries show live data.

### [MEDIUM] C-5. "User deletion blocked" is a pending design decision (P5), not a defect (AA §4 C3)
- **Problem:** `decisions.md:31` lists P5 as pending. There is no account-deletion feature or requirement, and RESTRICT at M:18 was a deliberate 0001 choice.
- **Correction:**
  - Move C3 to "design debt pending P5".
  - Keep one actionable fact AA's consolidation dropped (it is in `audit-backend.md:194`): the seed trigger makes **every Space creator** the `created_by` of 10 rows (D:301 default + D:546 NO ACTION), regardless of grocery use. Fixing `spaces.created_by` under P5 alone will therefore not unblock deletion. P5's scope must include D:546, 556, 571 and 576 (and D:340 NOT NULL).

### [MEDIUM] C-6. The stale roadmap collides with a production object (omission in AA §2 #2)
- **Problem:** `backend-position.md:140` plans `0003_shared_infra.sql` with "`set_updated_at()` and triggers". Production already has `public.set_updated_at()` (D:236), used by 3 grocery triggers (D:521-529).
- **Failure scenario:** a `create or replace` with a different body silently changes grocery behaviour. A plain `create` fails at apply time.
- **Correction:** when marking the roadmap superseded (AA step 3), state this collision explicitly. Any future migration must check the dump for name collisions, not only 0001.

### [LOW] C-7. C1 (join burns a use for an existing member) belongs in (B), not (C)
- It is the approved P3 change and is fixed by the join migration itself. `audit-backend.md:259` classified it B2. AA's move to C1 double-counts it.
- Keep it in one bucket (B1).

### [LOW] C-8. Q6 is not required before join (AA §6 step 1, §7)
- The dump answers Q-B (finding 15).
- The migration revokes and grants explicitly.
- B3 plus Amendment 2 verify with `has_function_privilege` after apply.
- **Correction:** make Q6 optional pre-join. The real pre-join check is dump currency (already step 1) plus the C-1 queries.

---

## 3. Migration numbering (AA §5.1)

- **Order does not affect final state.**
  - The new join body references only `space_invitations` and `space_members` (0001 objects).
  - No grocery object references join.
  - No trigger exists on either table (D:517-541).
  - A fresh replay in either order converges.
- **Keep `0002_join_space_status.sql`.**
  - The name is already cited in `active-feature.md:28`, architect-position §3.3/§5/§7 test 12, and `reviewer-position.md`.
  - Renaming creates the same doc-drift hazard that AA #2 warns about.
- **The safety lever is idempotence, not the number.**
  - With no confirmed history table (Q3) and a linked CLI (`supabase/.temp/linked-project.json`), `supabase db push` would try to apply **every** file. A "do not apply" header does not stop the CLI.
  - If a baseline is ever captured, require it to be a safe no-op on production:
    - `if not exists` everywhere.
    - Policies wrapped in `do $$ ... if not exists (select 1 from pg_policies ...) $$`.
    - **No** `create or replace function` whose body differs from the dump.
  - Keep the "hand-apply only, no `db push` / `migration repair`" rule (AA step 3).

## 4. Before-join sequence (AA §6)

- **Keep:**
  - Step 1 (dump currency).
  - Step 2 (PO decisions).
  - Step 3 (supersede the roadmap, no-push rule), adding the C-6 note.
  - Step 4 (0002 with Amendment 2).
  - Step 5 (F1/F2).
- **Add to step 1:**
  - Q10.
  - The multi-member count (C-1).
  - Confirmation of whether any other client or app uses this Supabase project. `.mcp.json` points at the same project ref; ask whether any other frontend does too.
- **Downgrade:** Q6 becomes optional (C-8).
- **Correctly excluded:**
  - Q1 (auth.users trigger). Join does not touch `profiles`.
  - Type generation and docs.
- **Option worth noting:** P2 (authenticating the read-only Supabase MCP already configured in `.mcp.json`, `read_only=true`) would let agents run every SELECT query instead of the PO. The configured `features=database,docs` does **not** include `development`, so MCP type generation (P7) is unavailable as configured.

## 5. Other omissions (LOW)

- `tsconfig.tsbuildinfo` is untracked and not in `.gitignore`. Add it with the `supabase/.temp/` fix (AA A5).
- `supabase/.temp/pooler-url` contains a host and user but **no password**, and `.mcp.json` contains only the project ref. Neither is a secret, so gitignoring `.temp/` is hygiene, not urgent. AA does not overstate this; recorded for completeness.
- An expired JWT returns PostgREST 401 (PGRST301) **before** any grant check, both before and after 0002. Amendment 1's "treat 401 as signed out" therefore covers this case too, which supports it.

## Findings requiring architect action
- C-1 and C-2: revise AA §2 and §6 step 1.
- C-3, C-4 and C-5: reclassify in AA §4.
- C-6: add to the roadmap-superseded note.
- C-7 and C-8: minor edits.
- Numbering: no change (keep 0002), but add the baseline idempotence requirement.

## Not reviewed / could not verify
- Live DB state: dump currency, Q3 history table, Q5 `rolbypassrls` (decides finding 9), Q10 and the multi-member count. These need the PO or an authenticated MCP.
- Runtime behaviour of the home query (42703) and of the PostgREST 401/403 mapping. Both are inferred, not executed.
- Objects outside `public` (auth, storage, realtime, cron, event triggers).
- `npx tsc --noEmit`, `npm run lint` and `npm run build` were not run. Nothing in scope changed code.
