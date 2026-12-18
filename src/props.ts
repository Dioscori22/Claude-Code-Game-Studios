// What the level's boxes look like: recognisable desk objects drawn over the physics boxes
// (milestone 4, plan page 4: "Replace placeholders with a few recognizable desk objects").
// Look only: collision stays the plain boxes in game/world.ts.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Box } from './game/world';
import type { Decor } from './game/tuning';

/** Base colours for each look. */
export const LOOK: Record<string, string> = {
  floor: '#c9a06e', wall: '#8c6a4c', ledge: '#7f93a8', pencil: '#f2c230', clip: '#1d1d22',
  shelf: '#b98d5f', eraser: '#f39bb0', rim: '#6e4c33', desk: '#c79c6a', ruler: '#f3efe2', note: '#ffe873',
};
const PENCIL_COLOURS = ['#f2c230', '#f2c230', '#d9473f', '#3f88c5', '#44a36b'];

/** A wood-grain texture: light streaks along x on a base colour, from a seeded rng. */
function woodTexture(base: string, rng: () => number, repeat: [number, number]): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = base; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 90; i++) {
    const y = rng() * 512, a = 0.04 + rng() * 0.08, w = 1 + rng() * 4;
    g.strokeStyle = rng() < 0.5 ? `rgba(60,30,10,${a})` : `rgba(255,240,210,${a})`;
    g.lineWidth = w;
    g.beginPath();
    for (let x = 0; x <= 512; x += 16) g.lineTo(x, y + Math.sin(x / 60 + i) * 4 * rng());
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  return tex;
}

function material(look: string, rng: () => number, size: number[]): THREE.MeshStandardMaterial {
  const wood = ['floor', 'wall', 'shelf', 'rim', 'desk'].includes(look);
  return new THREE.MeshStandardMaterial({
    color: wood ? '#ffffff' : LOOK[look] ?? LOOK.ledge,
    map: wood ? woodTexture(LOOK[look], rng, [Math.max(1, size[0] / 6), Math.max(1, size[2] / 6)]) : null,
    roughness: look === 'clip' ? 0.3 : 0.8,
    metalness: look === 'clip' ? 0.2 : 0,
  });
}

/** One pencil lying along +x, centred at the origin: hex body, ferrule, eraser end, sharpened tip. */
function pencil(length: number, radius: number, colour: string): THREE.Group {
  const g = new THREE.Group();
  const tip = radius * 3.2, end = radius * 1.6;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length - tip - end, 6),
    new THREE.MeshStandardMaterial({ color: colour, roughness: 0.6 }));
  body.rotation.z = Math.PI / 2;
  body.position.x = (end - tip) / 2;
  const wood = new THREE.Mesh(new THREE.ConeGeometry(radius, tip, 6), new THREE.MeshStandardMaterial({ color: '#e7c497', roughness: 0.9 }));
  wood.rotation.z = -Math.PI / 2;
  wood.position.x = length / 2 - tip / 2;
  const lead = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.32, tip * 0.32, 8), new THREE.MeshStandardMaterial({ color: '#333', roughness: 0.4 }));
  lead.rotation.z = -Math.PI / 2;
  lead.position.x = length / 2 - tip * 0.16;
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.02, radius * 1.02, end * 0.45, 16),
    new THREE.MeshStandardMaterial({ color: '#c9ccd2', metalness: 0.7, roughness: 0.3 }));
  ferrule.rotation.z = Math.PI / 2;
  ferrule.position.x = -length / 2 + end * 0.775;
  const rubber = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.98, radius * 0.98, end * 0.55, 16),
    new THREE.MeshStandardMaterial({ color: '#f39bb0', roughness: 0.9 }));
  rubber.rotation.z = Math.PI / 2;
  rubber.position.x = -length / 2 + end * 0.275;
  for (const m of [body, wood, lead, ferrule, rubber]) { m.castShadow = true; m.receiveShadow = true; g.add(m); }
  return g;
}

/** A wall of pencils stacked on their sides, filling the box. */
function pencilWall(b: Box, rng: () => number): THREE.Group {
  const g = new THREE.Group();
  const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], sz = b.max[2] - b.min[2];
  const alongX = sx >= sz, length = alongX ? sx : sz, thick = alongX ? sz : sx;
  const count = Math.max(1, Math.round(sy / thick)), r = sy / count / 2;
  for (let i = 0; i < count; i++) {
    const p = pencil(length, r, PENCIL_COLOURS[Math.floor(rng() * PENCIL_COLOURS.length)]);
    p.position.y = b.min[1] + r + i * r * 2;
    p.rotation.x = rng() * Math.PI; // each one turned a little on its axis
    if (rng() < 0.5) p.rotation.y = Math.PI; // tips both ways
    const holder = new THREE.Group();
    holder.add(p);
    if (!alongX) holder.rotation.y = Math.PI / 2;
    holder.position.set((b.min[0] + b.max[0]) / 2, 0, (b.min[2] + b.max[2]) / 2);
    g.add(holder);
  }
  return g;
}

/** A pink eraser with a paper sleeve round its middle. */
function eraser(b: Box): THREE.Group {
  const g = new THREE.Group();
  const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], sz = b.max[2] - b.min[2];
  const body = new THREE.Mesh(new RoundedBoxGeometry(sx, sy, sz, 3, Math.min(sy, sx) * 0.3),
    new THREE.MeshStandardMaterial({ color: LOOK.eraser, roughness: 0.95 }));
  const sleeve = new THREE.Mesh(new THREE.BoxGeometry(sx * 1.02, sy * 1.04, sz * 0.45),
    new THREE.MeshStandardMaterial({ color: '#2f6fb3', roughness: 0.7 }));
  for (const m of [body, sleeve]) { m.castShadow = true; m.receiveShadow = true; g.add(m); }
  g.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
  return g;
}

/** A side of a binder clip: a black jaw with a silver wire handle folded on top. */
function clipSide(b: Box): THREE.Group {
  const g = new THREE.Group();
  const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], sz = b.max[2] - b.min[2];
  const jaw = new THREE.Mesh(new RoundedBoxGeometry(sx, sy, sz, 2, Math.min(sx, sz) * 0.4),
    new THREE.MeshStandardMaterial({ color: LOOK.clip, roughness: 0.25, metalness: 0.2 }));
  jaw.castShadow = jaw.receiveShadow = true;
  g.add(jaw);
  const long = Math.max(sx, sz);
  if (long > 1.5) {
    const wire = new THREE.Mesh(new THREE.TorusGeometry(long * 0.32, 0.04, 8, 24, Math.PI),
      new THREE.MeshStandardMaterial({ color: '#d6d9de', metalness: 0.9, roughness: 0.25 }));
    wire.position.y = sy / 2;
    if (sz > sx) wire.rotation.y = Math.PI / 2;
    wire.castShadow = true;
    g.add(wire);
  }
  g.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
  return g;
}

/** Draws one physics box as its look. Returns the object to add to the scene. */
export function propFor(b: Box, rng: () => number): THREE.Object3D {
  const look = b.name === 'floor' ? 'floor' : b.kind === 'wall' ? 'wall' : b.look ?? 'ledge';
  if (look === 'pencil') return pencilWall(b, rng);
  if (look === 'eraser') return eraser(b);
  if (look === 'clip') return clipSide(b);
  const size = [0, 1, 2].map(i => b.max[i] - b.min[i]);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), material(look, rng, size));
  mesh.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
  mesh.receiveShadow = true;
  mesh.castShadow = look !== 'floor' && look !== 'wall';
  return mesh;
}

/** The ruler's face: inch-style ticks and numbers. */
function rulerTexture(font: string): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = LOOK.ruler; g.fillRect(0, 0, 1024, 128);
  g.strokeStyle = '#333'; g.lineWidth = 3;
  for (let i = 0; i <= 64; i++) { const x = 8 + i * 15.75; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, i % 8 === 0 ? 56 : i % 4 === 0 ? 38 : 22); g.stroke(); }
  g.fillStyle = '#333'; g.font = `bold 34px ${font}`;
  for (let i = 0; i <= 8; i++) g.fillText(`${i}`, 14 + i * 126, 96);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Draws a decor entry (no collision): the ruler, a mug, a sticky note. */
export function decorFor(d: Decor, font: string): THREE.Object3D {
  if (d.look === 'mug') {
    const g = new THREE.Group();
    const r = d.w / 2;
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.92, d.h, 32, 1, true),
      new THREE.MeshStandardMaterial({ color: '#e8eef2', roughness: 0.4, side: THREE.DoubleSide }));
    const base = new THREE.Mesh(new THREE.CircleGeometry(r * 0.92, 32), new THREE.MeshStandardMaterial({ color: '#e8eef2' }));
    base.rotation.x = -Math.PI / 2; base.position.y = -d.h / 2 + 0.02;
    const coffee = new THREE.Mesh(new THREE.CircleGeometry(r * 0.96, 32), new THREE.MeshStandardMaterial({ color: '#3b2414', roughness: 0.2 }));
    coffee.rotation.x = -Math.PI / 2; coffee.position.y = d.h * 0.32;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(d.h * 0.25, r * 0.12, 8, 20, Math.PI),
      new THREE.MeshStandardMaterial({ color: '#e8eef2', roughness: 0.4 }));
    handle.rotation.z = -Math.PI / 2; handle.position.x = r;
    for (const m of [cup, base, coffee, handle]) { m.castShadow = true; g.add(m); }
    g.position.set(d.x + d.w / 2, d.y + d.h / 2, d.z + d.d / 2);
    return g;
  }
  const map = d.look === 'ruler' ? rulerTexture(font) : null;
  const m = new THREE.Mesh(new THREE.BoxGeometry(d.w, d.h, d.d),
    new THREE.MeshStandardMaterial({ color: map ? '#ffffff' : LOOK[d.look] ?? '#ffe873', map, roughness: 0.7 }));
  m.position.set(d.x + d.w / 2, d.y + d.h / 2, d.z + d.d / 2);
  m.receiveShadow = true;
  m.castShadow = d.h > 0.1;
  return m;
}
