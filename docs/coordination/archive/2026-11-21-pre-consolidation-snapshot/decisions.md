# Decisions

Only the coordinator records approvals, and each one quotes the product owner's words.
Subagents never mark anything approved.

## Approved
- **2026-11-21 — Coordinator model.** The PO said: "You are the primary development coordinator for Together. The product owner communicates exclusively with you." The coordinator delegates to architect, backend-engineer, frontend-engineer and code-reviewer, and maintains agenda.md, active-feature.md, progress.md and decisions.md.
- **2026-11-21 — Approval gates.** The PO said: "Do not apply database migrations or perform destructive operations without explicit product-owner approval." The PO also said: "Obtain approval before making changes to specialist permissions."

- **2026-11-21: Feature #0 approved (P1).** The PO said: "Approved, start feature #0: fix tsc and lint". Scope: upgrade `@supabase/ssr`, fix `eslint.config.mjs`, and fix whatever lint/tsc errors that surfaces. Behavior changes are out of scope.

- **2026-11-21: P10 approved (middleware cache headers).** The PO said: "I approve P10. Have the backend engineer implement the minimal middleware cache-header fix, then have the reviewer independently verify it. Run typecheck, lint and build afterward."
- **2026-11-21: P3 approved (re-join behavior).** The PO said: "An existing member entering a valid invite code must not consume an invitation use. They should be recognized as an existing member, retain their existing role, and be directed to the Space. Record this as an approved product decision."
- **2026-11-21: Priority.** The PO said: "Do not begin grocery management yet. Complete the Space joining workflow first." Migration 0001 is preserved, and the reviewer challenges the join plan before implementation.

- **2026-11-21: Join migration gate.** The PO said: "Don't authorize migration implementation until the live schema has been compared with the migration." Writing 0002 is blocked until check queries A–E have been run against the live DB and compared with 0001. The join plan itself is not yet approved.

- **2026-11-21: Alignment audit accepted; join implementation approved.** The PO said "Approved" to the following:
  - Keep `0002_join_space_status.sql` as the join migration, with all four reviewer amendments.
  - **Q3:** "Existing members with expired invite codes must be recognized, retain their role, and consume no invite usage." (Membership is checked before validity.)
  - **Q1:** "After joining, remain on `/spaces`, refresh the list, and highlight the relevant Space."
  - **Q2:** "Use invite-code entry only for now."
  - **Grocery:** "Preserve the grocery schema provisionally. Investigate its origin, but do not begin grocery feature development or modify its production objects."
  - "`supabase db push` and `supabase migration repair` remain prohibited until migration history is reconciled."
  - **Execution boundary:** "you may implement and review the migration locally, but do not apply it to production. Present the final SQL, reviewer findings, test results, and manual application instructions for my approval first."
  - **Scope:** "Do not bundle database type generation, grocery changes, permission remediation, or P4/P5 decisions into this feature unless they are strictly necessary for the join flow."
- **2026-11-21: Live-schema gate satisfied.** The PO approved proceeding on the basis of the `supabase db dump` comparison (alignment-audit.md). `join_space_with_code` in production is identical to `0001:113-130`.
- **2026-11-21: `backend-position.md` superseded.** Its 0002–0007 roadmap is not to be followed. It conflicts with the join 0002, and it would recreate `set_updated_at()`, which already exists in production.

## Standing conventions (coordinator)
- The coordinator runs tsc, lint and build itself and never trusts an agent's "done". It runs `git status` / `git diff` after every implementation agent.
- Only one implementation agent edits at a time, unless their file sets are disjoint and the contracts are fixed.
- Every handoff goes through the coordinator. Where a charter says "through the architect", the coordinator does the routing.
- Migrations: backend writes the file → reviewer reviews it → the PO approves and applies it by hand → the coordinator asks the PO to confirm it applied cleanly.
- The coordinator owns root config files (`eslint.config.mjs`, `tsconfig.json`, `next.config.ts`) and runs `npm install`, because no specialist is allowed or able to. Package choices still need PO approval.
- **Prohibited** until migration history is reconciled: `supabase db push`, `supabase migration repair`. Specialists never apply SQL to production.
- Before every migration, re-dump the production schema and compare it with the migration files.
- `blockers.md` and `final-consensus.md` are replaced by `progress.md` and `decisions.md`. The empty files are left in place until the charters are updated.

## Pending: needs PO decision
| # | Decision | Blocks |
|---|---|---|
| P2 | Authenticate the Supabase MCP (read-only), or run check queries by hand | Live-DB drift check |
| P11 | Origin and future of the production grocery schema (kept provisionally; under investigation) | Grocery work, baseline file |
| P12 | Capture a grocery baseline migration (must be a no-op if applied) | Repo can rebuild production |
| P4 | Ship privilege hardening (`spaces` column grants, `created_by` FK) before or after join | Ordering |
| P5 | `created_by` semantics: nullable with `set null`, or ownership transfer. **Also covers the grocery FKs** (`grocery_categories.created_by`, `grocery_lists.created_by`, `grocery_items.added_by`/`purchased_by`) | Account deletion |
| P6 | Member-management role rules (who can remove or promote whom, ownership transfer) | Member management |
| P7 | How types are generated (enable the MCP `development` feature vs. manual export) | Typed clients |
| P8 | Charter edits so the coordinator is the hub (architect no longer owns progress/decisions; "through the architect" changed to "through the coordinator"; reviewer charter gains plan review) | Clean coordination |
| P9 | Add deny rules to `.claude/settings.local.json` (e.g. `git checkout`, `git reset`, `git push`, `npm install`) for subagents | Tool-enforced safety |
