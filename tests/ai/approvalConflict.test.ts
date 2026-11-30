import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  APPROVAL_ALREADY_PENDING_CODE,
  APPROVAL_CONFLICT_COPY,
  isApprovalAlreadyPending,
} from '../../src/components/ai/runtime/approvalConflict';

describe('shared APPROVAL_ALREADY_PENDING refusal', () => {
  it('detects only cancelled:true + the fixed code', () => {
    const conflict = JSON.stringify({ cancelled: true, code: APPROVAL_ALREADY_PENDING_CODE });
    expect(isApprovalAlreadyPending(conflict)).toBe(true);
    expect(isApprovalAlreadyPending(JSON.stringify({ cancelled: true }))).toBe(false);
    expect(isApprovalAlreadyPending(JSON.stringify({ code: APPROVAL_ALREADY_PENDING_CODE }))).toBe(false);
    expect(isApprovalAlreadyPending(JSON.stringify({ cancelled: true, code: 'OTHER' }))).toBe(false);
    expect(isApprovalAlreadyPending(JSON.stringify({ cancelled: false, code: APPROVAL_ALREADY_PENDING_CODE }))).toBe(false);
  });

  it('never trusts non-JSON, empty or non-string tool output', () => {
    expect(isApprovalAlreadyPending('{not json')).toBe(false);
    expect(isApprovalAlreadyPending('')).toBe(false);
    expect(isApprovalAlreadyPending(undefined)).toBe(false);
    expect(isApprovalAlreadyPending(null)).toBe(false);
    expect(isApprovalAlreadyPending({ cancelled: true, code: APPROVAL_ALREADY_PENDING_CODE })).toBe(false);
    expect(isApprovalAlreadyPending('APPROVAL_ALREADY_PENDING')).toBe(false);
  });

  it('keeps one copy for both the team workspace and the game modal', () => {
    // TeamWorkspace re-exports the shared copy (importing it would pull the UI barrel).
    const team = readFileSync('src/components/ai/office/TeamWorkspace.tsx', 'utf8');
    expect(team).toContain("export { APPROVAL_CONFLICT_COPY }");
    expect(team).not.toContain('Lượt này đang chờ phê duyệt một thao tác khác');
    const game = readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');
    expect(game).toContain('APPROVAL_CONFLICT_COPY');
    expect(APPROVAL_CONFLICT_COPY).toContain('đang chờ phê duyệt');
  });
});
