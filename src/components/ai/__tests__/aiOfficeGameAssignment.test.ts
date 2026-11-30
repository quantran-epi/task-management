import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ASSIGNMENT_DRAFTS_KEY,
  ASSIGNMENT_SOURCE_TYPES,
  assignmentCommand,
  assignmentSourceState,
  decodeAssignmentDrafts,
  encodeAssignmentDrafts,
} from '../aiOfficeGameModel';

const draft = {
  draftId: 'draft-1',
  sourceType: 'cr' as const,
  sourceId: 'cr-1',
  title: 'Sửa auth redirect',
  body: 'Review redirect',
};

describe('sketch 024 A — assignment board', () => {
  it('draft key riêng, không dùng session/seat key', () => {
    expect(ASSIGNMENT_DRAFTS_KEY).toBe('ai-office-game-assignment-drafts-v1');
    expect(ASSIGNMENT_DRAFTS_KEY).not.toContain('session');
    expect(ASSIGNMENT_DRAFTS_KEY).not.toContain('seat');
  });

  it('decode bỏ row sai shape, free không có sourceId vẫn hợp lệ', () => {
    const encoded = encodeAssignmentDrafts([
      draft,
      { draftId: 'draft-2', sourceType: 'free', title: 'Rà soát' },
      { draftId: 'bad', sourceType: 'nope' as never, title: 'Bad' },
      { draftId: '', sourceType: 'task', title: 'Bad' },
    ]);
    const decoded = decodeAssignmentDrafts(encoded);
    expect(decoded).toHaveLength(2);
    expect(decoded[0]).toEqual(draft);
    expect(decoded[1]).toEqual({ draftId: 'draft-2', sourceType: 'free', title: 'Rà soát' });
    expect(decodeAssignmentDrafts('{')).toEqual([]);
  });

  it('busy source trước, stale source trước target busy', () => {
    expect(assignmentSourceState(draft, new Set(['cr-1']), new Set(['cr-1']))).toBe('busy');
    expect(assignmentSourceState(draft, new Set(), new Set())).toBe('stale');
    expect(assignmentSourceState(draft, new Set(), new Set(['cr-1']))).toBe('idle');
    expect(assignmentSourceState({ ...draft, sourceType: 'free', sourceId: undefined }, new Set(), new Set())).toBe('idle');
    expect(ASSIGNMENT_SOURCE_TYPES).toContain('document');
  });

  it('leader command giữ delegate_batch; agent command dùng mention thật', () => {
    const leader = assignmentCommand(draft, { id: 'lead-1', name: 'Lead One', kind: 'leader' }, 'Cần review');
    const agent = assignmentCommand(draft, { id: 'emp-1', name: 'Emp One', kind: 'agent' }, 'Cần review');
    expect(leader).toContain('Ủy quyền cho Leader');
    expect(leader).toContain('delegate_batch');
    expect(leader).toContain('Rationale: Cần review');
    expect(agent).toContain('@[Emp One](agent:emp-1)');
    expect(agent).not.toContain('delegate_batch');
    expect(agent).toContain('lệnh trực tiếp từ CEO');
  });

  it('768: phase board chiếm side, targets/ledger nằm trong viewport', () => {
    const css = readFileSync('src/components/ai/aiOfficeGame.css', 'utf8');
    expect(css).toContain('@media (max-width: 900px)');
    expect(css).not.toContain('.ai-office-game__side:has(.ai-office-game__asg) .ai-office-game__leader-rail,\n  .ai-office-game__side:has(.ai-office-game__asg) > .ai-office-game__footnote { display: none; }');
    expect(css).toContain('.ai-office-game__asg-list { max-height: 92px; }');
    const evidence = JSON.parse(readFileSync('.planning/quick/261129-t6u-production-audit-fixes/assignment-board-768-evidence.json', 'utf8'));
    for (const row of evidence.results) {
      expect(row.reachable).toBe(true);
      expect(row.overflow).toBe(0);
      expect(row.errors).toEqual([]);
    }
    const src = readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');
    expect(src).toContain('resolveApproval(false, entry.agentId)');
    expect(src).toContain('resolveApproval(true, entry.agentId)');
    expect(src).not.toContain('className="ai-office-game__clear-transcript"');
    expect(src).toContain('Xác nhận xoá');
    expect(src).not.toContain("key: 'palette', label: 'Mở ⌘K'");
    const approvalEvidence = JSON.parse(readFileSync('.planning/quick/261129-t6u-production-audit-fixes/board-actions-768-pending-evidence.json', 'utf8'));
    expect(approvalEvidence.metrics.rail.visible).toBe(true);
    expect(approvalEvidence.metrics.approval.visible).toBe(true);
    expect(approvalEvidence.metrics.approve.visible).toBe(true);
    expect(approvalEvidence.metrics.reject.visible).toBe(true);
    expect(approvalEvidence.metrics.clear.visible).toBe(true);
    expect(approvalEvidence.errors).toEqual([]);
  });

  it('F1/F2: draft giữ khi blocked/refused; guard synchronous chặn same-tick', () => {
    const src = readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');
    const successBlock = src.slice(src.indexOf('const outcome = await sendAssignmentCommand'), src.indexOf('setStatus({ text: `Đã gửi assignment'));
    expect(successBlock).toContain("outcome === 'blocked' || outcome === 'refused'");
    expect(successBlock).toContain('draft vẫn giữ lại');
    expect(successBlock.indexOf('setAssignmentDrafts(')).toBeGreaterThan(successBlock.indexOf('draft vẫn giữ lại'));
    expect(src).toContain('if (assignmentSendingRef.current) return;');
    expect(src).toContain('assignmentSendingRef.current = true;');
    expect(src).toContain('if (needInputSendingRef.current) return;');
    expect(src).toContain('needInputSendingRef.current = true;');
  });

  it('write path đi qua coordinator.send, không ghi seat map/localRuns hay agentPose per row', () => {
    const src = readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');
    expect(src).toContain('return await sendCeoCommand(db, command);');
    expect(src).toContain('assignmentSending');
    expect(src).toContain('Tạo assignment');
    expect(src).toContain('CEO/Leader: giao · Agent: chỉ send');
    expect(src).toContain('ngoài 10 ghế');
    expect(src).not.toContain('stateFor(agent);');
    expect(src).toContain('positions.find((pos) => pos.id === agent.id)?.state');
    const model = readFileSync('src/components/ai/aiOfficeGameModel.ts', 'utf8');
    expect(model).toContain(`export const ASSIGNMENT_DRAFTS_KEY = '${ASSIGNMENT_DRAFTS_KEY}'`);
  });
});
