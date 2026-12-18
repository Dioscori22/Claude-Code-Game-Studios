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
import { decorFor, propFor } from './props';
import * as sfx from './sfx';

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

// The room: each physics box drawn as its desk object (props.ts), the test room's ledges with
// their heights on the front, and the decor (ruler, mug, notes) that has no collision.
const propRng = makeRng(seedFrom(config.seed) + 11);
for (const b of boxes) {
  if (b.kind === 'barrier' || b.name === 'wall-front') continue; // physics only; the camera looks over the front
  view.add(propFor(b, propRng));
  if (b.look === 'ledge') {
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.8),
      new THREE.MeshBasicMaterial({ map: label(b.label ?? `${b.max[1]}`), transparent: true }));
    tag.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2] + 0.01);
    view.add(tag);
  }
}
for (const d of tuning.room.decor) view.add(decorFor(d, FONT));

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

// ---- Sound: sfx.ts, started on the first gesture, mute on M (remembered) -----------------
let audio: sfx.SfxOut | null = null, muted = false;
try { muted = localStorage.getItem('band-together-muted') === '1'; } catch { /* no storage */ }
function startAudio(): void {
  if (!audio) {
    const ac = audioContext();
    const out = ac.createGain(); out.gain.value = muted ? 0 : config.volume.value;
    out.connect(ac.destination); audio = { ac, out };
  }
  if (audio.ac.state === 'suspended') void audio.ac.resume();
}
function setMuted(m: boolean): void {
  muted = m;
  if (audio) audio.out.gain.value = m ? 0 : config.volume.value;
  try { localStorage.setItem('band-together-muted', m ? '1' : '0'); } catch { /* no storage */ }
}
/** Plays an effect when sound is on. */
function play(fx: (o: sfx.SfxOut) => void): void { if (audio && !muted) fx(audio); }

// ---- Scenes ---------------------------------------------------------------------------
type Scene = { update(dt: number): void; draw(): void };
let scene = '', state: State = newState(tuning);
let landSquash = 0; // seconds left on the landing squash (look only)
let growPop = 0, banner = '', bannerTime = 0, restartArmed = 0, visR = 0.5;
let everCharged = false, wasFull = false; // for the charge prompt and the full-charge click
const GROW_POP = 0.35, BANNER_SECONDS = 1.6; // look only
const camPos = new THREE.Vector3(), camAim = new THREE.Vector3();
function reset(): void {
  ballMat.map = bandTexture(makeRng(seedFrom(config.seed)));
  ballMat.needsUpdate = true;
  state = newState(tuning);
  clearWraps();
  visR = radius(state, tuning);
  banner = ''; bannerTime = 0; restartArmed = 0; everCharged = false;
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
  drawMarker();
}

// ---- Cues: what to do, shown on screen so a silent run still works ------------------------
// A marker over the nearest gate ledge says whether this size can make it, and a hint line
// names the next action. Plan page 4, milestone 4: "visual cues carry the instructions".
const CUES = config.cues;
const marker = document.createElement('div');
marker.style.cssText = `position:fixed;left:0;top:0;pointer-events:none;font:700 17px ${FONT};padding:6px 12px;
  border-radius:999px;white-space:nowrap;transform:translate(-50%,-100%);display:none;box-shadow:0 2px 8px #0006;z-index:1`;
document.body.appendChild(marker);
let markerText = '';

/** The gate ledge nearest the ball, its top, and the closest point on its edge, or null. */
function nearGate(): { top: number; at: THREE.Vector3; dist: number } | null {
  let best: { top: number; at: THREE.Vector3; dist: number } | null = null;
  const bottom = state.pos[1] - radius(state, tuning);
  for (const b of boxes) {
    if (!b.gate || b.max[1] <= bottom + 0.2) continue;
    const cx = Math.min(Math.max(state.pos[0], b.min[0]), b.max[0]), cz = Math.min(Math.max(state.pos[2], b.min[2]), b.max[2]);
    const dist = Math.hypot(state.pos[0] - cx, state.pos[2] - cz);
    if (dist > CUES.gate_distance.value || (best && dist >= best.dist)) continue;
    best = { top: b.max[1], at: new THREE.Vector3(cx, b.max[1] + 0.4, cz), dist };
  }
  return best;
}

/** Places the gate marker: green "Jump!" when this size can make it, else the size it needs. */
function drawMarker(): void {
  const g = scene === 'play' ? nearGate() : null;
  if (!g) { marker.style.display = 'none'; return; }
  const floor = surfaceBelow(boxes, state.pos[0], state.pos[2], state.pos[1] - radius(state, tuning) + 0.01);
  const need = g.top - floor;
  const st = stageOf(state, tuning);
  const ok = st.maxRise >= need + 0.15;
  const needed = tuning.stages.find(s => s.maxRise >= need + 0.15);
  const text = ok ? '&#8593; Charge and jump!' : needed ? `Too high: need ${needed.name} (${needed.minBands} bands)` : 'Too high';
  if (text !== markerText) {
    marker.innerHTML = text; markerText = text;
    marker.style.background = ok ? '#2fa84f' : '#c0392b'; marker.style.color = '#fff';
  }
  const p = g.at.clone().project(camera);
  const rect = canvas.getBoundingClientRect();
  marker.style.left = `${rect.left + ((p.x + 1) / 2) * rect.width}px`;
  marker.style.top = `${rect.top + ((1 - p.y) / 2) * rect.height}px`;
  marker.style.display = p.z < 1 ? 'block' : 'none';
}

/** The hint line: the next thing to do, until the player has shown they know it. */
function hint(): string {
  const space = touch.visible() ? 'JUMP' : 'Space';
  if (state.bands === 0 && state.t < 25) return 'Roll over the rubber bands to wind them on';
  if (!everCharged && (state.t > CUES.charge_prompt_seconds.value || nearGate())) return `Hold ${space} to squash, let go to jump higher`;
  return '';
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
    ${hint() ? `<div style="position:fixed;left:0;right:0;${touch.visible() ? 'top:calc(64px + env(safe-area-inset-top))' : 'bottom:40px'};text-align:center;padding:0 12px">
      <span style="background:#000a;padding:8px 16px;border-radius:999px;font-size:18px">${hint()}</span></div>` : ''}
    ${restartArmed > 0 ? `<div style="position:fixed;left:0;right:0;top:48%;text-align:center;font-size:20px;font-weight:700">${touch.visible() ? 'Tap &#8634; again to restart the room' : 'Press N again to restart the room'}</div>` : ''}
    <div style="position:fixed;right:calc(16px + env(safe-area-inset-right));top:calc(12px + env(safe-area-inset-top));text-align:right;line-height:1.5">
      <div>Last rise <b>${rise}</b> (${Math.round(state.lastCharge * 100)}% charge)</div>
      <div>Jumps ${state.jumps}${muted ? ' &middot; muted' : ''}</div>
      ${touch.visible() ? '' : `<div>${state.tapMode ? 'Tap-to-charge: ON (T)' : 'Hold to charge (T to toggle)'}</div>`}
      ${state.jump === 'charging' ? `<div>Charge ${pct}%</div>` : ''}</div>
    ${touch.visible() ? '' : `<div style="position:fixed;left:0;right:0;bottom:10px;text-align:center;opacity:.75;font-size:15px">
      WASD/Arrows roll &middot; Hold Space to squash, let go to jump &middot; R last pad &middot; N twice restart &middot; P pause &middot; M mute</div>`}`;
}

const scenes: Record<string, Scene> = {
  title: {
    update() { if (pressed('Enter') || pressed('Space')) { reset(); play(o => sfx.blip(o, 440)); scene = 'play'; } },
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
        if (restartArmed > 0) { restart(state, tuning); clearWraps(); visR = radius(state, tuning); restartArmed = 0; snapCamera(); play(o => sfx.blip(o, 262, 0.7)); }
        else restartArmed = tuning.restartConfirmSeconds;
      }
      restartArmed = Math.max(0, restartArmed - dt);
      const x = (held('ArrowRight', 'KeyD') ? 1 : 0) - (held('ArrowLeft', 'KeyA') ? 1 : 0) + touch.stick.x;
      const z = (held('ArrowDown', 'KeyS') ? 1 : 0) - (held('ArrowUp', 'KeyW') ? 1 : 0) + touch.stick.z;
      update(state, { x, z, jumpDown: held('Space'), jumpPressed: pressed('Space') }, tuning, boxes, dt);
      for (const e of state.events) {
        if (e.type === 'jump') { play(o => sfx.boing(o, e.charge)); everCharged ||= e.charge >= 0.5; }
        if (e.type === 'respawn') { play(o => sfx.blip(o, 330, 0.5)); snapCamera(); }
        if (e.type === 'pickup') { addWrap(e.index); play(o => sfx.pluck(o, e.bands)); }
        if (e.type === 'grow') { growPop = GROW_POP; banner = `${tuning.stages[e.stage].name}!`; bannerTime = BANNER_SECONDS; play(o => sfx.chord(o, e.stage)); }
        if (e.type === 'clear') { scene = 'clear'; play(sfx.fanfare); }
        if (e.type === 'land' && e.speed > 3) { play(o => sfx.thud(o, e.speed)); landSquash = 0.12; }
      }
      const full = charge(state, tuning) >= 1;
      if (full && !wasFull) play(sfx.fullCharge);
      wasFull = full;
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
      if (pressed('Enter') || pressed('Space')) { restart(state, tuning); clearWraps(); visR = radius(state, tuning); snapCamera(); everCharged = false; play(o => sfx.blip(o, 440)); scene = 'play'; }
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
