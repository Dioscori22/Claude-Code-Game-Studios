// Vitest: the ball rules in src/game/, run in Node with no browser.
// Checks the plan's milestone 1 gate (page 4): ten repeated full jumps land at consistent
// heights and the ball settles after landing; and the stage table on page 2.
import { describe, expect, it } from 'vitest';
import config from '../../data/config.json';
import { STEP, makeRng, newState, update, setStage, radius, type Input, type State } from '../../src/game/rules';
import { loadTuning, type ConfigJson } from '../../src/game/tuning';
import { buildRoom, surfaceBelow } from '../../src/game/world';

const tuning = loadTuning(config as ConfigJson);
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
    const l = tuning.room.ledges[ledge];
    const s = newState(tuning, stage);
    const r = radius(s, tuning);
    s.pos = [l.x + l.w / 2, r, l.z + l.d + r + 2.5];
    update(s, { ...NONE, z: -1, jumpDown: true, jumpPressed: true }, tuning, room, STEP);
    run(s, { ...NONE, z: -1, jumpDown: true }, FULL_STEPS);
    update(s, { ...NONE, z: -1 }, tuning, room, STEP);
    run(s, { ...NONE, z: -1 }, 120);
    return s.grounded && Math.abs(s.pos[1] - r - l.height) < 1e-3;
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
    const l = tuning.room.ledges[0];
    expect(surfaceBelow(room, l.x + 1, l.z + 1, l.height + 2)).toBe(l.height);
    expect(surfaceBelow(room, l.x + 1, l.z + 1, l.height - 0.5)).toBe(0);
    expect(surfaceBelow(room, l.x + l.w + 1, l.z + 1, 5)).toBe(0);
  });
});

describe('staying in the room', () => {
  it.each([[0, -1], [1, 0], [1, -1]])('a Springer full jump off the rim toward (%d, %d) stays inside the walls', (x, z) => {
    const l = tuning.room.ledges[1];
    const s = newState(tuning, 2);
    const r = radius(s, tuning);
    s.pos = [l.x + l.w / 2, l.height + r, l.z + l.d / 2];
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

