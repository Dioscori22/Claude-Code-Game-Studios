// The page: screen, input, sound, scenes and the loop, drawn with three.js. The rules are in
// game/rules.ts; what the checks drive is in hook.ts. Band Together milestones 1 and 2, the
// test room (predevelopment plan pages 2 and 4): a plain room, a ball, two ledges, rolling,
// the charged jump, a charge ring, a contact shadow, 12 loops to pick up, growth at 4 and 9
// bands, safe pads for R and a full restart.

import * as THREE from 'three';
import config from '../data/config.json';
import { STEP, charge, makeRng, newState, radius, recover, restart, stageOf, update, type State } from './game/rules';
import { loadTuning, type ConfigJson } from './game/tuning';
import { buildRoom, surfaceBelow } from './game/world';
import { audioContext, clock, install, manual, params, seedFrom } from './hook';
import { installTouch } from './touch';

// ---- Values: data/config.json holds every tuning value ----------------------------------
const tuning = loadTuning(config as ConfigJson, params.get('level')); // ?level=test: the movement room
const boxes = buildRoom(tuning);
const CAM = { ...config.camera, ...tuning.camera };
const FONT = 'system-ui, sans-serif';
const TITLE = document.title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const CONTROLS = [
  'Collect rubber bands to grow and bounce higher', 'WASD / Arrows: roll', 'Hold Space: squash, let go to jump (tap = hop)',
  'T: tap-to-charge mode', 'R: back to the last pad &middot; N twice: restart', 'P: pause &middot; M: mute',
];
const TOUCH_CONTROLS = [
  'Collect rubber bands to grow and bounce higher', 'Drag on the left: roll', 'Hold JUMP to squash, let go to jump',
  'Tap JUMP for a small hop', 'R: back to the last pad &middot; &#8634; twice: restart', 'Best played sideways',
];
const BAND_COLOURS = ['#d9473f', '#f2b134', '#3f88c5', '#44a36b', '#e86f2d', '#b05cc4', '#c9b38f'];

// ---- Screen ---------------------------------------------------------------------------
const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(devicePixelRatio || 1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap; // soft since r182
const view = new THREE.Scene();
view.background = new THREE.Color('#2a2420');
const camera = new THREE.PerspectiveCamera(CAM.fov, 16 / 9, 0.1, 200);
view.add(new THREE.HemisphereLight('#fff6e8', '#5a4636', 1.4));
const sun = new THREE.DirectionalLight('#ffffff', 1.6);
sun.position.set(tuning.room.width * 0.3, 14, tuning.room.depth + 4);
sun.target.position.set(tuning.room.width / 2, 0, tuning.room.depth / 2);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
const SPAN = Math.max(tuning.room.width, tuning.room.depth) / 2 + 4;
Object.assign(sun.shadow.camera, { left: -SPAN, right: SPAN, top: SPAN, bottom: -SPAN, near: 1, far: 80 });
sun.shadow.mapSize.set(2048, 2048);
view.add(sun, sun.target);

/** A canvas texture with the height written on it, for a ledge's front face. */
function label(text: string): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(0,0,0,0)'; g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#fff'; g.font = `bold 64px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 64);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// The room: floor with a one-unit grid, walls, and each level box drawn by its look. Simple
// shapes for now (milestone 3); recognisable desk objects come in milestone 4.
const LOOK: Record<string, string> = {
  floor: '#c49a6c', wall: '#8c6d52', ledge: '#7f93a8', pencil: '#f2c230', clip: '#b7c0c9',
  shelf: '#b88a5c', eraser: '#f08fa6', rim: '#6e4c33', desk: '#d9c4a0', ruler: '#f3efe2',
};
const mats = new Map<string, THREE.MeshStandardMaterial>();
const mat = (look: string): THREE.MeshStandardMaterial => {
  if (!mats.has(look)) mats.set(look, new THREE.MeshStandardMaterial({ color: LOOK[look] ?? LOOK.ledge, roughness: look === 'clip' ? 0.35 : 0.8, metalness: look === 'clip' ? 0.6 : 0 }));
  return mats.get(look)!;
};
for (const b of boxes) {
  if (b.kind === 'barrier') continue; // invisible: physics only
  const size = [0, 1, 2].map(i => b.max[i] - b.min[i]);
  const isFloor = b.name === 'floor';
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]),
    mat(isFloor ? 'floor' : b.kind === 'wall' ? 'wall' : b.look ?? 'ledge'));
  mesh.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
  mesh.receiveShadow = true;
  mesh.castShadow = b.kind !== 'wall' && !isFloor;
  mesh.visible = b.name !== 'wall-front'; // the camera looks over it; it still collides
  view.add(mesh);
  if (b.kind === 'ground' && !isFloor) {
    const text = b.label ?? (b.look === 'ledge' ? `${b.max[1]}` : '');
    if (text) {
      const tag = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.8),
        new THREE.MeshBasicMaterial({ map: label(text), transparent: true }));
      tag.position.set(b.look === 'ledge' ? (b.min[0] + b.max[0]) / 2 : b.min[0] + 1.2, (b.min[1] + b.max[1]) / 2, b.max[2] + 0.01);
      view.add(tag);
    }
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color: '#dfe8f0' }));
    edge.position.copy(mesh.position);
    view.add(edge);
  }
}
const GRID = Math.max(tuning.room.width, tuning.room.depth);
const grid = new THREE.GridHelper(GRID, GRID, '#9c7a55', '#a98763');
grid.position.set(GRID / 2, 0.002, GRID / 2);
view.add(grid);

// Decor: drawn only, no collision. The ruler gets tick marks.
function rulerTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = LOOK.ruler; g.fillRect(0, 0, 1024, 128);
  g.strokeStyle = '#333'; g.lineWidth = 3;
  for (let i = 0; i <= 64; i++) { const x = 8 + i * 15.75; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, i % 8 === 0 ? 56 : i % 4 === 0 ? 38 : 22); g.stroke(); }
  g.fillStyle = '#333'; g.font = `bold 34px ${FONT}`;
  for (let i = 0; i <= 8; i++) g.fillText(`${i}`, 14 + i * 126, 96);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
for (const d of tuning.room.decor) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(d.w, d.h, d.d),
    d.look === 'ruler' ? new THREE.MeshStandardMaterial({ map: rulerTexture(), roughness: 0.6 }) : mat(d.look));
  m.position.set(d.x + d.w / 2, d.y + d.h / 2, d.z + d.d / 2);
  m.receiveShadow = true;
  view.add(m);
}

/** The ball's look: bands as great circles in random directions, from the game's seed. */
function bandTexture(rng: () => number): THREE.Texture {
  const W = 512, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c9a77a'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 14; i++) {
    const n = new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1).normalize();
    g.strokeStyle = BAND_COLOURS[i % BAND_COLOURS.length];
    g.lineWidth = 9 + rng() * 6;
    g.beginPath();
    for (let x = 0; x <= W; x += 4) {
      const lon = (x / W) * Math.PI * 2;
      // a great circle: points p with p . n = 0, solved for latitude at each longitude
      const lat = Math.atan2(-(n.x * Math.cos(lon) + n.z * Math.sin(lon)), n.y || 1e-6);
      const y = (0.5 - lat / Math.PI) * H;
      if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// The ball: squash lives on `body` (never rotated), rolling on `ball` inside it.
const body = new THREE.Group();
const ballMat = new THREE.MeshStandardMaterial({ roughness: 0.6 });
const ball = new THREE.Mesh(new THREE.SphereGeometry(0.5, 48, 24), ballMat);
ball.castShadow = false; // the contact shadow below is the shadow players read
body.add(ball);
view.add(body);

// Wraps: one band wound round the ball per pickup (children of the rolling mesh, so they roll).
const wrapGeo = new THREE.TorusGeometry(0.5, 0.045, 8, 48);
const wraps: THREE.Mesh[] = [];
function addWrap(index: number): void {
  const rng = makeRng(seedFrom(config.seed) * 97 + index);
  const m = new THREE.Mesh(wrapGeo, new THREE.MeshStandardMaterial({ color: BAND_COLOURS[index % BAND_COLOURS.length], roughness: 0.5 }));
  m.rotation.set(rng() * Math.PI, rng() * Math.PI, 0);
  ball.add(m); wraps.push(m);
}
function clearWraps(): void { for (const m of wraps) ball.remove(m); wraps.length = 0; }

// The loops to pick up: bands lying still and flat on their surfaces.
const loopGeo = new THREE.TorusGeometry(0.3, 0.05, 10, 40);
const loops = tuning.pickups.map((p, i) => {
  const m = new THREE.Mesh(loopGeo, new THREE.MeshStandardMaterial({
    color: BAND_COLOURS[i % BAND_COLOURS.length], roughness: 0.4, emissive: BAND_COLOURS[i % BAND_COLOURS.length], emissiveIntensity: 0.25,
  }));
  m.position.set(p.x, p.height + tuning.pickupHover, p.z);
  m.rotation.x = -Math.PI / 2; // flat on the surface
  m.scale.set(1, 0.8 + 0.4 * ((i * 37) % 10) / 10, 1); // a little stretched, each its own way
  m.rotation.z = i * 1.3;
  m.receiveShadow = true;
  view.add(m);
  return m;
});

// Safe pads: flat rings on the surfaces R can return to; the current one glows.
const pads = tuning.pads.map(p => {
  const m = new THREE.Mesh(new THREE.RingGeometry(p.radius * 0.8, p.radius, 48),
    new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.25, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(p.x, p.height + 0.015, p.z);
  view.add(m);
  return m;
});

// Contact shadow: a soft dark disc on the surface straight below, smaller and fainter with height.
const blobTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!, grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,0.75)'); grad.addColorStop(0.6, 'rgba(0,0,0,0.4)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }));
shadow.rotation.x = -Math.PI / 2;
view.add(shadow);

// Charge ring: a flat ring round the ball's base that fills clockwise as the charge builds.
const RING_SEGMENTS = 64;
const ringBack = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.74, RING_SEGMENTS),
  new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.35, depthWrite: false }));
const ringFill = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.74, RING_SEGMENTS, 1, Math.PI / 2, -Math.PI * 2),
  new THREE.MeshBasicMaterial({ color: '#ffd34d', depthWrite: false, side: THREE.DoubleSide }));
const ring = new THREE.Group();
ring.add(ringBack, ringFill);
ring.rotation.x = -Math.PI / 2;
view.add(ring);

const words = document.createElement('div');
words.style.cssText = `position:fixed;inset:0;color:#fff;font:18px ${FONT};pointer-events:none;
  text-shadow:0 1px 3px #000a`;
document.body.appendChild(words);
let shown = '';
function say(html: string): void { if (html !== shown) { words.innerHTML = html; shown = html; } }

function fit(): void { // fills the window, phone portrait included
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  // Keep about the same width of room in view on a tall screen: widen the vertical angle.
  const wide = 16 / 9, a = Math.min(camera.aspect, wide);
  const half = Math.atan(Math.tan((CAM.fov * Math.PI) / 360) * Math.min(wide / a, 1.9));
  camera.fov = (half * 360) / Math.PI;
  camera.updateProjectionMatrix();
  if (scene) scenes[scene].draw();
}

// ---- Input: keys by position (event.code), OS key repeat ignored ------------------------
const down = new Set<string>(), hit = new Set<string>();
const pressed = (code: string): boolean => hit.has(code);
const held = (...codes: string[]): boolean => codes.some(c => down.has(c));
addEventListener('keydown', e => {
  startAudio();
  if (!e.repeat) { down.add(e.code); hit.add(e.code); }
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
});
addEventListener('keyup', e => down.delete(e.code));
addEventListener('pointerup', () => startAudio());
const touch = installTouch({ down, hit, scene: () => scene, gesture: () => startAudio() });
addEventListener('blur', () => down.clear());

// ---- Sound: placeholder blips, started on the first gesture, mute on M -------------------
let audio: { ac: AudioContext; out: GainNode } | null = null, muted = false;
function startAudio(): void {
  if (!audio) {
    const ac = audioContext();
    const out = ac.createGain(); out.gain.value = muted ? 0 : config.volume.value;
    out.connect(ac.destination); audio = { ac, out };
  }
  if (audio.ac.state === 'suspended') void audio.ac.resume();
}
function setMuted(m: boolean): void { muted = m; if (audio) audio.out.gain.value = m ? 0 : config.volume.value; }
function tone(freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.3, slide = 1): void {
  if (!audio || muted) return;
  const t = audio.ac.currentTime, o = audio.ac.createOscillator(), g = audio.ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(audio.out); o.start(t); o.stop(t + dur);
}

/** A soft pluck for a pickup, a little higher with each band. */
function pluck(bands: number): void {
  const f = 392 * 2 ** (bands / 12);
  tone(f, 0.22, 'triangle', 0.3, 0.98);
  tone(f * 2, 0.08, 'sine', 0.12);
}
/** A major chord at a growth threshold, higher for the bigger stage. */
function chord(stage: number): void {
  const root = 262 * 2 ** (stage * 5 / 12);
  for (const k of [0, 4, 7, 12]) tone(root * 2 ** (k / 12), 0.9, 'triangle', 0.18);
}

// ---- Scenes ---------------------------------------------------------------------------
type Scene = { update(dt: number): void; draw(): void };
let scene = '', state: State = newState(tuning);
let landSquash = 0; // seconds left on the landing squash (look only)
let growPop = 0, banner = '', bannerTime = 0, restartArmed = 0, visR = 0.5;
const GROW_POP = 0.35, BANNER_SECONDS = 1.6; // look only
const camPos = new THREE.Vector3(), camAim = new THREE.Vector3();
function reset(): void {
  ballMat.map = bandTexture(makeRng(seedFrom(config.seed)));
  ballMat.needsUpdate = true;
  state = newState(tuning);
  clearWraps();
  visR = radius(state, tuning);
  banner = ''; bannerTime = 0; restartArmed = 0;
  snapCamera();
}
function camTarget(): [THREE.Vector3, THREE.Vector3] {
  const aim = new THREE.Vector3(state.pos[0] + CAM.leadX, state.pos[1] * 0.8, state.pos[2] - 1);
  return [aim.clone().add(new THREE.Vector3(0, CAM.height, CAM.back)), aim];
}
function snapCamera(): void { const [p, a] = camTarget(); camPos.copy(p); camAim.copy(a); }

let lastPos = [0, 0, 0];
function render(): void {
  const r = radius(state, tuning);
  const c = charge(state, tuning);
  // Rolling: turn the ball by the distance moved over the ground, about the axis up x motion.
  const dx = state.pos[0] - lastPos[0], dz = state.pos[2] - lastPos[2], d = Math.hypot(dx, dz);
  if (d > 1e-6 && d < 2) ball.rotateOnWorldAxis(new THREE.Vector3(dz / d, 0, -dx / d), d / r);
  lastPos = [...state.pos];
  // Squash: down and wider while charging, a short squash on a hard landing.
  const land = landSquash > 0 ? 0.18 * (landSquash / 0.12) : 0;
  const sq = Math.max(0.28 * c, land);
  const sy = 1 - sq, sxz = 1 + sq * 0.5;
  // Growth widens the ball over a moment, with a small overshoot.
  visR += (r - visR) * 0.25;
  const pop = 1 + 0.12 * Math.sin((growPop / GROW_POP) * Math.PI);
  const vr = visR * pop;
  body.scale.set(sxz * vr * 2, sy * vr * 2, sxz * vr * 2);
  body.position.set(state.pos[0], state.pos[1] - r + vr * sy, state.pos[2]);
  // Loops: still on the surface; gone once taken.
  loops.forEach((m, i) => { m.visible = !state.taken[i] && scene !== 'title'; });
  pads.forEach((m, i) => { (m.material as THREE.MeshBasicMaterial).opacity = i === state.pad ? 0.6 : 0.2; });
  // Contact shadow on the surface below the ball's bottom.
  const bottom = state.pos[1] - r;
  const floorY = surfaceBelow(boxes, state.pos[0], state.pos[2], bottom + 0.01);
  const h = Math.max(0, bottom - floorY);
  const k = 1 / (1 + h * 0.6);
  shadow.position.set(state.pos[0], floorY + 0.01, state.pos[2]);
  shadow.scale.setScalar(r * 2.1 * (0.5 + 0.5 * k));
  (shadow.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.65 * k;
  // Charge ring at the ball's base.
  ring.visible = state.jump === 'charging';
  ring.position.set(state.pos[0], floorY + 0.02, state.pos[2]);
  ring.scale.setScalar(r * 2);
  ringFill.geometry.setDrawRange(0, 6 * Math.round(RING_SEGMENTS * c));
  (ringFill.material as THREE.MeshBasicMaterial).color.set(c >= 1 ? '#7dff8a' : '#ffd34d');
  body.visible = shadow.visible = scene !== 'title';
  if (scene === 'title') ring.visible = false;
  camera.position.copy(camPos); camera.lookAt(camAim);
  renderer.render(view, camera);
}

/** The HUD's next goal: how many bands until the next size. */
function nextTarget(): string {
  const next = tuning.stages[state.stage + 1];
  if (!next) return tuning.clear ? 'Full size: jump to the rim' : 'Full size';
  const need = next.minBands - state.bands;
  return `${need} more for ${next.name}`;
}

function hud(): string {
  const st = stageOf(state, tuning);
  const rise = state.lastRise < 0 ? '&ndash;' : state.lastRise.toFixed(2);
  const pct = Math.round(charge(state, tuning) * 100);
  return `<div style="position:fixed;left:calc(16px + env(safe-area-inset-left));top:calc(12px + env(safe-area-inset-top));line-height:1.5">
      <div style="font-size:26px;font-weight:700">${st.name}</div>
      <div style="font-size:20px"><b>${state.bands}</b> / ${tuning.pickups.length} bands</div>
      <div style="opacity:.85">${nextTarget()}</div></div>
    ${bannerTime > 0 ? `<div style="position:fixed;left:0;right:0;top:34%;text-align:center;font-size:min(56px,12vw);font-weight:800;color:#ffd34d">${banner}</div>` : ''}
    ${restartArmed > 0 ? `<div style="position:fixed;left:0;right:0;top:48%;text-align:center;font-size:20px;font-weight:700">${touch.visible() ? 'Tap &#8634; again to restart the room' : 'Press N again to restart the room'}</div>` : ''}
    <div style="position:fixed;right:calc(16px + env(safe-area-inset-right));top:calc(12px + env(safe-area-inset-top));text-align:right;line-height:1.5">
      <div>Last rise <b>${rise}</b> (${Math.round(state.lastCharge * 100)}% charge)</div>
      <div>Jumps ${state.jumps}</div>
      ${touch.visible() ? '' : `<div>${state.tapMode ? 'Tap-to-charge: ON (T)' : 'Hold to charge (T to toggle)'}</div>`}
      ${state.jump === 'charging' ? `<div>Charge ${pct}%</div>` : ''}</div>
    ${touch.visible() ? '' : `<div style="position:fixed;left:0;right:0;bottom:10px;text-align:center;opacity:.75;font-size:15px">
      WASD/Arrows roll &middot; Hold Space to squash, let go to jump &middot; R last pad &middot; N twice restart &middot; P pause &middot; M mute</div>`}`;
}

const scenes: Record<string, Scene> = {
  title: {
    update() { if (pressed('Enter') || pressed('Space')) { reset(); tone(440, 0.1); scene = 'play'; } },
    draw() {
      say(`<div style="position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.35em;background:#0006;padding:0 16px;text-align:center">
        <div style="font-size:min(48px,11vw);font-weight:800">${TITLE}</div>
        <div style="opacity:.85;margin-bottom:.6em;font-size:22px">${tuning.levelTitle}</div>
        ${(touch.visible() ? TOUCH_CONTROLS : CONTROLS).map(c => `<div>${c}</div>`).join('')}
        <div style="margin-top:.8em;font-weight:700">${touch.visible() ? 'Tap to start' : 'Enter to start'}</div></div>`);
      render();
    },
  },
  play: {
    update(dt) {
      if (pressed('KeyP') || pressed('Escape')) { scene = 'pause'; return; }
      if (pressed('KeyT')) { state.tapMode = !state.tapMode; state.toggleHeld = false; }
      if (pressed('KeyR')) { recover(state, tuning); snapCamera(); }
      if (pressed('KeyN')) {
        if (restartArmed > 0) { restart(state, tuning); clearWraps(); visR = radius(state, tuning); restartArmed = 0; snapCamera(); tone(262, 0.3, 'triangle', 0.25); }
        else restartArmed = tuning.restartConfirmSeconds;
      }
      restartArmed = Math.max(0, restartArmed - dt);
      const x = (held('ArrowRight', 'KeyD') ? 1 : 0) - (held('ArrowLeft', 'KeyA') ? 1 : 0) + touch.stick.x;
      const z = (held('ArrowDown', 'KeyS') ? 1 : 0) - (held('ArrowUp', 'KeyW') ? 1 : 0) + touch.stick.z;
      update(state, { x, z, jumpDown: held('Space'), jumpPressed: pressed('Space') }, tuning, boxes, dt);
      for (const e of state.events) {
        if (e.type === 'jump') tone(220 + 330 * e.charge, 0.18, 'triangle', 0.25, 1.8);
        if (e.type === 'respawn') { tone(330, 0.25, 'sine', 0.25, 0.5); snapCamera(); }
        if (e.type === 'pickup') { addWrap(e.index); pluck(e.bands); }
        if (e.type === 'grow') { growPop = GROW_POP; banner = `${tuning.stages[e.stage].name}!`; bannerTime = BANNER_SECONDS; chord(e.stage); }
        if (e.type === 'clear') { scene = 'clear'; for (const k of [0, 4, 7, 12, 16]) tone(392 * 2 ** (k / 12), 1.2, 'triangle', 0.15); }
        if (e.type === 'land' && e.speed > 3) { tone(90, 0.12, 'sine', Math.min(0.4, e.speed / 30)); landSquash = 0.12; }
      }
      landSquash = Math.max(0, landSquash - dt);
      growPop = Math.max(0, growPop - dt);
      bannerTime = Math.max(0, bannerTime - dt);
      const [p, a] = camTarget();
      const f = 1 - Math.exp(-dt / CAM.lag);
      camPos.lerp(p, f); camAim.lerp(a, f);
    },
    draw() { say(hud()); render(); },
  },
  clear: {
    update(dt) {
      if (pressed('Enter') || pressed('Space')) { restart(state, tuning); clearWraps(); visR = radius(state, tuning); snapCamera(); tone(440, 0.1); scene = 'play'; }
      const [p, a] = camTarget();
      const f = 1 - Math.exp(-dt / CAM.lag);
      camPos.lerp(p, f); camAim.lerp(a, f);
    },
    draw() {
      const secs = Math.round(state.runTime), mm = Math.floor(secs / 60), ss = String(secs % 60).padStart(2, '0');
      say(`<div style="position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.4em;background:#0007;padding:0 16px;text-align:center">
        <div style="font-size:min(52px,11vw);font-weight:800;color:#ffd34d">Out of the drawer!</div>
        <div style="font-size:22px">${mm}:${ss} &middot; ${state.bands} of ${tuning.pickups.length} bands &middot; ${state.resets} ${state.resets === 1 ? 'reset' : 'resets'}</div>
        <div style="margin-top:.8em;font-weight:700">${touch.visible() ? 'Tap to play again' : 'Enter to play again'}</div></div>`);
      render();
    },
  },
  pause: {
    update() { if (pressed('KeyP') || pressed('Escape')) scene = 'play'; },
    draw() { say(hud() + '<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;font-size:34px;background:#0005">Paused</div>'); render(); },
  },
};

// ---- Loop: three.js's animation loop and Timer, fixed step, frame time clamped ------------
function step(): void {
  if (pressed('KeyM')) setMuted(!muted);
  scenes[scene].update(STEP);
  hit.clear();
}
const timer = new THREE.Timer();
timer.connect(document);
let last = clock.now(), acc = 0;
function tick(): void {
  last = clock.now();
  timer.update(last * 1000);
  acc += Math.min(timer.getDelta(), 0.25);
  while (acc >= STEP) { step(); acc -= STEP; }
  scenes[scene].draw();
}
// A headless browser runs timers but few animation frames: tick from a timer when frames stop.
function fallback(): void { if (document.visibilityState === 'visible' && clock.now() - last > 0.1) tick(); }

install({
  get scene() { return scene; },
  get state() { return state; },
  press(code) { hit.add(code); },
  hold(code, on) { if (on) down.add(code); else down.delete(code); },
  step(n = 1, draw = true) { for (let i = 0; i < n; i++) step(); if (draw) scenes[scene].draw(); },
});

reset();
const asked = params.get('scene');
scene = asked && asked in scenes ? asked : 'title';
addEventListener('resize', fit); fit();
if (manual) scenes[scene].draw();
else { timer.update(clock.now() * 1000); renderer.setAnimationLoop(tick); setInterval(fallback, 50); }
