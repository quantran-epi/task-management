import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Position } from '../aiOfficeGameModel';
import {
  DESK_CENTERS,
  DESK_ROLES,
  IDLE_ZONES,
  OFFICE_OBSTACLES,
  PAN_BOUNDS,
  clampPanTarget,
  findRoute,
  idleZoneTarget,
  pointBlocked,
  segmentBlocked,
} from '../aiOfficeGameModel';

describe('UI V4 — object / zone / pan pure', () => {
  it('V4 object mới nằm trong obstacle list, không chắn lối đi chính', () => {
    expect(OFFICE_OBSTACLES.length).toBeGreaterThanOrEqual(12);
    // Bàn phụ dời khỏi ghế khách, lối đi giữa 5 bàn vẫn thông.
    expect(pointBlocked([-3.1, 3.72])).toBe(true);
    expect(pointBlocked([-4.4, 4.75])).toBe(true);
    expect(pointBlocked([-2.2, 4.82])).toBe(true);
    for (const aisle of [[0, 0], [0, 3], [-6, 0], [6, 0]] as Position[]) {
      expect(pointBlocked(aisle)).toBe(false);
    }
  });

  it('mọi idle zone V4 đều đứng được, tránh bàn/ghế/máy in/bể cá', () => {
    expect(IDLE_ZONES.length).toBeGreaterThanOrEqual(9);
    for (const zone of IDLE_ZONES) expect(pointBlocked(zone)).toBe(false);
    for (let t = 0; t < 60; t += 1) {
      expect(pointBlocked(idleZoneTarget(0.37, t))).toBe(false);
    }
  });

  it('route tới zone V4 mới không cắt object', () => {
    for (const to of [[-1.7, 3.35], [5.6, 2.9]] as Position[]) {
      const from: Position = [0, 3];
      const route = findRoute(from, to);
      expect(route[0]).toEqual(from);
      expect(route.at(-1)).toEqual(to);
      for (let i = 1; i < route.length; i += 1) {
        expect(segmentBlocked(route[i - 1]!, route[i]!)).toBe(false);
      }
    }
  });

  it('bể cá V4 là obstacle: route đi vòng, không cắt qua kính', () => {
    expect(pointBlocked([6.9, -1.0])).toBe(true);
    const from: Position = [6.9, 0], to: Position = [6, -3];
    expect(pointBlocked(to)).toBe(false);
    expect(segmentBlocked(from, to)).toBe(true);
    const route = findRoute(from, to);
    expect(route[0]).toEqual(from);
    expect(route.at(-1)).toEqual(to);
    expect(route.length).toBeGreaterThan(2);
    for (let i = 1; i < route.length; i += 1) {
      expect(segmentBlocked(route[i - 1]!, route[i]!)).toBe(false);
    }
  });

  it('pan clamp giữ target trong bounds, service presets/focus dùng chung hàm', () => {
    expect(PAN_BOUNDS.x).toEqual([-7.2, 7.2]);
    expect(PAN_BOUNDS.z).toEqual([-4.8, 4.8]);
    expect(clampPanTarget(99, -99)).toEqual([7.2, -4.8]);
    expect(clampPanTarget(-99, 99)).toEqual([-7.2, 4.8]);
    expect(clampPanTarget(0.4, 1.2)).toEqual([0.4, 1.2]);
  });

  it('R6F: 10 bàn có role riêng, DESK_CENTERS khớp DESK_ROLES', () => {
    expect(DESK_ROLES).toHaveLength(10);
    expect(DESK_ROLES[0]).toBe('leader');
    expect(DESK_CENTERS).toHaveLength(10);
    expect(DESK_CENTERS.length).toBe(DESK_ROLES.length);
  });

  it('R6F: scene dùng bench 1.08×0.78, director 3.35×1.45 và pose đo Box3(torso)', () => {
    const src = readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');
    expect(src).toContain('roundedGeo(1.08, 0.13, 0.78');
    expect(src).toContain('roundedGeo(3.35, 0.16, 1.45');
    expect(src).toContain('const TORSO_HALF = 0.55');
    expect(src).toContain('const lift = seatTopY - (1.02 - TORSO_HALF)');
    expect(src).toContain('new THREE.Box3().setFromObject(runtime.torso).min.y');
    expect(src).toContain("layoutBadges(stage.clientHeight)");
  });

  it('dispose gỡ listener clampPan, không giữ controls/camera cũ qua mount/unmount', () => {
    const src = readFileSync('src/components/ai/AIOfficeGame.tsx', 'utf8');
    expect(src).toContain("controls.addEventListener('change', clampPan)");
    const dispose = src.slice(src.indexOf('dispose() {'), src.indexOf('apiRef.current = api'));
    expect(dispose).toContain("controls.removeEventListener('change', clampPan)");
  });
});
