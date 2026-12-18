// Sound effects, synthesised with Web Audio (no files): a plucked rubber band, a rubbery boing
// for the jump, a soft thud for landings, a stretch creak while charging, and the chords.
// Milestone 4, plan page 2: "Give each pickup a soft pluck. At a threshold, play a chord".

/** Where the effects play: an AudioContext and the master gain (the mute lives there). */
export interface SfxOut {
  ac: AudioContext;
  out: GainNode;
}

const plucks = new Map<number, AudioBuffer>();

/** A Karplus-Strong plucked string at a frequency, rendered once and cached. */
function pluckBuffer(ac: AudioContext, freq: number): AudioBuffer {
  const key = Math.round(freq);
  const hit = plucks.get(key);
  if (hit) return hit;
  const rate = ac.sampleRate, n = Math.floor(rate * 0.6), period = Math.max(2, Math.round(rate / freq));
  const buf = ac.createBuffer(1, n, rate), d = buf.getChannelData(0);
  let seed = key * 2654435761 >>> 0; // deterministic noise burst
  const ring = new Float32Array(period);
  for (let i = 0; i < period; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; ring[i] = (seed / 4294967296) * 2 - 1; }
  for (let i = 0; i < n; i++) {
    const j = i % period, k = (i + 1) % period;
    const v = (ring[j] + ring[k]) * 0.4985;
    ring[j] = v;
    d[i] = v;
  }
  plucks.set(key, buf);
  return buf;
}

/** A plucked band; higher bands pluck higher. */
export function pluck(o: SfxOut, bands: number): void {
  const src = o.ac.createBufferSource(), g = o.ac.createGain();
  src.buffer = pluckBuffer(o.ac, 330 * 2 ** (bands / 12));
  g.gain.value = 0.5;
  src.connect(g).connect(o.out);
  src.start();
}

/** A tone with a pitch slide and a fast decay. */
function tone(o: SfxOut, freq: number, dur: number, type: OscillatorType, vol: number, slide = 1, delay = 0): void {
  const t = o.ac.currentTime + delay, osc = o.ac.createOscillator(), g = o.ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(o.out);
  osc.start(t); osc.stop(t + dur + 0.02);
}

/** The jump: a rubbery boing, longer and higher with more charge. */
export function boing(o: SfxOut, charge: number): void {
  const f = 140 + 160 * charge, dur = 0.18 + 0.2 * charge;
  tone(o, f, dur, 'sine', 0.35, 2.4);
  tone(o, f * 1.5, dur * 0.7, 'triangle', 0.1, 2.0);
}

/** A landing: a short low thud, louder for harder landings. */
export function thud(o: SfxOut, speed: number): void {
  const vol = Math.min(0.45, speed / 25);
  tone(o, 110, 0.12, 'sine', vol, 0.5);
  const n = o.ac.createBufferSource(), f = o.ac.createBiquadFilter(), g = o.ac.createGain();
  const len = Math.floor(o.ac.sampleRate * 0.06), buf = o.ac.createBuffer(1, len, o.ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (((i * 7919) % 2000) / 1000 - 1) * (1 - i / len);
  n.buffer = buf; f.type = 'lowpass'; f.frequency.value = 600; g.gain.value = vol * 0.6;
  n.connect(f).connect(g).connect(o.out); n.start();
}

/** A stretch creak at the moment the charge fills. */
export function fullCharge(o: SfxOut): void {
  tone(o, 520, 0.12, 'triangle', 0.15, 1.3);
}

/** A major chord at a growth threshold, higher for the bigger stage. */
export function chord(o: SfxOut, stage: number): void {
  const root = 262 * 2 ** ((stage * 5) / 12);
  [0, 4, 7, 12].forEach((k, i) => tone(o, root * 2 ** (k / 12), 1.0, 'triangle', 0.16, 1, i * 0.04));
}

/** The clear: a rising arpeggio. */
export function fanfare(o: SfxOut): void {
  [0, 4, 7, 12, 16, 19, 24].forEach((k, i) => tone(o, 392 * 2 ** (k / 12), 0.5, 'triangle', 0.16, 1, i * 0.08));
}

/** A small blip for menus, respawns and the restart. */
export function blip(o: SfxOut, freq: number, slide = 1): void {
  tone(o, freq, 0.15, 'sine', 0.2, slide);
}
