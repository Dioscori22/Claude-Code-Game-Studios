// The ball's rules: rolling, the charged jump, landing and bounce. Plain TypeScript with no
// browser in it, so Vitest runs it in Node (tests/unit/). Everything on the page is in main.ts.
//
// Implements the Band Together predevelopment plan, page 2 ("Roll, compress and release",
// "How the ball grows", "Starting values for the test room", "Make each landing readable",
// "Protect the run"), milestones 1 and 2 on page 4.
//
// Growth: each pickup adds one band. Size and jump change only when the count crosses a
// stage's min_bands (4 and 9), never in between. R returns to the last safe pad with the
// bands kept and the picked-up loops still gone; a full restart puts all 12 back.
//
// Jump states (explicit transitions, read once per step):
//
//   idle      --jump held, on ground (or within coyote time)-->      charging
//   charging  --jump let go, on ground (or within coyote time)-->    idle, jump fires
//   charging  --jump let go, in the air-->                           idle, release buffered
//   idle      --touches ground with a buffered release still fresh--> idle, jump fires
//   charging  --stage changed or reset-->                            idle
//
// While charging in the air (a small rebound, a roll off an edge past coyote time) the
// charge is kept but does not grow.

import type { Stage, Tuning } from './tuning';
import { type Box } from './world';

/** Simulation step in seconds: motion is per second, never per frame. */
export const STEP = 1 / 60;

/**
 * A seeded random number generator (mulberry32). Every gameplay random call
 * reads one of these, never Math.random, so a replay repeats exactly.
 */
export function makeRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The ball and everything the rules track between steps. window.game.state reports it. */
export interface State {
  /** Seconds of play. */
  t: number;
  /** Index into tuning.stages; follows bands (see stageForBands). */
  stage: number;
  /** Bands wound on so far. */
  bands: number;
  /** Which of tuning.pickups are picked up (gone until a full restart). */
  taken: boolean[];
  /** Index into tuning.pads of the last safe pad the ball stood on. */
  pad: number;
  /** True once the ball stands in the level's clear zone (the desktop). */
  cleared: boolean;
  /** Seconds the run took, frozen at the clear. */
  runTime: number;
  /** R presses and falls out of the world this run (the plan's playtest log asks for them). */
  resets: number;
  /** Ball centre. */
  pos: [number, number, number];
  vel: [number, number, number];
  /** Touching a ground surface (normal pointing mostly up) this step. */
  grounded: boolean;
  /** Seconds since the ball last touched ground; 0 while grounded. */
  airTime: number;
  /** The jump state machine (see the table at the top of this file). */
  jump: 'idle' | 'charging';
  /** Seconds the jump has been charged on the ground. */
  chargeTime: number;
  /** Seconds left on a release made in the air; > 0 fires the jump at touchdown. */
  buffered: number;
  /** The charge (0..1) a buffered release carries. */
  bufferedCharge: number;
  /** Tap-to-charge mode: one press starts the squash, the next press releases it. */
  tapMode: boolean;
  /** In tap mode, whether the squash is "held" by the toggle. */
  toggleHeld: boolean;
  /** Height of the ball's bottom at the last takeoff, and the highest it has reached since. */
  takeoffBottom: number;
  apexBottom: number;
  /** True from takeoff until the apex is recorded. */
  rising: boolean;
  /** Rise of the last jump (apex bottom minus takeoff bottom), or -1 before the first. */
  lastRise: number;
  /** Charge (0..1) of the last jump. */
  lastCharge: number;
  /** Jumps since the start. */
  jumps: number;
  /** Events of this step, for sound and squash: emptied at the start of each step. */
  events: Array<
    | { type: 'jump'; charge: number } | { type: 'land'; speed: number } | { type: 'apex'; rise: number }
    | { type: 'respawn' } | { type: 'pickup'; index: number; bands: number } | { type: 'grow'; stage: number }
    | { type: 'clear' }
  >;
}

/** Which way the player is pushing (camera-relative: x right, z toward the camera) and Space. */
export interface Input {
  x: number;
  z: number;
  /** Space is down this step. */
  jumpDown: boolean;
  /** Space went down this step (used by tap-to-charge). */
  jumpPressed: boolean;
}

/** The current stage's row. */
export function stageOf(s: State, t: Tuning): Stage {
  return t.stages[s.stage];
}

/** The ball's radius at the current stage. */
export function radius(s: State, t: Tuning): number {
  return stageOf(s, t).diameter / 2;
}

/** Charge 0..1 from seconds held: linear, full at fullChargeSeconds. */
export function chargeOf(seconds: number, t: Tuning): number {
  return Math.min(1, Math.max(0, seconds / t.fullChargeSeconds));
}

/** Target rise for a charge: hopFraction of the max at a tap, the stage's maxRise at full. */
export function riseFor(charge: number, stage: Stage, t: Tuning): number {
  return stage.maxRise * (t.hopFraction + (1 - t.hopFraction) * charge);
}

/** Launch speed that reaches a rise under gravity: v = sqrt(2 g h). */
export function launchSpeed(rise: number, t: Tuning): number {
  return Math.sqrt(2 * t.gravity * rise);
}

/** The stage for a band count: the last stage whose minBands the count has reached. */
export function stageForBands(bands: number, t: Tuning): number {
  let stage = 0;
  t.stages.forEach((st, i) => { if (bands >= st.minBands) stage = i; });
  return stage;
}

/**
 * A new run: the ball resting on the start mark with every loop in place. `stage` starts
 * the ball at a bigger size with that stage's band count (for tests).
 */
export function newState(t: Tuning, stage = 0): State {
  const r = t.stages[stage].diameter / 2;
  return {
    t: 0, stage, bands: t.stages[stage].minBands, taken: t.pickups.map(() => false), pad: 0,
    cleared: false, runTime: 0, resets: 0,
    pos: [t.room.start.x, r, t.room.start.z], vel: [0, 0, 0],
    grounded: true, airTime: 0,
    jump: 'idle', chargeTime: 0, buffered: 0, bufferedCharge: 0,
    tapMode: false, toggleHeld: false,
    takeoffBottom: 0, apexBottom: 0, rising: false, lastRise: -1, lastCharge: 0, jumps: 0,
    events: [],
  };
}

/** R: back to the last safe pad, bands kept, picked-up loops still gone. */
export function recover(s: State, t: Tuning): void {
  const pad = t.pads[s.pad] ?? t.pads[0];
  const keep = {
    stage: s.stage, bands: s.bands, taken: s.taken, pad: s.pad,
    cleared: s.cleared, runTime: s.runTime, resets: s.resets + 1,
    tapMode: s.tapMode, lastRise: s.lastRise, lastCharge: s.lastCharge, jumps: s.jumps, t: s.t,
  };
  Object.assign(s, newState(t, keep.stage), keep);
  s.pos = [pad.x, pad.height + radius(s, t), pad.z];
}

/** The full restart: a new run with all loops back, keeping only the tap-to-charge setting. */
export function restart(s: State, t: Tuning): void {
  const tapMode = s.tapMode;
  Object.assign(s, newState(t), { tapMode });
}

/** Changes size stage. Pickups call it at the thresholds; tests call it directly. */
export function setStage(s: State, t: Tuning, stage: number): void {
  if (stage === s.stage || stage < 0 || stage >= t.stages.length) return;
  const grow = t.stages[stage].diameter / 2 - radius(s, t);
  s.stage = stage;
  s.pos[1] += Math.max(0, grow); // grow upward, never into the floor
  s.jump = 'idle'; s.chargeTime = 0; s.toggleHeld = false; s.buffered = 0;
}

/** The charge (0..1) shown by the ring and squash. */
export function charge(s: State, t: Tuning): number {
  return s.jump === 'charging' ? chargeOf(s.chargeTime, t) : 0;
}

function fire(s: State, t: Tuning, c: number): void {
  const r = radius(s, t);
  s.vel[1] = launchSpeed(riseFor(c, stageOf(s, t), t), t);
  s.grounded = false;
  s.airTime = t.coyoteSeconds + 1; // no second jump off the same coyote window
  s.takeoffBottom = s.pos[1] - r;
  s.apexBottom = s.takeoffBottom;
  s.rising = true;
  s.lastCharge = c;
  s.jumps++;
  s.events.push({ type: 'jump', charge: c });
}

/** One step of play. boxes is the room from buildRoom(). */
export function update(s: State, input: Input, t: Tuning, boxes: Box[], dt: number): void {
  s.t += dt;
  s.events = [];
  const r = radius(s, t);
  const canJump = s.grounded || s.airTime <= t.coyoteSeconds;

  // ---- Jump state machine --------------------------------------------------------------
  if (s.tapMode && input.jumpPressed) s.toggleHeld = !s.toggleHeld;
  const held = s.tapMode ? s.toggleHeld : input.jumpDown;
  if (s.jump === 'idle' && held && canJump) {
    s.jump = 'charging'; s.chargeTime = 0;
  } else if (s.jump === 'charging' && held) {
    if (s.grounded) s.chargeTime += dt;
  } else if (s.jump === 'charging' && !held) {
    const c = chargeOf(s.chargeTime, t);
    s.jump = 'idle'; s.chargeTime = 0;
    if (canJump) fire(s, t, c);
    else { s.buffered = t.bufferSeconds; s.bufferedCharge = c; }
  }
  if (s.buffered > 0) s.buffered = Math.max(0, s.buffered - dt);

  // ---- Rolling: accelerate toward the pushed direction, capped speed -----------------
  let ix = input.x, iz = input.z;
  const len = Math.hypot(ix, iz);
  if (len > 1) { ix /= len; iz /= len; }
  const top = t.maxSpeed * (s.jump === 'charging' && s.grounded ? t.chargeMoveFactor : 1);
  const accel = s.grounded ? t.accel : t.accel * t.airControl;
  const tx = ix * top, tz = iz * top;
  const pushing = len > 0;
  const rate = pushing ? accel : (s.grounded ? t.brake : 0);
  const dx = tx - s.vel[0], dz = tz - s.vel[2];
  const dl = Math.hypot(dx, dz), stepMax = rate * dt;
  if (dl > 0 && (pushing || s.grounded)) {
    const k = dl <= stepMax ? 1 : stepMax / dl;
    s.vel[0] += dx * k; s.vel[2] += dz * k;
  }

  // ---- Gravity: exact for constant acceleration, so the apex matches v^2 / 2g ----------
  const g = t.gravity;
  s.pos[0] += s.vel[0] * dt;
  s.pos[1] += s.vel[1] * dt - 0.5 * g * dt * dt;
  s.pos[2] += s.vel[2] * dt;
  s.vel[1] -= g * dt;

  // ---- Collide with every box; a mostly-up normal counts as ground ------------------
  const wasGrounded = s.grounded;
  s.grounded = false;
  let landSpeed = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (const b of boxes) {
      const hit = contact(s.pos, r, b);
      if (!hit) continue;
      const [nx, ny, nz, pen] = hit;
      s.pos[0] += nx * pen; s.pos[1] += ny * pen; s.pos[2] += nz * pen;
      const vn = s.vel[0] * nx + s.vel[1] * ny + s.vel[2] * nz;
      const ground = ny > 0.7;
      if (ground) s.grounded = true;
      if (vn >= 0) continue;
      let e: number;
      if (ground) {
        landSpeed = Math.max(landSpeed, -vn);
        e = -vn > t.minBounceSpeed ? t.floorRestitution : 0;
      } else {
        e = t.wallRestitution;
      }
      const j = (1 + e) * vn;
      s.vel[0] -= j * nx; s.vel[1] -= j * ny; s.vel[2] -= j * nz;
    }
  }
  if (s.grounded) {
    if (!wasGrounded && landSpeed > 0) s.events.push({ type: 'land', speed: landSpeed });
    s.airTime = 0;
    if (s.buffered > 0 && s.jump === 'idle') { const c = s.bufferedCharge; s.buffered = 0; fire(s, t, c); }
  } else {
    s.airTime += dt;
  }

  // ---- Fell out of the world: back to the last safe pad, bands kept -----------------
  if (s.pos[1] < t.room.fallLimit) {
    recover(s, t);
    s.events = [{ type: 'respawn' }];
    return;
  }

  // ---- Pickups: touching a loop winds it on; a threshold grows the ball -------------
  for (let i = 0; i < t.pickups.length; i++) {
    if (s.taken[i]) continue;
    const p = t.pickups[i];
    const dx = s.pos[0] - p.x, dy = s.pos[1] - (p.height + t.pickupHover), dz = s.pos[2] - p.z;
    const reach = radius(s, t) + t.pickupRadius;
    if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
    s.taken[i] = true;
    s.bands++;
    s.events.push({ type: 'pickup', index: i, bands: s.bands });
    const next = stageForBands(s.bands, t);
    if (next > s.stage) {
      const keep = { jump: s.jump, chargeTime: s.chargeTime, toggleHeld: s.toggleHeld };
      setStage(s, t, next);
      Object.assign(s, keep); // growing mid-squash keeps the squash
      s.events.push({ type: 'grow', stage: next });
    }
  }

  // ---- Safe pads: standing on one makes it the R spot -------------------------------
  if (s.grounded) {
    const bottom = s.pos[1] - radius(s, t);
    t.pads.forEach((p, i) => {
      if (Math.abs(bottom - p.height) < 0.05 && Math.hypot(s.pos[0] - p.x, s.pos[2] - p.z) <= p.radius) s.pad = i;
    });
  }

  // ---- The clear zone: standing on the desktop ends the run ---------------------------
  const z = t.clear;
  if (z && !s.cleared && s.grounded && s.pos[1] - radius(s, t) >= z.minY
      && s.pos[0] >= z.x0 && s.pos[0] <= z.x1 && s.pos[2] >= z.z0 && s.pos[2] <= z.z1) {
    s.cleared = true;
    s.runTime = s.t;
    s.events.push({ type: 'clear' });
  }

  // ---- Rise readout: floor to the ball's bottom at the apex --------------------------
  if (s.rising) {
    s.apexBottom = Math.max(s.apexBottom, s.pos[1] - r);
    if (s.vel[1] <= 0 || s.grounded) {
      s.rising = false;
      s.lastRise = s.apexBottom - s.takeoffBottom;
      s.events.push({ type: 'apex', rise: s.lastRise });
    }
  }
}

/** Sphere against box: the push-out normal and depth, or null when apart. */
function contact(p: [number, number, number], r: number, b: Box): [number, number, number, number] | null {
  const cx = Math.min(Math.max(p[0], b.min[0]), b.max[0]);
  const cy = Math.min(Math.max(p[1], b.min[1]), b.max[1]);
  const cz = Math.min(Math.max(p[2], b.min[2]), b.max[2]);
  const dx = p[0] - cx, dy = p[1] - cy, dz = p[2] - cz;
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 >= r * r) return null;
  if (d2 > 1e-12) {
    const d = Math.sqrt(d2);
    return [dx / d, dy / d, dz / d, r - d];
  }
  // Centre inside the box: leave by the nearest face.
  const faces: Array<[number, number, number, number]> = [
    [-1, 0, 0, p[0] - b.min[0]], [1, 0, 0, b.max[0] - p[0]],
    [0, -1, 0, p[1] - b.min[1]], [0, 1, 0, b.max[1] - p[1]],
    [0, 0, -1, p[2] - b.min[2]], [0, 0, 1, b.max[2] - p[2]],
  ];
  faces.sort((a, c) => a[3] - c[3]);
  const [nx, ny, nz, depth] = faces[0];
  return [nx, ny, nz, depth + r];
}
