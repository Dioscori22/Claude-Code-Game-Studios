// Turns data/config.json into the plain numbers the rules read. No browser here.

/** One growth stage: the plan's "Starting values for the test room" table. */
export interface Stage {
  name: string;
  minBands: number;
  maxBands: number;
  /** Ball diameter in units (1 unit = the Scrapper diameter). */
  diameter: number;
  /** Full-charge rise: floor to the ball's bottom at the apex, in units. */
  maxRise: number;
}

/** A solid block in a level. x, z are its back-left corner; it spans y0..y0+h. */
export interface LevelBox {
  name: string;
  /** How it is drawn: ledge, pencil, clip, shelf, eraser, rim, desk. Physics is the same. */
  look: string;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  y0: number;
  /** Text on its front face, such as a height. */
  label?: string;
  /** A ledge that gates a stage: shows a 'need' or 'jump' cue when the ball is near. */
  gate?: boolean;
}

/** A drawn-only object (no collision), such as the ruler lying on the rim. */
export interface Decor {
  name: string;
  look: string;
  x: number;
  z: number;
  w: number;
  d: number;
  y: number;
  h: number;
}

/** A band to pick up: rests on the surface at height. */
export interface Pickup {
  x: number;
  z: number;
  height: number;
}

/** A spot R returns the ball to. */
export interface SafePad {
  name: string;
  x: number;
  z: number;
  height: number;
  radius: number;
}

/** Where standing clears the level (the desktop). */
export interface ClearZone {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  minY: number;
}

/** Every value the rules read. */
export interface Tuning {
  stages: Stage[];
  fullChargeSeconds: number;
  hopFraction: number;
  gravity: number;
  coyoteSeconds: number;
  bufferSeconds: number;
  maxSpeed: number;
  accel: number;
  brake: number;
  airControl: number;
  chargeMoveFactor: number;
  floorRestitution: number;
  minBounceSpeed: number;
  wallRestitution: number;
  pickupRadius: number;
  pickupHover: number;
  restartConfirmSeconds: number;
  /** The level's name in config.levels, and the line the title screen shows for it. */
  level: string;
  levelTitle: string;
  pickups: Pickup[];
  pads: SafePad[];
  clear: ClearZone | null;
  room: {
    width: number; depth: number; wallHeight: number;
    /** Invisible walls run up to here, so no jump leaves the room. */
    barrierHeight: number;
    /** A ball centre below this height respawns at the last safe pad. */
    fallLimit: number;
    start: { x: number; z: number };
    boxes: LevelBox[];
    decor: Decor[];
  };
  camera: { height: number; back: number; leadX: number };
}

type Knob = { value: number };
type StageJson = { name: string; min_bands: number; max_bands: number; diameter: number; max_rise: number };
type BoxJson = Omit<LevelBox, 'y0'> & { y0?: number };
type LevelJson = {
  width: number; depth: number; wall_height: number; start: { x: number; z: number };
  boxes: BoxJson[]; decor?: Decor[]; pickups: Pickup[]; safe_pads: SafePad[];
  clear_zone?: { x0: number; x1: number; z0: number; z1: number; min_y: number };
  camera: { height: number; back: number; lead_x: number };
  title: string;
};

/** The shape of data/config.json that the rules use. */
export interface ConfigJson {
  stages: StageJson[];
  jump: Record<'full_charge_seconds' | 'hop_fraction' | 'gravity' | 'coyote_seconds' | 'buffer_seconds', Knob>;
  roll: Record<'max_speed' | 'accel' | 'brake' | 'air_control' | 'charge_move_factor', Knob>;
  bounce: Record<'floor_restitution' | 'min_bounce_speed' | 'wall_restitution', Knob>;
  pickups: { radius: Knob; hover: Knob };
  restart_confirm_seconds: Knob;
  room: { barrier_height: number; fall_limit: number };
  level: string;
  levels: Record<string, LevelJson>;
}

/** Reads the config file's snake_case wire format into a Tuning, for one level (default: config.level). */
export function loadTuning(c: ConfigJson, levelName?: string | null): Tuning {
  const level = levelName && levelName in c.levels ? levelName : c.level;
  const L = c.levels[level];
  return {
    stages: c.stages.map(s => ({
      name: s.name, minBands: s.min_bands, maxBands: s.max_bands, diameter: s.diameter, maxRise: s.max_rise,
    })),
    fullChargeSeconds: c.jump.full_charge_seconds.value,
    hopFraction: c.jump.hop_fraction.value,
    gravity: c.jump.gravity.value,
    coyoteSeconds: c.jump.coyote_seconds.value,
    bufferSeconds: c.jump.buffer_seconds.value,
    maxSpeed: c.roll.max_speed.value,
    accel: c.roll.accel.value,
    brake: c.roll.brake.value,
    airControl: c.roll.air_control.value,
    chargeMoveFactor: c.roll.charge_move_factor.value,
    floorRestitution: c.bounce.floor_restitution.value,
    minBounceSpeed: c.bounce.min_bounce_speed.value,
    wallRestitution: c.bounce.wall_restitution.value,
    pickupRadius: c.pickups.radius.value,
    pickupHover: c.pickups.hover.value,
    restartConfirmSeconds: c.restart_confirm_seconds.value,
    level,
    levelTitle: L.title,
    pickups: L.pickups,
    pads: L.safe_pads,
    clear: L.clear_zone
      ? { x0: L.clear_zone.x0, x1: L.clear_zone.x1, z0: L.clear_zone.z0, z1: L.clear_zone.z1, minY: L.clear_zone.min_y }
      : null,
    room: {
      width: L.width, depth: L.depth, wallHeight: L.wall_height,
      barrierHeight: c.room.barrier_height, fallLimit: c.room.fall_limit,
      start: L.start,
      boxes: L.boxes.map(b => ({ ...b, y0: b.y0 ?? 0 })),
      decor: L.decor ?? [],
    },
    camera: { height: L.camera.height, back: L.camera.back, leadX: L.camera.lead_x },
  };
}
