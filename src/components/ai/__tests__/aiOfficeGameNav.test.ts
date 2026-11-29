import { describe, expect, it } from 'vitest';
import type { Position } from '../aiOfficeGameModel';
import {
  OFFICE_OBSTACLES,
  findRoute,
  safeDestination,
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
    expect(route.at(-1)).toEqual(safeDestination(from, to));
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
    const goal = safeDestination(from, to, occupied);
    expect(a.at(-1)).toEqual(goal);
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
      expect(route.at(-1)).toEqual(safeDestination(testCase.from, testCase.to, testCase.occupied ?? []));
    });
  }
});

describe('navigation perf guard', () => {
  it('static graph nhỏ và adjacency được cache sẵn', async () => {
    const { navGraphStats } = await import('../aiOfficeGameModel');
    const stats = navGraphStats();
    // V5 thêm 3 obstacle rim; graph vẫn nhỏ hơn 280 node (ad-hoc lattice, không GPGPU).
    expect(stats.nodes).toBeLessThan(280);
    expect(stats.cachedEdges).toBe(stats.nodes * stats.nodes);
  });
});

describe('blocked destination — review v4', () => {
  const cases: Array<{ from: Position; to: Position; occupied?: Array<{ pos: Position; radius: number }> }> = [
    { from: [0, 3], to: [-5.1, 4.05] },
    { from: [0, 3], to: [6.85, 1.15] },
    { from: [0, 3], to: [0, -3], occupied: [{ pos: [0, 0] as Position, radius: 0.55 }] },
  ];
  for (const testCase of cases) {
    it('không cắt qua vật cản khi đích bị chặn', () => {
      const route = findRoute(testCase.from, testCase.to, testCase.occupied ?? []);
      const goal = safeDestination(testCase.from, testCase.to, testCase.occupied ?? []);
      expect(route[0]).toEqual(testCase.from);
      expect(route.at(-1)).toEqual(goal);
      for (let i = 1; i < route.length; i += 1) {
        expect(segmentBlocked(route[i - 1]!, route[i]!, testCase.occupied ?? [])).toBe(false);
      }
    });
  }
});

describe('không đi tại chỗ + idle zones', () => {
  it('mỗi tick tiến theo path, không infinite loop', async () => {
    const { advanceAlongPath } = await import('../aiOfficeGameModel');
    for (const [from, to] of [[[0, 3], [4.6, -0.18]], [[4.6, -0.18], [-1.2, -1.98]]] as Array<[Position, Position]>) {
      const route = findRoute(from, to);
      let pos: Position = from, index = 1, ticks = 0;
      while (ticks < 3000) {
        const next = advanceAlongPath(pos, route, index);
        pos = next.pos; index = next.index; ticks += 1;
        if (next.done) break;
      }
      expect(ticks).toBeLessThan(3000);
      expect(Math.hypot(pos[0] - to[0], pos[1] - to[1])).toBeLessThan(0.2);
    }
  });

  it('idle zones đa dạng, không ngoài phòng/không xuyên đồ', async () => {
    const { idleZoneTarget, IDLE_ZONES } = await import('../aiOfficeGameModel');
    expect(IDLE_ZONES.length).toBeGreaterThanOrEqual(6);
    const targets = new Set<string>();
    for (let time = 0; time < 60; time += 1) {
      const target = idleZoneTarget(0.37, time);
      targets.add(target.map((v) => v.toFixed(1)).join(','));
      expect(Math.abs(target[0])).toBeLessThanOrEqual(7.6);
      expect(Math.abs(target[1])).toBeLessThanOrEqual(5.2);
      expect(pointBlocked(target)).toBe(false);
    }
    expect(targets.size).toBeGreaterThan(5);
  });
});

describe('review v5', () => {
  it('occupied vẫn dùng cache static, không recompute toàn bộ', () => {
    const t = performance.now();
    for (let i = 0; i < 5; i += 1) findRoute([0, 3], [4.6, -0.18], [{ pos: [3, 0] as Position, radius: 0.5 }]);
    const avg = (performance.now() - t) / 5;
    expect(avg).toBeLessThan(260);
  });

  it('safeDestination tiến gần đích thay vì đứng tại chỗ', async () => {
    const { safeDestination } = await import('../aiOfficeGameModel');
    const from: Position = [0, 3], to: Position = [-4.4, -1.2];
    const goal = safeDestination(from, to);
    expect(Math.hypot(goal[0] - to[0], goal[1] - to[1]))
      .toBeLessThan(Math.hypot(from[0] - to[0], from[1] - to[1]));
    expect(goal).not.toEqual(from);
  });
});

describe('cache invalidation occupied giữa segment — CRITICAL', () => {
  const repos: Array<{ from: Position; to: Position; occ: Array<{ pos: Position; radius: number }> }> = [
    { from: [-6, 4], to: [6, 4], occ: [{ pos: [0, 4] as Position, radius: 0.6 }] },
    { from: [-7.4, -4.9], to: [7.4, 4.9], occ: [{ pos: [-6.5, -1] as Position, radius: 0.38 }] },
    { from: [-7.4, -4.9], to: [7.4, 4.9], occ: [{ pos: [-6.5, -0.5] as Position, radius: 0.38 }] },
  ];
  for (const repro of repos) {
    it('mọi segment tránh agent đứng giữa đường', () => {
      const route = findRoute(repro.from, repro.to, repro.occ);
      expect(route[0]).toEqual(repro.from);
      expect(route.at(-1)).toEqual(repro.to);
      for (let i = 1; i < route.length; i += 1) {
        const a = route[i - 1]!;
        const b = route[i]!;
        // A start already inside static clearance must leave the obstacle on leg 1.
        // That leg still has to clear occupied agents; every later leg clears everything.
        if (i === 1 && pointBlocked(a, [])) {
          const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.08));
          for (let s = 1; s <= steps; s += 1) {
            const t = s / steps;
            const p: Position = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            for (const agent of repro.occ) {
              expect(Math.hypot(p[0] - agent.pos[0], p[1] - agent.pos[1]))
                .toBeGreaterThanOrEqual(agent.radius + 0.32);
            }
          }
          continue;
        }
        expect(segmentBlocked(a, b, repro.occ)).toBe(false);
      }
    });
  }

  it('from ngoài clearance: mọi segment clear tuyệt đối', () => {
    const from: Position = [-6.85, 3.15];
    const to: Position = [6, 4];
    const occ = [{ pos: [0, 4] as Position, radius: 0.6 }];
    expect(pointBlocked(from)).toBe(false);
    const route = findRoute(from, to, occ);
    for (let i = 1; i < route.length; i += 1) {
      expect(segmentBlocked(route[i - 1]!, route[i]!, occ)).toBe(false);
    }
  });

  it('both-blocked vẫn có điểm thoát không trùng from', () => {
    const from: Position = [-4.4, -1.7], to: Position = [2, -3.2];
    const goal = safeDestination(from, to);
    expect(goal).not.toEqual(from);
    expect(pointBlocked(goal)).toBe(false);
  });
});
