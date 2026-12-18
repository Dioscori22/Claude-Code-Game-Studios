// Vitest: the junk drawer level (plan page 3, milestone 3 on page 4). Walks both routes,
// checks that the biggest ball fits every mandatory path, that each ledge gates the stage it
// should, and that every fall has a way back.
import { describe, expect, it } from 'vitest';
import config from '../../data/config.json';
import { STEP, newState, update, radius, setStage, type Input, type State } from '../../src/game/rules';
import { loadTuning, type ConfigJson } from '../../src/game/tuning';
import { buildRoom } from '../../src/game/world';

const tuning = loadTuning(config as ConfigJson, 'drawer');
const room = buildRoom(tuning);
const NONE: Input = { x: 0, z: 0, jumpDown: false, jumpPressed: false };
const FULL_STEPS = Math.ceil(tuning.fullChargeSeconds / STEP) + 2;
const box = (name: string) => tuning.room.boxes.find(b => b.name === name)!;
const SHELF = box('Eraser shelf'), RIM = box('Drawer rim');

/** Steers the ball toward (x, z) until within 0.3 or out of time. True if it got there. */
function go(s: State, x: number, z: number, steps = 600): boolean {
  for (let i = 0; i < steps; i++) {
    const dx = x - s.pos[0], dz = z - s.pos[2], d = Math.hypot(dx, dz);
    if (d < 0.3) return true;
    update(s, { x: dx / d, z: dz / d, jumpDown: false, jumpPressed: false }, tuning, room, STEP);
  }
  return false;
}
/** Rolls toward +x (or the given direction) while charging, releases at full, keeps pushing. */
function leap(s: State, dirX: number, dirZ: number, after = 120): void {
  update(s, { x: dirX, z: dirZ, jumpDown: true, jumpPressed: true }, tuning, room, STEP);
  for (let i = 0; i < FULL_STEPS; i++) update(s, { x: dirX, z: dirZ, jumpDown: true, jumpPressed: false }, tuning, room, STEP);
  for (let i = 0; i < after; i++) update(s, { x: dirX, z: dirZ, jumpDown: false, jumpPressed: false }, tuning, room, STEP);
}
/** A short charged hop (a third of full) toward a direction, then hands off so it lands. */
function hop(s: State, dirX: number, dirZ: number): void {
  const hold = Math.round(FULL_STEPS / 3);
  update(s, { x: dirX, z: dirZ, jumpDown: true, jumpPressed: true }, tuning, room, STEP);
  for (let i = 0; i < hold; i++) update(s, { x: dirX, z: dirZ, jumpDown: true, jumpPressed: false }, tuning, room, STEP);
  for (let i = 0; i < 6; i++) update(s, { x: dirX, z: dirZ, jumpDown: false, jumpPressed: false }, tuning, room, STEP);
  for (let i = 0; i < 60; i++) update(s, NONE, tuning, room, STEP);
}
const bottom = (s: State) => s.pos[1] - radius(s, tuning);
function at(stage: number, x: number, y: number, z: number): State {
  const s = newState(tuning, stage);
  s.pos = [x, y + radius(s, tuning), z];
  for (let i = 0; i < 5; i++) update(s, NONE, tuning, room, STEP);
  return s;
}

describe('the drawer layout matches the plan', () => {
  it('has 12 loops: 4 in the pencil tray, 5 on the erasers, 3 in the clip pocket', () => {
    expect(tuning.pickups).toHaveLength(12);
    expect(tuning.pickups.filter(p => p.height === 0 && p.z > 4)).toHaveLength(4); // the tray and the lane to it
    expect(tuning.pickups.filter(p => p.height === 0 && p.z < 3)).toHaveLength(3); // the clip pocket
    expect(tuning.pickups.filter(p => p.height > SHELF.h)).toHaveLength(5);
  });

  it('the divider lip is 1.6 and the rim is 2.7 above the shelf', () => {
    expect(SHELF.h).toBeCloseTo(1.6, 6);
    expect(RIM.h - SHELF.h).toBeCloseTo(2.7, 6);
  });
});

describe('each ledge gates the right stage', () => {
  it('Scrapper cannot climb the divider, Hopper can', () => {
    const a = at(0, SHELF.x - 2.5, 0, 6);
    leap(a, 1, 0);
    expect(bottom(a)).toBeLessThan(0.01);
    const b = at(1, SHELF.x - 2.5, 0, 6);
    leap(b, 1, 0);
    expect(bottom(b)).toBeCloseTo(SHELF.h, 2);
  });

  it('Hopper cannot reach the rim from the shelf or from any eraser', () => {
    const s = at(1, RIM.x - 2.5, SHELF.h, 7);
    leap(s, 1, 0);
    expect(bottom(s)).toBeLessThan(RIM.h - 0.5);
    for (const e of tuning.room.boxes.filter(b => b.look === 'eraser')) {
      const t = at(1, e.x + e.w / 2, e.y0 + e.h, e.z + e.d / 2);
      leap(t, 1, 0, 200);
      expect(bottom(t)).toBeLessThan(RIM.h - 0.1);
    }
  });

  it('Springer clears the rim with about 0.7 to spare and rolls onto the desktop to clear', () => {
    const s = at(2, RIM.x - 2.5, SHELF.h, 7);
    leap(s, 1, 0, 0);
    let apex = 0;
    for (let i = 0; i < 240 && !s.cleared; i++) {
      update(s, { ...NONE, x: 1 }, tuning, room, STEP);
      apex = Math.max(apex, bottom(s));
    }
    expect(apex - RIM.h).toBeGreaterThan(0.6);
    expect(s.cleared).toBe(true);
  });
});

describe('both routes', () => {
  it('the main route: a Scrapper winds the 4 tray loops, grows to Hopper and reaches the divider', () => {
    const s = newState(tuning);
    for (const [x, z] of [[1.5, 6], [1.5, 12.8], [10.5, 12.8], [10.5, 8.6], [10.5, 6]]) expect(go(s, x, z)).toBe(true);
    expect(s.bands).toBe(4);
    expect(s.stage).toBe(1);
  });

  it('a Hopper can wind all 5 eraser loops by hopping up from the shelf', () => {
    const s = at(1, tuning.pads[1].x, SHELF.h, tuning.pads[1].z);
    s.bands = 4;
    for (const [i, p] of tuning.pickups.entries()) {
      if (p.height <= SHELF.h) continue;
      const side = p.z < 7 ? 1 : -1; // approach from the open middle of the shelf
      expect(go(s, p.x, p.z + side * 2.2)).toBe(true);
      for (let k = 0; k < 40; k++) update(s, NONE, tuning, room, STEP); // stop on the mark
      hop(s, 0, -side);
      expect(s.taken[i], `loop ${i} at ${s.pos.map(v => v.toFixed(2))}`).toBe(true);
      go(s, p.x, 7);
    }
    expect(s.bands).toBe(9);
    expect(s.stage).toBe(2);
  });

  it('the bonus clip pocket is open at every size', () => {
    for (const stage of [0, 1, 2]) {
      const s = at(stage, tuning.room.start.x, 0, tuning.room.start.z);
      expect(go(s, 6.25, 5)).toBe(true);
      expect(go(s, 6.25, 1.6)).toBe(true);
      expect(go(s, 6.25, 5)).toBe(true);
    }
  });

  it('the biggest ball fits the whole pencil-tray route', () => {
    const s = newState(tuning);
    setStage(s, tuning, 2);
    for (const [x, z] of [[1.5, 6], [1.5, 12.8], [10.5, 12.8], [10.5, 8.6], [10.5, 6]]) expect(go(s, x, z)).toBe(true);
  });
});

describe('every fall has a way back', () => {
  it('falling off the shelf lands on the drawer floor, and a Hopper can climb back', () => {
    const s = at(1, SHELF.x + 1, SHELF.h, 6);
    go(s, SHELF.x - 2, 6);
    for (let i = 0; i < 60; i++) update(s, NONE, tuning, room, STEP);
    expect(bottom(s)).toBeLessThan(0.01);
    go(s, SHELF.x - 2.5, 6);
    leap(s, 1, 0);
    expect(bottom(s)).toBeCloseTo(SHELF.h, 2);
  });

  it('falling off the rim lands on the shelf, and a Springer can jump back', () => {
    const s = at(2, RIM.x + 1, RIM.h, 7);
    go(s, RIM.x - 2.5, 7);
    for (let i = 0; i < 60; i++) update(s, NONE, tuning, room, STEP);
    expect(bottom(s)).toBeCloseTo(SHELF.h, 2);
    go(s, RIM.x - 2.5, 7); // the drop carried it past; come back to the takeoff mark and stop
    for (let i = 0; i < 60; i++) update(s, NONE, tuning, room, STEP);
    leap(s, 1, 0);
    expect(bottom(s)).toBeCloseTo(RIM.h, 2);
  });
});
