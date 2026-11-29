import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Position } from '../aiOfficeGameModel';
import {
  IDLE_ZONES,
  OFFICE_OBSTACLES,
  TIME_STOPS,
  clockLabel,
  findRoute,
  idleZoneTarget,
  pointBlocked,
  segmentBlocked,
  timeLabel,
  timePhase,
} from '../aiOfficeGameModel';

describe('UI V5 — time / obstacle / preset pure', () => {
  it('giờ V5 phân phase đúng, nhãn đồng bộ, 3 stop day/dusk/night', () => {
    expect(TIME_STOPS).toEqual([9, 18, 21]);
    expect(TIME_STOPS.map(timePhase)).toEqual(['day', 'dusk', 'night']);
    expect(TIME_STOPS.map(timeLabel)).toEqual(['Ban ngày', 'Hoàng hôn', 'Ban đêm']);
    expect(timePhase(4)).toBe('night');
    expect(timePhase(6)).toBe('dusk');
    expect(timePhase(19)).toBe('night');
    expect(clockLabel(9)).toBe('09:00');
    expect(clockLabel(18.5)).toBe('18:30');
  });

  it('V5 thêm 3 obstacle, đồ mới không chắn lối đi chính', () => {
    expect(OFFICE_OBSTACLES.length).toBeGreaterThanOrEqual(18);
    for (const spot of [[-7.25, -2.75], [1.65, 3.05], [-6.85, 1.9]] as Position[]) {
      expect(pointBlocked(spot)).toBe(true);
    }
    for (const aisle of [[0, 0], [0, 3], [-6, 0], [6, 0], [-7.2, 3]] as Position[]) {
      expect(pointBlocked(aisle)).toBe(false);
    }
  });

  it('idle zone V5 vẫn đứng được và route tới zone không cắt object', () => {
    expect(IDLE_ZONES.length).toBeGreaterThanOrEqual(9);
    for (const zone of IDLE_ZONES) expect(pointBlocked(zone)).toBe(false);
    for (let t = 0; t < 60; t += 1) {
      for (const phase of [0, 1, 2]) expect(pointBlocked(idleZoneTarget(phase, t))).toBe(false);
    }
    for (const to of [[-5.3, -3.9], [5.9, -3.3], [-1.3, 2.5]] as Position[]) {
      const from: Position = [0, 0];
      const route = findRoute(from, to);
      expect(route[0]).toEqual(from);
      expect(route.at(-1)).toEqual(to);
      for (let i = 1; i < route.length; i += 1) {
        expect(segmentBlocked(route[i - 1]!, route[i]!)).toBe(false);
      }
    }
  });

  it('preset KPI dùng target tuyệt đối, giữ clamp tay/pan khác', () => {
    const src = readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');
    expect(src).toContain("kpi: { pos: [-1.8, 3.8, 3.5] as const, target: [-1.8, 3.35, -4.7] as const }");
    expect(src).toContain('controls.screenSpacePanning = false');
    expect(src).toContain('controls.zoomSpeed = 0.85');
    expect(src).toContain('controls.rotateSpeed = 0.7');
    expect(src).toContain("controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN");
    expect(src).toContain("controls.removeEventListener('change', clampPan)");
  });

  it('setHour manual không bị tick đồng hồ tự động ghi đè', () => {
    const src = readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');
    expect(src).toContain('if (manualHour === null) setEnvHour(new Date().getHours());');
    expect(src).toContain('setManualHour(hour);');
  });
});
