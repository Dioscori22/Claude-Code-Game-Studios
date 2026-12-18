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

/** A ledge: a box standing on the floor. x, z are its back-left corner. */
export interface Ledge {
  name: string;
  height: number;
  x: number;
  z: number;
  w: number;
  d: number;
}

/** A band to pick up: hovers over the surface at height. */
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
  pickups: Pickup[];
  pads: SafePad[];
  restartConfirmSeconds: number;
  room: {
    width: number; depth: number; wallHeight: number;
    /** Invisible walls run up to here, so no jump leaves the room. */
    barrierHeight: number;
    /** A ball centre below this height respawns at the start. */
    fallLimit: number;
    start: { x: number; z: number }; ledges: Ledge[];
  };
}

type Knob = { value: number };
type StageJson = { name: string; min_bands: number; max_bands: number; diameter: number; max_rise: number };

/** The shape of data/config.json that the rules use. */
export interface ConfigJson {
  stages: StageJson[];
  jump: Record<'full_charge_seconds' | 'hop_fraction' | 'gravity' | 'coyote_seconds' | 'buffer_seconds', Knob>;
  roll: Record<'max_speed' | 'accel' | 'brake' | 'air_control' | 'charge_move_factor', Knob>;
  bounce: Record<'floor_restitution' | 'min_bounce_speed' | 'wall_restitution', Knob>;
  pickups: { radius: Knob; hover: Knob; list: Pickup[] };
  safe_pads: { list: SafePad[] };
  restart_confirm_seconds: Knob;
  room: { width: number; depth: number; wall_height: number; barrier_height: number; fall_limit: number; start: { x: number; z: number }; ledges: Ledge[] };
}

/** Reads the config file's snake_case wire format into a Tuning. */
export function loadTuning(c: ConfigJson): Tuning {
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
    pickups: c.pickups.list,
    pads: c.safe_pads.list,
    restartConfirmSeconds: c.restart_confirm_seconds.value,
    room: {
      width: c.room.width, depth: c.room.depth, wallHeight: c.room.wall_height,
      barrierHeight: c.room.barrier_height, fallLimit: c.room.fall_limit,
      start: c.room.start, ledges: c.room.ledges,
    },
  };
}
