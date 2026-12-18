// Vitest: the ball rules in src/game/, run in Node with no browser.
// Checks the plan's milestone 1 gate (page 4): ten repeated full jumps land at consistent
// heights and the ball settles after landing; and the stage table on page 2.
import { describe, expect, it } from 'vitest';
import config from '../../data/config.json';
import { STEP, makeRng, newState, update, setStage, radius, recover, restart, stageForBands, type Input, type State } from '../../src/game/rules';
import { loadTuning, type ConfigJson } from '../../src/game/tuning';
import { buildRoom, surfaceBelow } from '../../src/game/world';

// The movement test room (?level=test): two ledges, 1.6 and 2.7. The drawer has its own file.
const tuning = loadTuning(config as ConfigJson, 'test');
const room = buildRoom(tuning);
const NONE: Input = { x: 0, z: 0, jumpDown: false, jumpPressed: false };
const FULL_STEPS = Math.ceil(tuning.fullChargeSeconds / STEP) + 2;

function run(s: State, input: Input, steps: number): void {
  for (let i = 0; i < steps; i++) update(s, input, tuning, room, STEP);
}
/** Holds Space for n steps, lets go, then waits until the apex is recorded. */
function jump(s: State, holdSteps: number): number {
  const before = s.jumps;
  update(s, { ...NONE, jumpDown: true, jumpPressed: true }, tuning, room, STEP);
  run(s, { ...NONE, jumpDown: true }, holdSteps - 1);
  update(s, NONE, tuning, room, STEP);
  expect(s.jumps).toBe(before + 1);
  for (let i = 0; i < 600 && s.rising; i++) update(s, NONE, tuning, room, STEP);
  return s.lastRise;
}
function settle(s: State): number {
  let steps = 0;
  while (!(s.grounded && s.vel[1] === 0 && Math.abs(s.vel[0]) < 1e-9) && steps < 600) { update(s, NONE, tuning, room, STEP); steps++; }
  return steps;
}

describe('makeRng', () => {
  it('repeats the same numbers for the same seed', () => {
    const a = makeRng(7), b = makeRng(7);
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
  });
});

describe('the charged jump', () => {
  it.each(tuning.stages.map((st, i) => [st.name, i, st.maxRise] as const))(
    'a full charge as %s rises to the stage max rise', (_name, i, maxRise) => {
      const s = newState(tuning, i);
      expect(jump(s, FULL_STEPS)).toBeCloseTo(maxRise, 2);
    });

  it('a tap gives a short hop, well under a full jump', () => {
    const s = newState(tuning);
    const hop = jump(s, 2);
    const max = tuning.stages[0].maxRise;
    expect(hop).toBeGreaterThan(max * tuning.hopFraction - 0.01);
    expect(hop).toBeLessThan(max * 0.5);
  });

  it('charge grows with hold time and stops growing at full', () => {
    const half = jump(newState(tuning), Math.round(tuning.fullChargeSeconds / 2 / STEP));
    const full = jump(newState(tuning), FULL_STEPS);
    const longer = jump(newState(tuning), FULL_STEPS * 3);
    expect(half).toBeGreaterThan(jump(newState(tuning), 2));
    expect(half).toBeLessThan(full);
    expect(longer).toBeCloseTo(full, 6);
  });

  it('ten repeated full jumps rise to the same height, settling between each', () => {
    const s = newState(tuning);
    const rises: number[] = [];
    for (let i = 0; i < 10; i++) {
      rises.push(jump(s, FULL_STEPS));
      settle(s);
    }
    const spread = Math.max(...rises) - Math.min(...rises);
    expect(spread).toBeLessThan(0.005);
  });

  it('the ball settles within a second of landing a full jump', () => {
    const s = newState(tuning, 2); // the biggest drop
    jump(s, FULL_STEPS);
    for (let i = 0; i < 600 && !s.grounded; i++) update(s, NONE, tuning, room, STEP);
    const steps = settle(s);
    expect(steps * STEP).toBeLessThan(1);
    expect(s.pos[1]).toBeCloseTo(radius(s, tuning), 3);
  });

  it('tap-to-charge: one press squashes, the next releases', () => {
    const s = newState(tuning);
    s.tapMode = true;
    update(s, { ...NONE, jumpPressed: true, jumpDown: true }, tuning, room, STEP);
    run(s, NONE, FULL_STEPS);
    expect(s.jump).toBe('charging');
    update(s, { ...NONE, jumpPressed: true, jumpDown: true }, tuning, room, STEP);
    expect(s.jumps).toBe(1);
    for (let i = 0; i < 600 && s.rising; i++) update(s, NONE, tuning, room, STEP);
    expect(s.lastRise).toBeCloseTo(tuning.stages[0].maxRise, 2);
  });
});

describe('rolling', () => {
  it('reaches max speed and no faster', () => {
    const s = newState(tuning);
    run(s, { ...NONE, x: 1 }, 30);
    expect(Math.hypot(s.vel[0], s.vel[2])).toBeCloseTo(tuning.maxSpeed, 6);
  });

  it('a diagonal push is no faster than a straight one', () => {
    const s = newState(tuning);
    run(s, { ...NONE, x: 1, z: -1 }, 30);
    expect(Math.hypot(s.vel[0], s.vel[2])).toBeCloseTo(tuning.maxSpeed, 6);
  });

  it('stops by itself after the key is let go', () => {
    const s = newState(tuning);
    run(s, { ...NONE, x: 1 }, 30);
    run(s, NONE, 60);
    expect(s.vel[0]).toBe(0);
  });

  it('the walls keep the ball in the room', () => {
    const s = newState(tuning);
    run(s, { ...NONE, x: -1, z: 1 }, 600);
    const r = radius(s, tuning);
    expect(s.pos[0]).toBeGreaterThanOrEqual(r - 1e-6);
    expect(s.pos[2]).toBeLessThanOrEqual(tuning.room.depth - r + 1e-6);
  });
});

describe('the two ledges', () => {
  /** Puts the ball 2.5 units in front of a ledge, rolls at it while charging, releases at full. */
  function tryLedge(stage: number, ledge: number): boolean {
    const l = tuning.room.boxes[ledge];
    const s = newState(tuning, stage);
    const r = radius(s, tuning);
    s.pos = [l.x + l.w / 2, r, l.z + l.d + r + 2.5];
    update(s, { ...NONE, z: -1, jumpDown: true, jumpPressed: true }, tuning, room, STEP);
    run(s, { ...NONE, z: -1, jumpDown: true }, FULL_STEPS);
    update(s, { ...NONE, z: -1 }, tuning, room, STEP);
    run(s, { ...NONE, z: -1 }, 120);
    return s.grounded && Math.abs(s.pos[1] - r - l.h) < 1e-3;
  }

  it('Scrapper cannot climb the 1.6 lip; Hopper and Springer can', () => {
    expect(tryLedge(0, 0)).toBe(false);
    expect(tryLedge(1, 0)).toBe(true);
    expect(tryLedge(2, 0)).toBe(true);
  });

  it('only Springer clears the 2.7 rim', () => {
    expect(tryLedge(0, 1)).toBe(false);
    expect(tryLedge(1, 1)).toBe(false);
    expect(tryLedge(2, 1)).toBe(true);
  });
});

describe('stages and the shadow', () => {
  it('growing a stage keeps the ball out of the floor', () => {
    const s = newState(tuning);
    setStage(s, tuning, 2);
    run(s, NONE, 60);
    expect(s.pos[1]).toBeCloseTo(radius(s, tuning), 3);
  });

  it('the shadow lands on the ledge top when the ball is over it', () => {
    const l = tuning.room.boxes[0];
    expect(surfaceBelow(room, l.x + 1, l.z + 1, l.h + 2)).toBe(l.h);
    expect(surfaceBelow(room, l.x + 1, l.z + 1, l.h - 0.5)).toBe(0);
    expect(surfaceBelow(room, l.x + l.w + 1, l.z + 1, 5)).toBe(0);
  });
});

describe('staying in the room', () => {
  it.each([[0, -1], [1, 0], [1, -1]])('a Springer full jump off the rim toward (%d, %d) stays inside the walls', (x, z) => {
    const l = tuning.room.boxes[1];
    const s = newState(tuning, 2);
    const r = radius(s, tuning);
    s.pos = [l.x + l.w / 2, l.h + r, l.z + l.d / 2];
    update(s, { x, z, jumpDown: true, jumpPressed: true }, tuning, room, STEP);
    run(s, { x, z, jumpDown: true }, FULL_STEPS);
    run(s, { x, z, jumpDown: false, jumpPressed: false }, 240);
    expect(s.pos[0]).toBeLessThanOrEqual(tuning.room.width - r + 1e-6);
    expect(s.pos[2]).toBeGreaterThanOrEqual(r - 1e-6);
    expect(s.pos[1]).toBeGreaterThan(0);
  });

  it('a ball that somehow falls out of the world comes back to the start', () => {
    const s = newState(tuning, 1);
    s.pos = [-5, 2, -5];
    run(s, NONE, 240);
    expect(s.pos[0]).toBeCloseTo(tuning.room.start.x, 6);
    expect(s.pos[2]).toBeCloseTo(tuning.room.start.z, 6);
    expect(s.stage).toBe(1);
  });
});

describe('growth', () => {
  /** Puts the ball on a pickup's spot and runs one step, as if it rolled into it. */
  function touch(s: State, i: number): void {
    const p = tuning.pickups[i];
    s.pos = [p.x, p.height + radius(s, tuning), p.z];
    s.vel = [0, 0, 0];
    update(s, NONE, tuning, room, STEP);
  }
  const agree = (s: State) => {
    expect(s.taken.filter(Boolean).length).toBe(s.bands);
    expect(s.stage).toBe(stageForBands(s.bands, tuning));
    expect(radius(s, tuning)).toBe(tuning.stages[s.stage].diameter / 2);
  };

  it('the room holds 12 loops, enough to reach the last stage', () => {
    expect(tuning.pickups).toHaveLength(12);
    expect(stageForBands(tuning.pickups.length, tuning)).toBe(tuning.stages.length - 1);
  });

  it('the band count picks the stage at the plan thresholds and only there', () => {
    expect([0, 3, 4, 8, 9, 12].map(n => stageForBands(n, tuning))).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('each loop counts once, and the ball grows at 4 and at 9 bands', () => {
    const s = newState(tuning);
    const sizes: number[] = [];
    for (let i = 0; i < 12; i++) {
      touch(s, i);
      touch(s, i); // touching a taken spot again adds nothing
      sizes.push(radius(s, tuning) * 2);
      agree(s);
    }
    expect(s.bands).toBe(12);
    expect(sizes).toEqual([1, 1, 1, 1.3, 1.3, 1.3, 1.3, 1.3, 1.6, 1.6, 1.6, 1.6]);
  });

  it('a grow event fires exactly at each threshold', () => {
    const s = newState(tuning);
    const grows: number[] = [];
    for (let i = 0; i < 12; i++) { touch(s, i); for (const e of s.events) if (e.type === 'grow') grows.push(s.bands); }
    expect(grows).toEqual([4, 9]);
  });

  it('a full jump after each threshold reaches the new stage rise', () => {
    const s = newState(tuning);
    for (const [upTo, rise] of [[4, 2.1], [9, 3.4]] as const) {
      while (s.bands < upTo) touch(s, s.taken.indexOf(false));
      recover(s, tuning);
      run(s, NONE, 5);
      expect(jump(s, FULL_STEPS)).toBeCloseTo(rise, 2);
      settle(s);
      agree(s);
    }
  });
});

describe('protecting the run', () => {
  it('R returns to the last safe pad stood on, with bands kept and taken loops still gone', () => {
    const s = newState(tuning, 1);
    const lip = tuning.pads[1];
    s.pos = [lip.x, lip.height + radius(s, tuning), lip.z];
    run(s, NONE, 5);
    expect(s.pad).toBe(1);
    s.taken[0] = true; s.bands = 5;
    s.pos = [8, 5, 8]; // fell off somewhere
    recover(s, tuning);
    expect(s.pos[0]).toBe(lip.x);
    expect(s.pos[2]).toBe(lip.z);
    expect(s.pos[1]).toBeCloseTo(lip.height + radius(s, tuning), 6);
    expect(s.bands).toBe(5);
    expect(s.taken[0]).toBe(true);
  });

  it('the full restart restores all 12 loops and the smallest size', () => {
    const s = newState(tuning, 2);
    s.taken = s.taken.map(() => true); s.bands = 12; s.pad = 2;
    restart(s, tuning);
    expect(s.taken.every(t => !t)).toBe(true);
    expect([s.bands, s.stage, s.pad]).toEqual([0, 0, 0]);
  });

  it('growing beside a wall never leaves the ball stuck in it', () => {
    const r0 = tuning.stages[0].diameter / 2;
    // A room copy whose only loop sits right against the left wall.
    const t = { ...tuning, pickups: [{ x: r0, z: 6, height: 0 }] };
    const s = newState(t);
    s.pos = [r0, r0, 6];
    s.bands = 8;
    update(s, NONE, t, room, STEP);
    for (let i = 0; i < 60; i++) update(s, NONE, t, room, STEP);
    expect(s.stage).toBe(2);
    expect(s.pos[0]).toBeGreaterThanOrEqual(radius(s, t) - 1e-6);
    expect(s.grounded).toBe(true);
  });
});

