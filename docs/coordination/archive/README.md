# Archive index

Completed reports, superseded plans and historical records, kept as **evidence**. Read-only. The authoritative
current documents are `../STATE.md`, `../DECISIONS.md` and `../PROGRESS.md`. Files keep their original names, so
cross-references inside them (e.g. "architect-position.md §3.3") resolve within the same folder.
Reports written before 2026-11-21's move mention the old location `.claude/coordination/`; that is historical, and the files now live under `docs/coordination/`.

## 2026-11-21-setup/
| File | Author | What it is | Status |
|---|---|---|---|
| `backend-position.md` | backend-engineer | First backend position: evidence on 0001 defects (§2), risks, and a 0002–0007 migration roadmap | **SUPERSEDED** roadmap (B8). Defect evidence is still useful |
| `frontend-position.md` | frontend-engineer | First frontend position: toolchain breakage (tsc/lint), contract drift table, type-sync proposal | Toolchain findings resolved (Feature #0). Contract-drift and type ideas feed P7 |

## 2026-11-21-alignment-audit/
| File | Author | What it is | Status |
|---|---|---|---|
| `alignment-audit.md` | architect | **Consolidated final** repo-to-production audit: object mapping, ranked discrepancies, classification, sequence, unknowns, reviewer corrections (§8) | Complete. Source for STATE §4 and §6 |
| `alignment-audit-review.md` | code-reviewer | Independent challenge of the audit (16 spot-checks) | Complete; folded into §8 above |
| `audit-backend.md` | backend-engineer | Full production object inventory, contracts, trigger effects, FK and policy gaps, types; **read-only queries Q1–Q12 (§7)** | Complete. Use §7 for preflight queries |
| `audit-frontend.md` | frontend-engineer | Every Supabase dependency in `src/`, mock UI, local types, auth flow | Complete |

## 2026-11-21-space-joining/
| File | Author | What it is | Status |
|---|---|---|---|
| `architect-position.md` | architect | Join plan: SQL spec §3.3, Q1–Q4 options, contract §4, work breakdown, risks, **manual test checklist §7** | Approved (B4). Still the reference spec for the active feature |
| `reviewer-position.md` | code-reviewer | Plan challenge: **amendments 1–4**, check queries Q-A–Q-E | Applied |
| `join-implementation-review.md` | code-reviewer | Code review of 0002 + spaces-client (M1, M2, L1) and the follow-up review | Approve |
| `sqltest/` | coordinator | PGlite test harness (`test.mjs`, `verify-blocks.mjs`, `rollback.mjs`, `package.json`, README with reproduction steps) | 37/37, 7/7, 3/3 on 2026-11-21 |

## 2026-11-21-pre-consolidation-snapshot/
Verbatim copies of the coordinator's working records just before consolidation (C3):
`decisions.md`, `progress.md`, `active-feature.md`, `agenda.md`. Their content now lives in DECISIONS, PROGRESS
and STATE. These are kept so that nothing is lost in the rewrite.

## Not here
- **The setup-phase workflow review** (code-reviewer, verdict Approve with fixes, 14 findings) was overwritten in
  `reviewer-position.md` by a later review during the same session, before this archive existed. Its summary survives in
  `PROGRESS.md` (Coordinator established) and in the snapshot's `progress.md`.
- **Removed:** `final-consensus.md` (0 bytes, never used).
- **The production schema dump** stays at the repo root (`supabaseremote_public_schema.sql`); moving it is a backlog item.
