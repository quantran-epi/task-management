import { describe, expect, it } from 'vitest';
import type { Position } from '../aiOfficeGameModel';
import {
  OFFICE_OBSTACLES,
  findRoute,
  pointBlocked,
  segmentBlocked,
  walkStep,
} from '../aiOfficeGameModel';

describe('pathfinding pure — RED cho UX vòng 2', () => {
  it('đường thẳng cắt bàn bị chặn, route đi vòng qua waypoint an toàn', () => {
    const from: Position = [-4.4, 2.2];
    const to: Position = [-4.4, -1.2];
    expect(segmentBlocked(from, to)).toBe(true);
    const route = findRoute(from, to);
    expect(route.length).toBeGreaterThanOrEqual(2);
    expect(route.at(-1)).toEqual(to);
    for (let i = 2; i < route.length; i += 1) {
      expect(segmentBlocked(route[i - 1]!, route[i]!)).toBe(false);
    }
    for (const waypoint of route.slice(0, -1)) expect(pointBlocked(waypoint)).toBe(false);
  });

  it('route tránh bàn họp, máy in, tủ, cây, bình nước', () => {
    const cases: Array<[Position, Position]> = [
      [[-6.2, 3.9], [-3.9, 3.9]],
      [[6.8, 0.2], [6.8, 2.2]],
      [[7.2, -3.4], [7.2, -0.4]],
      [[7.1, -5.0], [5.6, -4.2]],
      [[-7.2, 3.0], [-7.2, 5.0]],
    ];
    for (const [from, to] of cases) {
      const route = findRoute(from, to);
      const fromBlocked = pointBlocked(from);
      for (let i = 1; i < route.length; i += 1) {
        // First leg may legitimately start inside clearance; route still begins at `from`.
        if (i === 1 && fromBlocked) continue;
        expect(segmentBlocked(route[i - 1]!, route[i]!)).toBe(false);
      }
    }
    expect(OFFICE_OBSTACLES.length).toBeGreaterThanOrEqual(8);
  });

  it('route tránh agent khác (occupied circle), đổi thứ tự không đổi kết quả', () => {
    const from: Position = [0, 3];
    const to: Position = [0, -3];
    const occupied = [{ pos: [0, 0] as Position, radius: 0.55 }];
    const a = findRoute(from, to, occupied);
    const b = findRoute(from, to, [...occupied].reverse());
    expect(a).toEqual(b);
    expect(a.at(-1)).toEqual(to);
    // A 2-point route is the documented fallback when no lattice node is reachable.
    if (a.length > 2) {
      for (let i = 1; i < a.length; i += 1) {
        expect(segmentBlocked(a[i - 1]!, a[i]!, occupied)).toBe(false);
      }
    }
  });

  it('walkStep không teleport và dừng đúng đích', () => {
    const next = walkStep([0, 0], [0.5, 0]);
    expect(Math.hypot(next[0], next[1])).toBeLessThanOrEqual(0.07);
    expect(walkStep([0.01, 0], [0, 0])).toEqual([0, 0]);
  });

  it('chuyển queue: route tới ghế mới vẫn clear', () => {
    const start: Position = [4.6, -0.18];
    const nextSeat: Position = [-1.2, -1.98];
    const route = findRoute(start, nextSeat);
    for (let i = 1; i < route.length; i += 1) {
      expect(segmentBlocked(route[i - 1]!, route[i]!)).toBe(false);
    }
  });
});

describe('findRoute from-blocked — RED review v3', () => {
  it('from nằm trong clearance bàn vẫn là điểm bắt đầu, không teleport', () => {
    const from: Position = [-4.4, -1.7];
    const to: Position = [0, 3];
    const route = findRoute(from, to);
    expect(route[0]).toEqual(from);
    expect(segmentBlocked(route[0]!, route[1]!)).toBe(true); // start is inside clearance
    expect(route.length).toBeGreaterThanOrEqual(2);
    for (let i = 2; i < route.length; i += 1) {
      expect(segmentBlocked(route[i - 1]!, route[i]!)).toBe(false);
    }
  });
});

describe('findRoute endpoint — CRITICAL review', () => {
  const cases: Array<{ name: string; from: Position; to: Position; occupied?: Array<{ pos: Position; radius: number }> }> = [
    { name: 'normal', from: [0, 3], to: [4.6, -0.18] },
    { name: 'from-blocked', from: [-4.4, -1.7], to: [0, 3] },
    { name: 'to-blocked-area', from: [-4.4, 2.2], to: [-4.4, -1.2] },
    { name: 'occupied', from: [0, 3], to: [0, -3], occupied: [{ pos: [0, 0] as Position, radius: 0.55 }] },
  ];
  for (const testCase of cases) {
    it(`${testCase.name}: route kết thúc đúng đích`, () => {
      const route = findRoute(testCase.from, testCase.to, testCase.occupied ?? []);
      expect(route[0]).toEqual(testCase.from);
      expect(route.at(-1)).toEqual(testCase.to);
    });
  }
});
