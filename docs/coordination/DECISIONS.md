# DECISIONS

Durable decisions only. The coordinator is the only writer. Specialists never mark anything approved.
PO-approved entries quote the product owner word for word. Open (pending) decisions live in `STATE.md`.

Categories:
- **A. Product decisions** (PO-approved)
- **B. Technical decisions** (PO-approved)
- **C. Governance & process** (PO-approved)
- **D. Coordinator conventions** (set by the coordinator, not PO-approved; the PO can override any of them)

---

## A. Product decisions (PO-approved)

- **A1 · 2026-11-21 · Re-join consumes no invite use (P3).** "An existing member entering a valid invite code must not consume an invitation use. They should be recognized as an existing member, retain their existing role, and be directed to the Space. Record this as an approved product decision."
- **A2 · 2026-11-21 · Expired codes for existing members (Q3, "Option M").** "Existing members with expired invite codes must be recognized, retain their role, and consume no invite usage." Implemented as: membership is checked before code validity; revoked and exhausted codes are treated the same as expired ones for existing members.
- **A3 · 2026-11-21 · Destination after joining (Q1).** "After joining, remain on `/spaces`, refresh the list, and highlight the relevant Space."
- **A4 · 2026-11-21 · Entry point (Q2).** "Use invite-code entry only for now." (No share links and no return-after-login yet.)
- **A5 · 2026-11-21 · Priority.** "Do not begin grocery management yet. Complete the Space joining workflow first."
- **A6 · 2026-11-21 · Production grocery schema.** "Preserve the grocery schema provisionally. Investigate its origin, but do not begin grocery feature development or modify its production objects."

## B. Technical decisions (PO-approved)

- **B1 · 2026-11-21 · Feature #0 / P1: toolchain repair.** "Approved, start feature #0: fix tsc and lint". Scope: upgrade `@supabase/ssr`, fix `eslint.config.mjs`, fix the errors that surfaces; no behavior changes.
- **B2 · 2026-11-21 · P10: middleware cache headers.** "I approve P10. Have the backend engineer implement the minimal middleware cache-header fix, then have the reviewer independently verify it. Run typecheck, lint and build afterward."
- **B3 · 2026-11-21 · Live-schema gate for the join migration.** "Don't authorize migration implementation until the live schema has been compared with the migration." **Satisfied** on 2026-11-21: the PO approved proceeding on the basis of the `supabase db dump` comparison. `join_space_with_code` in production is identical to `0001:113-130`.
- **B4 · 2026-11-21 · Join migration.** The PO said "Approved" to: keep `0002_join_space_status.sql` as the join migration (drop and recreate in one transaction, Q4 Option A), with all four reviewer amendments. (Plan: `archive/2026-11-21-space-joining/architect-position.md`; amendments: `archive/2026-11-21-space-joining/reviewer-position.md`.)
- **B5 · 2026-11-21 · Migration execution boundary.** "you may implement and review the migration locally, but do not apply it to production. Present the final SQL, reviewer findings, test results, and manual application instructions for my approval first."
- **B6 · 2026-11-21 · Join feature scope.** "Do not bundle database type generation, grocery changes, permission remediation, or P4/P5 decisions into this feature unless they are strictly necessary for the join flow."
- **B7 · 2026-11-21 · Prohibited CLI commands.** "`supabase db push` and `supabase migration repair` remain prohibited until migration history is reconciled."
- **B8 · 2026-11-21 · Old backend roadmap superseded.** "Mark the previous backend roadmap as superseded so agents do not follow its conflicting 0002 plan." (`archive/2026-11-21-setup/backend-position.md` carries a SUPERSEDED banner. It also planned to create `set_updated_at()`, which already exists in production.)
- **B9 · 2026-11-21 · Migration 0001 is frozen.** "Preserve migration 0001." Schema changes go in new numbered files (also stated in CLAUDE.md).

- **B10 · 2026-11-21 · Fix for "couldn't confirm" on join: apply 0002, no compatibility path.** "I choose Option 1: apply migration 0002. Do not implement the temporary frontend compatibility path." Preflight is required first, and execution waits for final approval: "Do not execute the migration yet. Wait for my final approval after presenting the preflight results."

## C. Governance & process (PO-approved)

- **C1 · 2026-11-21 · Coordinator model.** "You are the primary development coordinator for Together. The product owner communicates exclusively with you." The coordinator delegates to architect, backend-engineer, frontend-engineer and code-reviewer.
- **C2 · 2026-11-21 · Approval gates.** "Do not apply database migrations or perform destructive operations without explicit product-owner approval." / "Obtain approval before making changes to specialist permissions."
- **C3 · 2026-11-21 · Coordination records.** The PO approved reducing the coordination folder (then `.claude/coordination/`, now `docs/coordination/`, see C5) to three authoritative documents (`STATE.md`, `DECISIONS.md`, `PROGRESS.md`) plus `archive/`. Rules, quoted: "Preserve all meaningful historical information." · "Do not duplicate information across the three authoritative documents." · "The coordinator owns updates to these documents." · "Specialist agents provide findings to the coordinator rather than independently editing historical records." · "Agent definitions under `.claude/agents/` must remain untouched." · "Do not remove useful audit evidence."
- **C4 · 2026-11-21 · Legacy agent instructions are overridden by delegation prompts.** "Keep all agent definitions untouched. Override conflicting legacy file-writing instructions through coordinator delegation prompts."
- **C5 · 2026-11-21 · Coordination docs are shared and tool-agnostic.** "We are making project coordination documentation shared and tool-agnostic." The folder moved from `.claude/coordination/` to `docs/coordination/`. "Do not ignore `docs/coordination/`. These files are intended to be committed and shared with my partner." `.claude/agents/` stays in the repo; `.claude/settings.local.json` stays ignored. Agents read STATE.md and DECISIONS.md before substantial work and PROGRESS.md for history, and follow the coordinator ownership rules (CLAUDE.md "Coordination").
- **C6 · 2026-11-22 · P8 approved; P9 stopped; lightweight process.** "P8 is approved. Stop P9; we are not spending more time on agent permission architecture for this MVP." / "Keep coordination documentation lightweight from here. No new process work unless it directly blocks implementation."

## D. Coordinator conventions (not PO-approved)

- **D1** The coordinator runs tsc, lint and build itself and never trusts an agent's "done". It runs `git status` / `git diff` after every implementation agent.
- **D2** Only one implementation agent edits at a time, unless their file sets are disjoint and the contracts are fixed.
- **D3** Every handoff goes through the coordinator. Where an agent definition says "through the architect", the coordinator does the routing.
- **D4** Migration flow: backend writes the file → reviewer reviews it → coordinator tests it locally where possible → the PO approves and applies it by hand → the coordinator asks the PO to confirm the verification output.
- **D5** The coordinator owns root config files (`eslint.config.mjs`, `tsconfig.json`, `next.config.ts`) and runs `npm install`, because no specialist is allowed or able to. Package choices still need PO approval.
- **D6** Before every migration, re-dump the production schema and compare it with the migration files.
- **D7** Every delegation prompt states where the agent may write. Default: "write nothing; return findings in your final message". Reports that must persist go to a path the coordinator names under `archive/`. Agents never edit `STATE.md`, `DECISIONS.md` or `PROGRESS.md`. This overrides the legacy agent-definition references to `progress.md`, `decisions.md`, `blockers.md`, `final-consensus.md` and `reviewer-position.md`. On this case-insensitive Windows drive, `decisions.md` and `progress.md` resolve to the new uppercase files, so the prompt must forbid them explicitly. After each run, the coordinator moves any stray report into `archive/`.
- **D8** Local SQL verification uses the PGlite harness in `archive/2026-11-21-space-joining/sqltest/` (reproducible; see its README). It never touches production.
- **D9** Never run `npm run build` while a `next dev` or `next start` process is using `.next`. Check the Windows processes first (`Get-CimInstance Win32_Process`, node.exe with `next`). If one is running, verify with `tsc` + lint only and say the build was skipped, or ask the PO to stop the server. (`next build` deletes and rewrites `.next`, which breaks a running dev server: the 2026-11-21 `Cannot find module './571.js'` incident.)

### Superseded
- *(2026-11-21)* "`blockers.md` and `final-consensus.md` are replaced by `progress.md` and `decisions.md`; the empty files stay until the charters are updated." Superseded by C3: `final-consensus.md` (empty) was deleted and the records were consolidated. Original wording: `archive/2026-11-21-pre-consolidation-snapshot/decisions.md`.
- *(2026-11-21)* "The join plan itself is not yet approved" (stated with B3). Superseded by B4.
