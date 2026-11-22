> **SUPERSEDED (2026-11-21, by PO decision).** Do not follow the 0002–0007 migration roadmap below. It conflicts with the approved `0002_join_space_status.sql`, and it would recreate `set_updated_at()`, which already exists in production. Current findings: `alignment-audit.md`. Kept for history only.

# Together: Backend Engineer Technical Position

**Date:** 2026-11-21
**Scope:** Supabase architecture (schema, RLS, RPCs, grants, migration strategy)
**Basis:** I read the repository directly. No SQL was run, and no application or database files were changed.

> **Status of other agents' input:** At the time of writing, `architect-position.md`, `frontend-position.md`, `reviewer-position.md` and `final-consensus.md` in `.claude/coordination/` all exist but are **empty**. I had nothing from the other agents to review. Nothing below claims or implies consensus. Section 4 lists challenges I would raise *if* these positions are put forward, and items that need re-review once the other reports exist.

---

## 1. Position

Organize the Supabase layer as **one frozen baseline plus forward-only migrations, each covering one concern**, and keep the security model in `CLAUDE.md` as it is: RLS on every table, reads through `is_space_member` / `is_space_admin`, privileged writes only through `security definer` RPCs.

Specifically:

1. **`0001_foundation.sql` is the frozen baseline.** Never edit it or "re-run" it. Its `create policy` statements aren't idempotent (`CLAUDE.md`), and the user applies migrations by hand.
2. **One concern per migration, applied in dependency order:**
   privilege hardening → shared infrastructure → RPC fixes → constraints → *(separately approved)* destructive cleanup → features.
3. **Destructive or protection-replacing changes are isolated** in their own clearly labeled file and need explicit user approval for each item.
4. **Consolidate role checks into helpers.** Add `is_space_owner(uuid)` and keep the existing helper signatures so current policies don't break. Keep `role` as `text` + `CHECK`; don't convert it to an enum (reasoning in §4).
5. **Don't rely on grants as documentation.** On Supabase, the explicit grants in 0001 probably restrict nothing (§2-E). Hardening has to `revoke` from `anon`/`authenticated` first, then grant specific columns.

Overall: the foundation is **structurally sound**, but there are concrete defects (§3) to fix **before** building the join flow and member management on top of it.

---

## 2. Evidence

All references are to `supabase/migrations/0001_foundation.sql` unless noted.

**A. The security model is mostly implemented correctly**
- RLS is enabled on all four tables (:133-136).
- All 6 functions are `security definer` with `set search_path = ''` and fully qualified names (:47, :62, :71, :84, :101, :114).
- `space_members` and `space_invitations` have select-only policies (:153-157). Writes happen only in `create_space` (:93), `join_space_with_code` (:124) and `create_space_invite` (:106).
- `join_space_with_code` locks the invite row with `for update` (:122), so concurrent joins can't push `uses` past `max_uses`.
- `create_space` creates the Space and the owner membership atomically (:90-94).

**B. Admins can change any column of a Space, including `created_by`**
- The `grant … update … on public.spaces` (:168) covers the whole table. The policy (:145-146) checks only that the caller is an admin.
- `spaces.created_by` is `on delete restrict` (:18). An admin can set `created_by` to any existing user ID and **block that user's account deletion**.

**C. Invite uses are counted even when no one joins** (:124-127)
- `on conflict do nothing` skips the insert for existing members, but `uses = uses + 1` runs anyway. A member who resubmits a code uses it up.

**D. Account-deletion blocker** (:18)
- `created_by … on delete restrict`, while every other FK to `auth.users` cascades (:7, :25, :36). Anyone who created a Space can't be deleted.

**E. The grants probably don't restrict anything**
- `revoke all … from public` (:159-160) doesn't remove `anon`'s own `EXECUTE` grant from Supabase's default privileges on `public`. The table grants (:167-170) add to the default `authenticated` privileges but don't narrow them.
- So RLS is the only effective control today. Not verified against the live database (§5).

**F. Duplicated logic**
- The membership lookup appears in `is_space_member` (:64), `is_space_admin` (:73) and an inline subquery in the owner-delete policy (:148-151).
- The literals `'owner'`/`'admin'`/`'member'` appear in 5 places (:26, :77, :94, :125, :150).
- The name-length rule appears in both the CHECK (:16) and `create_space` (:89).
- `space_invitations_code_idx` (:43) duplicates the unique index already created by `UNIQUE` (:35).
- The `updated_at` columns (:11, :20) are never maintained.

**G. Fragile policy**
- The owner-delete policy compares `sm.space_id = id` (:149) with `id` unqualified. It resolves to `spaces.id` only because `space_members` has no `id` column. Adding one would silently disable Space deletion (fails closed).

**H. Missing pieces the next milestones need**
- Profiles are readable only by their owner (:138-139), so a member list can't show co-members' names.
- There's no RPC to revoke an invite, leave a Space, remove a member, change a role or transfer ownership.
- Nothing stops a Space from losing its last owner: `space_members.user_id` cascades (:25).
- The FK columns `space_invitations.space_id`, `space_invitations.created_by` and `spaces.created_by` have no indexes.

**I. Caller integration** (for frontend; contract is otherwise consistent)
- `src/app/page.tsx:21` sorts `space_members` by `created_at`, but the column is `joined_at` (:27). The query errors and the error is ignored.
- `src/app/page.tsx:18-20` doesn't filter by `user_id`, so RLS returns co-members' rows and Spaces appear more than once. `src/app/spaces/page.tsx:10` filters correctly.
- `src/components/spaces-client.tsx:25,43` matches the RPC argument names (`space_name`, `space_description`, `target_space_id`) and treats the table results as arrays correctly.

**J. Tooling**
- `.mcp.json` sets up the Supabase MCP with `read_only=true`. That's appropriate, but those tools weren't available in my session, so I couldn't check the live schema for drift.
- `git status` shows `0001_foundation.sql` as **modified** relative to the initial commit, so the live database may not match the file.

---

## 3. Risks

| # | Risk | Kind | Severity |
|---|---|---|---|
| R1 | An admin rewrites `spaces.created_by` and blocks a user's account deletion (B) | Security / griefing | High |
| R2 | Invite codes are used up by repeat submissions (C) | Availability | High for the join milestone |
| R3 | Creators can never be deleted (D) | Compliance / data lifecycle | High |
| R4 | **Signups break**: if a `display_name` CHECK ships before `handle_new_user` truncates names, the trigger's insert fails and every `auth.users` insert is rolled back (:50-51) | Migration ordering | High if mis-ordered |
| R5 | Hardening revokes something a caller depends on. Today every caller is `authenticated` and uses select on 2 tables plus 2 RPCs, so the risk is low, but the callers must be checked again after any revoke | Breaking change | Medium |
| R6 | The live database differs from the 0001 file (J), so a migration written against the file fails or does the wrong thing live | Drift | Medium, unknown until checked |
| R7 | Replacing the owner-delete policy needs `drop policy` on an existing protection. Applying only half of it leaves Spaces undeletable or, worse, unprotected | Destructive | Medium; isolate and wrap in a transaction |
| R8 | Changing the `created_by` FK requires drop-and-re-add of the constraint. While it's dropped, nothing protects that column | Destructive | Low–Medium; single transaction |
| R9 | 40-bit invite codes with no RPC rate limit (:35). Guessing is unlikely now but gets more practical as active codes accumulate | Security | Low (MVP), revisit before launch |
| R10 | Using unqualified column names in `RETURNS TABLE` plpgsql functions (:83, :100) causes "ambiguous column" errors in future edits | Maintenance | Low |
| R11 | Without SQL tests, RLS regressions go unnoticed (`README.md:88` acknowledges this) | Maintenance | Medium over time |

---

## 4. Disagreements

**Findings from other agents:** none were available (all files empty), so I can't accept or challenge them yet. **The code-reviewer and architect must review this report**, and I'll revise it once their positions are written.

**Positions I'd challenge if any agent proposes them:**

1. **"Rewrite or squash 0001 into a clean baseline."** *Reject.* The live database was built by hand from 0001, and there's no CLI or migration-history table to reconcile a rewritten baseline against. Rewriting breaks the audit trail and the `CLAUDE.md` rule. Fix forward only.
2. **"Convert `role` to a Postgres enum."** *Challenge.* `alter column … type` on a column that policies and functions depend on means dropping and recreating those policies, which would replace existing protections for little gain. A `text` + `CHECK` column plus helpers (`is_space_owner`, optionally `space_role(uuid)`) removes the duplication without that risk.
3. **"Add insert/update policies on `space_members` so the frontend can manage members directly."** *Reject.* That contradicts `CLAUDE.md` and gives up server-side role enforcement (for example, the last-owner guard). Member management must be RPCs.
4. **"Ship member management first, harden later."** *Challenge.* Defects B, C and D affect exactly the flows the next milestone exercises (join, ownership). Hardening first is cheap and doesn't change the frontend contract.
5. **"Just drop the redundant index and fix the delete policy in the hardening migration."** *Challenge.* Both are removals or replacements of existing objects. Per the backend rules they go in a **separate, explicitly approved** migration, not mixed with safe changes.
6. **Disagreement with project docs:** `CLAUDE.md` describes the grants as part of the security model, and `0001` (:167-170) reads as if grants limit access. I think that's misleading on Supabase (§2-E). The docs should state that RLS and column-level grants are the boundary. This needs live verification before anyone treats it as settled.

**How to resolve them:** for each disputed item, the architect decides on design (R3 FK semantics, member-role rules). The code-reviewer checks every migration against `CLAUDE.md`. The user has final say on every destructive item. Disagreements stay recorded in `final-consensus.md` until resolved, rather than being dropped.

---

## 5. Dependencies (before any implementation)

1. **Check the live schema for drift** using the read-only MCP (`list_tables`, `list_migrations`) or by the user running these in the SQL Editor:
   ```sql
   select grantee, table_name, privilege_type from information_schema.role_table_grants
    where table_schema = 'public' and grantee in ('anon','authenticated');
   select grantee, routine_name from information_schema.routine_privileges
    where routine_schema = 'public' and grantee in ('anon','authenticated','PUBLIC');
   select extname, extnamespace::regnamespace from pg_extension where extname = 'pgcrypto';
   ```
   Also compare the live policies (`pg_policies`) with :138-157.
2. **Commit or explain the uncommitted change to `0001_foundation.sql`** so the baseline is known.
3. **Architect decisions:**
   - `spaces.created_by` semantics: nullable with `set null`, or keep it and transfer ownership.
   - Role rules for member management: can admins remove admins, who can promote, how ownership transfer works.
4. **User approval** of the roadmap, and separately of each item in the destructive migration.
5. **Ordering inside the roadmap:** the `handle_new_user` truncation (0004) must be applied **before** the profile constraints (0005). `is_space_owner` (0003) must exist before the policy replacement (0006).

---

## 6. Recommendation

| Order | File | Content | Destructive | Contract change |
|---|---|---|---|---|
| 1 | `0002_privilege_hardening.sql` | Revoke function `EXECUTE` from `public, anon`; revoke `handle_new_user` from all client roles; revoke table-wide `UPDATE`; grant column-level `UPDATE` on `spaces(name, description)` and `profiles(display_name, avatar_url)` | No (only narrows privileges; review required) | None |
| 2 | `0003_shared_infra.sql` | `set_updated_at()` and triggers; `is_space_owner(uuid)`; FK indexes; profile backfill (`on conflict do nothing`) | No | None |
| 3 | `0004_rpc_fixes.sql` | `join_space_with_code` counts a use only on an actual insert; null-safe input checks in `create_space`; explicit `auth.uid()` check in `create_space_invite`; truncation in `handle_new_user`; `#variable_conflict use_column` | No | None (same signatures, same error messages) |
| 4 | `0005_profile_constraints.sql` | `display_name` length and `avatar_url` https CHECKs, added `NOT VALID` | No | Errors only on invalid profile updates |
| 5 | `0006_REQUIRES_APPROVAL_cleanup.sql` | (a) Owner-delete policy → `is_space_owner(id)`; (b) drop duplicate index; (c) `created_by` FK change. Each in its own transaction | **Yes** | None |
| 6 | `0007_member_management.sql` | Co-member profile read policy; RPCs `revoke_space_invite`, `leave_space`, `remove_space_member`, `set_space_member_role`, `transfer_space_ownership`, with last-owner guard | No | New RPCs (contract to be published with the file) |

**Parallel frontend work** (not mine): fix `src/app/page.tsx:18-21` (filter by `user_id`, order by `joined_at` or drop the unused query), then build the join screen against the **existing** `join_space_with_code(code text) → uuid`. That contract is unchanged by 0002–0004.

**Process:**
1. I write 0002–0004 once the user approves.
2. The code-reviewer reviews them.
3. The user applies them one at a time in the SQL Editor.
4. The verification queries from §5 are run again after each file.
5. 0006 is presented separately and applied only with explicit per-item consent.

Also recommended: add `supabase/checks/` with **read-only** verification queries (grants, policies, functions) so drift can be checked by hand after each apply.

---

### Agent Sign-off
- **Agent:** backend-engineer
- **Role:** Supabase schema, RLS, RPC and migration author (migration files only, never applies SQL)
- **Position:** APPROVE WITH CONDITIONS
- **Confidence:** MEDIUM. The code-level findings are high-confidence. The grant behavior (§2-E) and live-schema parity are unverified, and no other agent's findings were available to test this position against.
- **Files reviewed:** `CLAUDE.md`, `README.md`, `.mcp.json`, `supabase/migrations/0001_foundation.sql`, `src/lib/supabase/server.ts`, `src/lib/supabase/client.ts`, `src/middleware.ts`, `src/app/page.tsx`, `src/app/spaces/page.tsx`, `src/components/spaces-client.tsx`, `src/components/auth-form.tsx`, `.claude/agents/architect.md`, `.claude/agents/code-reviewer.md`, `.claude/coordination/*.md` (all empty)
- **Outstanding concerns:**
  1. Live database drift and the actual grants are unverified (§5.1).
  2. Uncommitted change to `0001_foundation.sql`.
  3. `created_by` FK semantics and member-role rules are undecided.
  4. Destructive items in 0006 need explicit user consent.
  5. No RLS test harness.
  6. The other agents' positions are missing, so cross-review hasn't happened.
- **Required approval from other agents:**
  - **architect:** roadmap order, `created_by` semantics, member-management role rules.
  - **code-reviewer:** each migration file before it's applied.
  - **frontend-engineer:** acknowledge the unchanged contract for 0002–0004 and own the `src/app/page.tsx:18-21` fix.
  - **User:** final approval of every migration, with separate consent for each destructive item in 0006.
