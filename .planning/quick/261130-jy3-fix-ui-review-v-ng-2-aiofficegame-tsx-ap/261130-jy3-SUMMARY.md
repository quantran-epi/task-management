---
phase: quick
plan: 261130-jy3
type: execute
status: complete
last_updated: 2026-11-30
---

# Quick 261130-jy3 — approval key, refusal reason, reply post-condition, abort cleanup

## Accomplishments

- Task 1: `pendingApprovalKey()` pure helper and `key` on each `TeamRunSnapshot.pendingApprovals` card; `AIOfficeGame` renders `key={entry.key}` while actions still resolve by `entry.agentId`.
- Task 2: `hasApprovalConflict()` parses `cancelled === true && code === 'APPROVAL_ALREADY_PENDING'` from step previews and `TeamWorkspace` shows fixed `APPROVAL_CONFLICT_COPY`; no raw tool message rendered, no fake card, no phase/sendError change.
- Task 3: dispatched reports call `validateReplyTarget()` before `innerSaveMessage`; stale reply targets reject before any chat row is written. The transaction-level validation remains as last defence.
- Task 4: internal `releaseApprovalsForAgent()` releases one runtime park per agent, removes all that agent's cards, notifies once; wired before stopAgent/deadline abort and into abortAll/dispose with a set covering cards outside `agents`.

## Files Changed

- `src/services/ai/office/teamRunCoordinator.ts`
- `src/components/ai/AIOfficeGame.tsx`
- `src/components/ai/office/TeamWorkspace.tsx`
- `src/components/ai/__tests__/aiOfficeGameApprovalKey.test.ts` (new)
- `tests/components/ai/office/TeamWorkspaceApprovalConflict.test.tsx` (new)
- `tests/services/ai/office/reportReplyProjection.test.ts` (new)
- `tests/services/ai/office/approvalCardLifecycle.test.ts` (new)

## Verification

- Targeted Vitest: 7 files, 25 tests passed. Includes `aiOfficeGameApprovalKey`, `aiOfficeGameRightPanel`, `aiOfficeGameAssignment`, `TeamWorkspaceApprovalConflict`, `reportReplyProjection`, `approvalCardLifecycle`, `dualWriteTeamMessages`.
- `npx tsc --noEmit`: clean.
- Scoped ESLint on source + in-src tests: 0 errors. Three `tests/**` files are outside the ESLint config (`File ignored` warnings only).
- `git diff --check`: clean.
- No `npm test`, no push, no Telegram/outbox, no backup/repo logic or phase 2 UI contract changes.

## Baseline

Known unrelated failure remains: `src/services/ai/office/__tests__/teamToolsParity.test.ts` 1 failed / 4 passed (`expect(source).toContain('...AI_DATABASE_TOOLS,')`). Not touched.

`tests/components/ai/office/TeamWorkspaceSteer.test.tsx` has a pre-existing failure in "dispatches a submit during a live phase immediately, with no outbox" (1 failed / 8 passed with `--bail=1`); it also failed with `TeamWorkspace.tsx` stashed, so not introduced here.

## Deviations from Plan

None in production code. Tests were driven through harness seams with deterministic `waitFor` predicates; the retry path's post-synthesis phase is not forced by production changes.

**Total deviations:** 0 auto-fixed. **Impact:** none.
