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
    expect(route.length).toBeGreaterThan(2);
    for (let i = 1; i < route.length; i += 1) {
      expect(segmentBlocked(route[i - 1]!, route[i]!)).toBe(false);
    }
    for (const waypoint of route) expect(pointBlocked(waypoint)).toBe(false);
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
      for (let i = 1; i < route.length; i += 1) {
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
    for (let i = 1; i < a.length; i += 1) {
      expect(segmentBlocked(a[i - 1]!, a[i]!, occupied)).toBe(false);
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
