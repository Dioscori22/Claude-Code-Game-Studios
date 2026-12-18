// Touch controls for phones and tablets: a floating joystick on the left half of the screen
// for rolling, a hold-to-charge jump button on the right, and small buttons for back to the
// last pad, the full restart (tap twice), sound on/off and pause. They feed the same key sets the keyboard does, so the rules see one input.
// Shown on the first touch, or at load on a device whose main pointer is coarse.

/** What main.ts gives the touch layer: its key sets and a way to ask the current scene. */
export interface TouchHost {
  /** Keys held down (KeyboardEvent.code), shared with the keyboard. */
  down: Set<string>;
  /** Keys that went down this step. */
  hit: Set<string>;
  /** The scene name, so a tap on the title starts the game. */
  scene(): string;
  /** Unlocks audio on a gesture (iOS needs it). */
  gesture(): void;
}

/** The analog stick: x right, z toward the camera, each -1..1. */
export interface Stick {
  x: number;
  z: number;
}

/** The joystick's travel in CSS pixels: a full push at this distance from the touch point. */
const STICK_RADIUS = 56;
const STICK_DEADZONE = 0.12;

/** Builds the touch layer on the page and returns the live stick. */
export function installTouch(host: TouchHost): { stick: Stick; visible(): boolean } {
  const stick: Stick = { x: 0, z: 0 };
  const layer = document.createElement('div');
  layer.style.cssText = `position:fixed;inset:0;display:none;touch-action:none;user-select:none;
    -webkit-user-select:none;-webkit-touch-callout:none;z-index:2`;
  document.body.appendChild(layer);

  // Joystick: appears where the left thumb lands.
  const pad = document.createElement('div');
  pad.style.cssText = 'position:absolute;left:0;top:0;bottom:0;width:55%;touch-action:none';
  const base = document.createElement('div');
  const knob = document.createElement('div');
  base.style.cssText = `position:absolute;width:${STICK_RADIUS * 2}px;height:${STICK_RADIUS * 2}px;margin:-${STICK_RADIUS}px 0 0 -${STICK_RADIUS}px;
    border-radius:50%;border:3px solid #fff8;background:#0003;display:none;pointer-events:none`;
  knob.style.cssText = `position:absolute;width:56px;height:56px;margin:-28px 0 0 -28px;border-radius:50%;
    background:#fffc;box-shadow:0 2px 6px #0006;display:none;pointer-events:none`;
  const hint = document.createElement('div');
  hint.textContent = 'Drag to roll';
  hint.style.cssText = `position:absolute;left:calc(24px + env(safe-area-inset-left));bottom:calc(24px + env(safe-area-inset-bottom));
    color:#fffa;font:15px system-ui,sans-serif;pointer-events:none`;
  pad.append(hint, base, knob);
  let stickId = -1, ox = 0, oy = 0;
  const place = (el: HTMLElement, x: number, y: number): void => { el.style.left = `${x}px`; el.style.top = `${y}px`; };
  pad.addEventListener('pointerdown', e => {
    host.gesture();
    if (host.scene() !== 'play') { host.hit.add('Enter'); host.hit.add('KeyP'); return; }
    if (stickId !== -1) return;
    stickId = e.pointerId; ox = e.clientX; oy = e.clientY;
    capture(pad, e.pointerId);
    place(base, ox, oy); place(knob, ox, oy);
    base.style.display = knob.style.display = 'block'; hint.style.display = 'none';
    e.preventDefault();
  });
  pad.addEventListener('pointermove', e => {
    if (e.pointerId !== stickId) return;
    let dx = (e.clientX - ox) / STICK_RADIUS, dy = (e.clientY - oy) / STICK_RADIUS;
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    const live = len < STICK_DEADZONE ? 0 : 1;
    stick.x = dx * live; stick.z = dy * live;
    place(knob, ox + dx * STICK_RADIUS, oy + dy * STICK_RADIUS);
  });
  const endStick = (e: PointerEvent): void => {
    if (e.pointerId !== stickId) return;
    stickId = -1; stick.x = stick.z = 0;
    base.style.display = knob.style.display = 'none';
  };
  pad.addEventListener('pointerup', endStick);
  pad.addEventListener('pointercancel', endStick);

  // Jump: hold to squash, let go to jump. It is Space, so tap = hop and 0.6 s = full.
  const jump = button('JUMP', `right:calc(28px + env(safe-area-inset-right));bottom:calc(28px + env(safe-area-inset-bottom));
    width:112px;height:112px;font-size:20px;background:#ffd34dcc;color:#3a2a00`);
  let jumpId = -1;
  jump.addEventListener('pointerdown', e => {
    host.gesture();
    if (host.scene() !== 'play') { host.hit.add('Enter'); host.hit.add('KeyP'); return; }
    jumpId = e.pointerId; capture(jump, e.pointerId);
    host.down.add('Space'); host.hit.add('Space');
    jump.style.transform = 'scale(0.92)';
    e.preventDefault();
  });
  const endJump = (e: PointerEvent): void => {
    if (e.pointerId !== jumpId) return;
    jumpId = -1; host.down.delete('Space'); jump.style.transform = '';
  };
  jump.addEventListener('pointerup', endJump);
  jump.addEventListener('pointercancel', endJump);

  // Small buttons along the top: back to the last pad, full restart, sound, pause.
  const row = document.createElement('div');
  row.className = 'touch-row';
  row.style.cssText = 'position:absolute;left:50%;transform:translateX(-50%);display:flex;gap:8px';
  const css = document.createElement('style'); // below the HUD on a tall screen, beside it on a wide one
  css.textContent = `.touch-row{top:calc(10px + env(safe-area-inset-top))}
    @media (orientation: portrait){.touch-row{top:calc(118px + env(safe-area-inset-top))}}`;
  document.head.appendChild(css);
  for (const [text, code] of [['R', 'KeyR'], ['\u21ba', 'KeyN'], ['\u266a', 'KeyM'], ['II', 'KeyP']] as const) {
    const b = button(text, 'position:static;width:44px;height:44px;font-size:17px;background:#0006;color:#fff');
    b.dataset.code = code;
    b.addEventListener('pointerdown', e => { host.gesture(); host.hit.add(code); e.preventDefault(); });
    row.appendChild(b);
  }

  layer.append(pad, jump, row);
  /** Keeps a finger's moves and lift on its control even after it slides off; never throws. */
  function capture(el: HTMLElement, id: number): void {
    try { el.setPointerCapture(id); } catch { /* the pointer is already gone */ }
  }
  function button(text: string, css: string): HTMLDivElement {
    const b = document.createElement('div');
    b.textContent = text;
    b.style.cssText = `position:absolute;display:flex;align-items:center;justify-content:center;border-radius:50%;
      font-family:system-ui,sans-serif;font-weight:800;touch-action:none;border:2px solid #fff6;${css}`;
    return b;
  }

  // Show on a coarse pointer at load, or the first time anything is touched.
  let shown = false;
  const show = (): void => { if (!shown) { shown = true; layer.style.display = 'block'; } };
  if (matchMedia('(pointer: coarse)').matches) show();
  addEventListener('pointerdown', e => { if (e.pointerType === 'touch') show(); }, { capture: true });
  // No pinch zoom, double-tap zoom or long-press menu while playing.
  addEventListener('gesturestart', e => e.preventDefault());
  addEventListener('contextmenu', e => { if (shown) e.preventDefault(); });

  return { stick, visible: () => shown };
}
