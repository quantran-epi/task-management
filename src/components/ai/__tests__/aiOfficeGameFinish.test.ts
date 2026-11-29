import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  phaseFromKey,
  recordFinishedResult,
  sourceKeepsPhaseOnFinish,
} from '../aiOfficeGameModel';
import type { Phase } from '../aiOfficeGameModel';

const src = readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');

describe('finish task không tự chuyển tab', () => {
  for (const start of ['assign', 'track'] as Phase[]) {
    it(`phase '${start}' giữ nguyên khi task xong, result vẫn vào history`, () => {
      const phase = phaseFromKey(start === 'assign' ? 'Digit1' : 'Digit2');
      expect(phase).toBe(start);

      // The finish handler owns only result/finished/runs state — never `phase`.
      const finish = src.slice(src.indexOf('finishRef.current ='), src.indexOf('const membershipsRef'));
      expect(finish).not.toContain('setPhase(');

      const results = recordFinishedResult([], 'T-7', 'emp-a', 'file_read');
      expect(results).toEqual([{
        id: 'T-7', agent: 'emp-a', tool: 'file_read', artifact: 't-7-result.md',
      }]);
      expect(phase).toBe(start);
    });
  }

  it('guard tổng hợp: finish ghi result + toast + notification, không gọi setPhase', () => {
    expect(sourceKeepsPhaseOnFinish(src)).toBe(true);
    expect(src).toContain('document.visibilityState !== \'visible\' || !document.hasFocus()');
  });
});
