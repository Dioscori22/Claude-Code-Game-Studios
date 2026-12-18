// The test room as axis-aligned boxes: floor, four walls and the ledges. No browser here.

import type { Tuning } from './tuning';

/** An axis-aligned box. y is up; the floor's top is y = 0. */
export interface Box {
  name: string;
  min: [number, number, number];
  max: [number, number, number];
  /** Floor and ledges are 'ground'; walls are 'wall'; 'barrier' is an invisible wall top (same physics, not drawn). */
  kind: 'ground' | 'wall' | 'barrier';
}

const T = 1; // thickness of floor and walls, in units

/** Builds the plain room from the tuning: a floor, walls all round and the ledges on the floor. */
export function buildRoom(t: Tuning): Box[] {
  const { width: W, depth: D, wallHeight: H } = t.room;
  const boxes: Box[] = [
    { name: 'floor', min: [-T, -T, -T], max: [W + T, 0, D + T], kind: 'ground' },
    { name: 'wall-back', min: [-T, 0, -T], max: [W + T, H, 0], kind: 'wall' },
    { name: 'wall-front', min: [-T, 0, D], max: [W + T, H, D + T], kind: 'wall' },
    { name: 'wall-left', min: [-T, 0, 0], max: [0, H, D], kind: 'wall' },
    { name: 'wall-right', min: [W, 0, 0], max: [W + T, H, D], kind: 'wall' },
  ];
  // Invisible wall tops, so even the biggest jump off the highest ledge stays in the room.
  const B = t.room.barrierHeight;
  boxes.push(
    { name: 'barrier-back', min: [-T, H, -T], max: [W + T, B, 0], kind: 'barrier' },
    { name: 'barrier-front', min: [-T, H, D], max: [W + T, B, D + T], kind: 'barrier' },
    { name: 'barrier-left', min: [-T, H, 0], max: [0, B, D], kind: 'barrier' },
    { name: 'barrier-right', min: [W, H, 0], max: [W + T, B, D], kind: 'barrier' },
  );
  for (const l of t.room.ledges) {
    boxes.push({ name: l.name, min: [l.x, 0, l.z], max: [l.x + l.w, l.height, l.z + l.d], kind: 'ground' });
  }
  return boxes;
}

/**
 * The top of the highest box straight below a point, for the contact shadow:
 * the highest top at or under y whose footprint holds (x, z). 0 (the floor) if none.
 */
export function surfaceBelow(boxes: Box[], x: number, z: number, y: number): number {
  let best = -Infinity;
  for (const b of boxes) {
    if (x < b.min[0] || x > b.max[0] || z < b.min[2] || z > b.max[2]) continue;
    const top = b.max[1];
    if (top <= y + 1e-6 && top > best) best = top;
  }
  return best === -Infinity ? 0 : best;
}
