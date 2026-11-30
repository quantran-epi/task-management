---
phase: quick
plan: 261130-hhd
status: complete
reason: "Phase 1 executed under the coordinator-locked option A contract; 211/211 coordinator tests and 113 targeted tests green"
completed: 2026-11-30
---

# Quick 261130-hhd: Phase 1 unified-engine foundation — COMPLETE

## Locked contract (authoritative)

Coordinator decision A: keep T6S/T6U full employee tool payload with `mutationPolicy: 'approve'`. Do NOT restore employee read-only behavior. The three stale conflict assertions were replaced with stronger approval-path assertions: tool advertised/authorized to employees, policy approve, mutation tool call parks into `pendingApprovals`, control plane resolves approve/reject, turn settles with the expected DB outcome. No timeout-wait, no bypass, no assertion weakening, no tool removal.

- Runtime bug fixed: `src/components/ai/runtime/chatTurnRuntime.ts` refuses only explicit `mutationPolicy === 'read-only'`; `'approve'` takes the park → resolve path.
- Fixture `:1907` now uses `saveOracleConnectionProfiles`; `:2138` now uses a roster override object, leaving `MAX_LEADS = 1` unchanged.
- R6 repeat count: 10/10 isolated runs passed before sign-off; full file also passed.
- Review findings folded into the same wave: composite conversation+tool-call approval keys, resolver installed before publish, duplicate same-agent approval refusal, report projection thread assert, meaningful owner seam / self-check removal, scheduler waitFor fixes, backup normalization commit.

## Commits

| Commit | Scope |
|---|---|
| `4453d7ee` | `fix(261130-hhd): reconcile six baseline failures under approval contract` — Task 1 |
| `5be49bc2` | `feat(261130-hhd): enforce one DB owner and post-condition dual writes` — Task 2 |
| `744d2fe8` | `feat(261130-hhd): preserve team reply quotes and normalize restored team state` — Task 3 |
| `fc501f63` | `fix(261130-hhd): resolve architecture-review findings in phase 1 wave` — review fixes |

No push. No docs artifacts committed. No Telegram/outbox touched.

## Task outcomes

### Task 1 — six baseline failures

| Failure | Root cause | Resolution |
|---|---|---|
| `:628` employee “no mutation tool” | stale assertion from employee read-only era; T6S advertises full DB payload | stronger assertion: mutation advertised, real loop gate parks, approve settles, note written only after approve |
| `:1877` employee never gets mutation tools | same stale CR-04 expectation | approval-path assertion with approve/reject turns, real `executeToolFn` dispatch |
| `:1907` Oracle gate | legacy `saveOracleToolConfig` fixture migrates into active profile on first read | fixture uses `saveOracleConnectionProfiles`; source also strips gated Oracle/SSH tools from the full employee payload before appending gated addenda |
| `:2138` seam lead | second `createLead` violates `MAX_LEADS = 1` | roster override object; cap unchanged |
| `:7591` write_doc/no mutation | same stale payload expectation | write_doc still employee-only; mutation advertised under approve policy |
| `:7631` read-only refusal timeout | runtime refused all mutations on employee turns while coordinator sets `'approve'`; card never resolved | runtime refuses only explicit read-only; test drives approve/reject through control plane |

Scheduler admission tests were also stabilized with `waitFor(() => started.length === N)` instead of fixed sleeps after repeated flakiness (10/10 after fix).

### Task 2 — DB owner + post-condition

- `assertDbOwner` / `DB_OWNER_MISMATCH` guard used by `saveRuntimeTeamMessage`, `dualWriteTeamMessage`, `appendProjectionInTransaction` and the coordinator `saveMessage` seam.
- `normalizeReplyToId` turns `''`/whitespace into `undefined` before insert; reply targets validated before write.
- `finalizeAttempt` recreates a missing report projection in its existing transaction, asserting the chat row belongs to the coordinator thread, preserving id/createdAt and allocating the next seq.
- A settled-race report deletes both `chatMessages` and `teamMessages` rows.
- New test file: `tests/services/ai/office/dualWriteTeamMessages.test.ts` (4 tests).

### Task 3 — backup round-trip

- `BackupChatMessageRecordSchema` declares optional `replyToId`; no schema-version bump.
- Validator rejects duplicate `chatMessages`/`teamMessages`/`teamReadCursors` ids and cross-thread/cross-team reply refs before any clear; dangling quotes are detached during import.
- Restore sorts log rows by `(createdAt, id)` per team and reassigns seq `1..n`, clamps cursors to team head, drops cursors for nonexistent teams, rebuilds `teamParticipants` from lead/member rows inside the replace transaction.
- Round-trip test pins quote survival, seq/cursor normalization and rebuilt participants.

## Verification actually run

| Command | Result |
|---|---|
| `npx vitest run tests/services/ai/office/teamRunCoordinator.test.ts --bail=1` | 211 passed / 211 total, 151.91 s (final run) |
| `npx vitest run tests/ai/chatTurnRuntime.test.ts tests/services/ai/office/dualWriteTeamMessages.test.ts tests/services/backup/restoreBackup.test.ts tests/services/backup/validateBackup.test.ts --bail=1` | 113 passed / 113 total, 4 files |
| `npx vitest run tests/services/ai/office/teamRunCoordinator.test.ts tests/services/ai/office/teamEventLog.test.ts --bail=1` | 222 passed / 222 total, 2 files |
| `npx tsc --noEmit` | exit 0 |
| `npx eslint` on all changed source files | exit 0 |
| R6 isolated repeat | 10/10 passed |
| Scheduler mid-batch isolated repeat | 10/10 passed |

`npm test` was NOT run (project rule: full suite takes over an hour).

## Deviations from plan

None in scope. Review findings were folded into the same phase wave before completion. The plan's Task 2 test file did not exist at baseline; it was created as the canonical dual-write regression file.

## Phase 2 boundary

No UI contract changes: `src/components/ai/AIOfficeGame.tsx`, `src/components/ai/aiOfficeGame.css`, right-panel tests, cross-shell approve/reject and other Phase 2 surfaces were not touched.

## Cleanup state

- Working tree contains only pre-existing unrelated artifacts plus this uncommitted SUMMARY; all Phase 1 source and test changes are committed.
- No push, no Telegram/outbox, no secret pasted, no right-panel files changed.
