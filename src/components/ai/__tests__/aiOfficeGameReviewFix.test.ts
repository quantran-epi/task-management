import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { AiTeamMember } from '../../../types/aiOffice';
import {
  chatScopeForAgent,
  effectiveActive,
  idleRoamTarget,
  seatMapForAgents,
  sourceHasMotionListenerCleanup,
  sourceHasPlainResultCardClass,
} from '../aiOfficeGameModel';

const ROOT = process.cwd();
const GAME_SOURCE = fs.readFileSync(path.join(ROOT, 'src/components/ai/AIOfficeGame.tsx'), 'utf8');

const active = (assignmentId: string) => ({
  assignmentId, batchId: 'b1', task: 'task', runStatus: 'running' as const,
  tools: ['file_read'], category: 'code' as const, desk: 0,
});
const member = (agentId: string, teamId: string): AiTeamMember => ({
  id: `m-${agentId}`, teamId, agentId, role: 'employee', budgetTokens: 0, usedTokens: 0,
});

describe('review fix #1/#6 — focused source checks', () => {
  it('#1 result card dùng class đúng, không nháy đơn lạc', () => {
    expect(sourceHasPlainResultCardClass(GAME_SOURCE)).toBe(true);
  });

  it('#6 đăng ký và huỷ matchMedia change listener cùng handler', () => {
    expect(sourceHasMotionListenerCleanup(GAME_SOURCE)).toBe(true);
  });
});

describe('review fix #2 — seat map theo rosterIds', () => {
  it('collision resolve theo set, đổi thứ tự roster không đổi map', () => {
    // agent-0 / agent-6 both hash to slot 0 — exercises real collision resolve.
    const ids = ['agent-0', 'agent-6'];
    const forward = seatMapForAgents(ids);
    const reversed = seatMapForAgents([...ids].reverse());
    expect(new Set(Object.values(forward).map((seat) => seat.pos.join(','))).size).toBe(2);
    expect(reversed).toEqual(forward);
  });
});

describe('review fix #3 — effectiveActive sau finish', () => {
  it('finished task không hiện active nhưng vẫn được giải phóng cho isTaken', () => {
    const agents = [
      { id: 'a', name: 'A', role: 'dev', color: '#000000', initials: 'A', active: active('DONE-1') },
      { id: 'b', name: 'B', role: 'dev', color: '#111111', initials: 'B' },
    ];
    expect(effectiveActive(agents[0]!, new Set(['DONE-1']))).toBeUndefined();
    expect(effectiveActive(agents[0]!, new Set())?.assignmentId).toBe('DONE-1');
    const claimed = agents.filter((agent) => effectiveActive(agent, new Set(['DONE-1']))).map((agent) => effectiveActive(agent, new Set(['DONE-1']))?.assignmentId);
    expect(claimed).toEqual([]);
  });
});

describe('review fix #4 — chat scope thật', () => {
  it('agent có membership → team scope đúng teamId; không membership → global', () => {
    const members = [member('emp-a', 'team-real')];
    expect(chatScopeForAgent('emp-a', members)).toEqual({ type: 'team', id: 'team-real' });
    expect(chatScopeForAgent('emp-orphan', members)).toEqual({ type: 'global' });
    expect(chatScopeForAgent('lead-orphan', members)).toEqual({ type: 'global' });
  });
});

describe('review fix #5 — idle roam target đổi theo thời gian', () => {
  it('cùng phase nhưng thời gian khác → target khác', () => {
    const a = idleRoamTarget([0, 0], 0.37, 10);
    const b = idleRoamTarget([0, 0], 0.37, 47);
    expect(a).not.toEqual(b);
    expect(Math.abs(a[0])).toBeLessThanOrEqual(6.8);
    expect(Math.abs(a[1])).toBeLessThanOrEqual(4.4);
  });
});
