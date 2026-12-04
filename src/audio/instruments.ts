/**
 * Procedural instruments: oscillators, a noise buffer made once, envelopes and filters. Every
 * function plays one sound at audio time `t` (seconds on the context clock). Ambient and minimal:
 * felt-piano and soft-mallet voices, slow pads, slim metal bells, low-passed noise, no hard edges.
 * Everything is routed through the engine's gentle reverb. Samples can replace these later behind
 * the same signatures.
 */
import type { AudioEngine, Voice } from './engine';
import { midiToFreq } from './music';

const FLOOR = 0.0001;

function env(ctx: AudioContext, v: Voice, t: number, peak: number, attack: number, decay: number): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(FLOOR, t);
  g.gain.linearRampToValueAtTime(Math.max(FLOOR * 2, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(FLOOR, t + attack + decay);
  g.connect(v.out);
  return g;
}

function osc(ctx: AudioContext, v: Voice, type: OscillatorType, f: number, t: number, dur: number, dest: AudioNode): OscillatorNode {
  const o = v.add(ctx.createOscillator());
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  o.connect(dest);
  o.start(t);
  o.stop(t + dur + 0.05);
  return o;
}

function noiseSrc(e: AudioEngine, v: Voice, t: number, dur: number): AudioBufferSourceNode | null {
  const ctx = e.ctx!;
  const buf = e.noise();
  if (!buf) return null;
  const s = v.add(ctx.createBufferSource());
  s.buffer = buf;
  s.loop = true;
  s.start(t, 0);
  s.stop(t + dur + 0.05);
  return s;
}

/** A low-pass filter feeding `dest`; returns the filter (connect sources to it). */
function lowpass(ctx: AudioContext, freq: number, dest: AudioNode, q = 0.7): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = freq;
  f.Q.value = q;
  f.connect(dest);
  return f;
}

/** Route an envelope into a low-pass instead of straight to the voice. */
function envTo(ctx: AudioContext, v: Voice, t: number, peak: number, attack: number, decay: number, dest: AudioNode): GainNode {
  const g = env(ctx, v, t, peak, attack, decay);
  g.disconnect();
  g.connect(dest);
  return g;
}

type Fn<A extends unknown[] = []> = (e: AudioEngine, t: number, ...a: A) => void;

/** Felt piano: a soft hammer on a sine, a faint octave and a slightly detuned twin for warmth. */
export const marimba: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 1.4);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const lp = lowpass(ctx, Math.min(f * 5, 2600), v.out);
  osc(ctx, v, 'sine', f, t, 1.3, envTo(ctx, v, t, 0.4 * vel, 0.012, 1.1, lp));
  osc(ctx, v, 'sine', f * 1.003, t, 1.2, envTo(ctx, v, t, 0.14 * vel, 0.014, 1.0, lp));
  osc(ctx, v, 'sine', f * 2, t, 0.6, envTo(ctx, v, t, 0.1 * vel, 0.01, 0.45, lp));
  osc(ctx, v, 'triangle', f * 3, t, 0.25, envTo(ctx, v, t, 0.035 * vel, 0.008, 0.2, lp));
};

/** A gliding note: a soft pad swell that settles into the pitch. */
export const glide: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 1.0);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const lp = lowpass(ctx, 1500, v.out);
  const o = osc(ctx, v, 'triangle', f * 0.94, t, 0.9, envTo(ctx, v, t, 0.26 * vel, 0.07, 0.75, lp));
  o.frequency.exponentialRampToValueAtTime(f, t + 0.16);
  osc(ctx, v, 'sine', f / 2, t, 0.8, envTo(ctx, v, t, 0.1 * vel, 0.08, 0.6, lp));
};

/** Two notes falling, softly. */
export const fall2: Fn<[number, number, number]> = (e, t, m1, m2, vel) => {
  const v = e.voice(t, 1.0);
  if (!v) return;
  const ctx = e.ctx!;
  const lp = lowpass(ctx, 1800, v.out);
  osc(ctx, v, 'sine', midiToFreq(m1), t, 0.5, envTo(ctx, v, t, 0.3 * vel, 0.01, 0.4, lp));
  osc(ctx, v, 'sine', midiToFreq(m2), t + 0.14, 0.7, envTo(ctx, v, t + 0.14, 0.3 * vel, 0.01, 0.6, lp));
};

/** One note of the lift's rising arpeggio: a small soft mallet. */
export const arp: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 0.7);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const lp = lowpass(ctx, 2400, v.out);
  osc(ctx, v, 'sine', f, t, 0.6, envTo(ctx, v, t, 0.26 * vel, 0.006, 0.5, lp));
  osc(ctx, v, 'sine', f * 2, t, 0.3, envTo(ctx, v, t, 0.07 * vel, 0.004, 0.22, lp));
};

/** Low, round boom of the cannon: a falling sine and a breath of very low noise. No bang. */
export const boom: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 1.0);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const o = osc(ctx, v, 'sine', f * 1.8, t, 0.9, env(ctx, v, t, 0.62 * vel, 0.012, 0.8));
  o.frequency.exponentialRampToValueAtTime(Math.max(30, f * 0.7), t + 0.5);
  const n = noiseSrc(e, v, t, 0.4);
  if (n) {
    const lp = lowpass(ctx, 220, v.out);
    const g = ctx.createGain();
    g.gain.setValueAtTime(FLOOR, t);
    g.gain.linearRampToValueAtTime(0.3 * vel, t + 0.03);
    g.gain.exponentialRampToValueAtTime(FLOOR, t + 0.4);
    n.connect(g);
    g.connect(lp);
  }
};

/** A plucked note on landing: felt, short. */
export const pluck: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 0.8);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(2200, t);
  lp.frequency.exponentialRampToValueAtTime(420, t + 0.3);
  lp.connect(v.out);
  osc(ctx, v, 'triangle', f, t, 0.6, envTo(ctx, v, t, 0.34 * vel, 0.006, 0.5, lp));
  osc(ctx, v, 'sine', f * 2, t, 0.3, envTo(ctx, v, t, 0.08 * vel, 0.006, 0.2, lp));
};

/** The trampoline: a soft upward tone that blooms and settles. Quiet, no cartoon wobble. */
export const boing: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 0.9);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const lp = lowpass(ctx, 1800, v.out);
  const o = osc(ctx, v, 'sine', f * 0.84, t, 0.8, envTo(ctx, v, t, 0.34 * vel, 0.02, 0.65, lp));
  o.frequency.exponentialRampToValueAtTime(f * 1.25, t + 0.14);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.4);
  osc(ctx, v, 'sine', f * 2, t + 0.04, 0.4, envTo(ctx, v, t + 0.04, 0.06 * vel, 0.03, 0.3, lp));
};

/** Catcher chime: a soft glass bell with a few inharmonic overtones. */
export const chime: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 1.8);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  osc(ctx, v, 'sine', f, t, 1.7, env(ctx, v, t, 0.3 * vel, 0.006, 1.6));
  osc(ctx, v, 'sine', f * 2.01, t, 1.0, env(ctx, v, t, 0.1 * vel, 0.006, 0.9));
  osc(ctx, v, 'sine', f * 3.2, t, 0.3, env(ctx, v, t, 0.04 * vel, 0.004, 0.25));
};

/** A warm, slow chord pad (the goal's resolution): sines and soft triangles, long and quiet. */
export const chord: Fn<[number[], number]> = (e, t, midis, vel) => {
  const v = e.voice(t, 3.2);
  if (!v) return;
  const ctx = e.ctx!;
  const lp = lowpass(ctx, 1400, v.out);
  for (const m of midis) {
    const g = envTo(ctx, v, t, 0.17 * vel, 0.22, 2.6, lp);
    osc(ctx, v, 'sine', midiToFreq(m), t, 2.9, g);
    osc(ctx, v, 'triangle', midiToFreq(m) * 1.002, t, 2.9, envTo(ctx, v, t, 0.04 * vel, 0.3, 2.4, lp));
    osc(ctx, v, 'sine', midiToFreq(m) / 2, t, 2.9, g);
  }
};

/** Slim metal bell (the level's bells): clear, a little glassy, ringing long. */
export const bell: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 2.2);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  osc(ctx, v, 'sine', f, t, 2.1, env(ctx, v, t, 0.34 * vel, 0.003, 2.0));
  osc(ctx, v, 'sine', f * 2.76, t, 0.8, env(ctx, v, t, 0.12 * vel, 0.002, 0.7));
  osc(ctx, v, 'sine', f * 5.4, t, 0.25, env(ctx, v, t, 0.04 * vel, 0.001, 0.2));
};

/** Splash: a soft wash of filtered noise that sweeps down, with a few quiet droplets. */
export const splash: Fn<[number]> = (e, t, vel) => {
  const v = e.voice(t, 1.1);
  if (!v) return;
  const ctx = e.ctx!;
  const n = noiseSrc(e, v, t, 0.9);
  if (n) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.7;
    bp.frequency.setValueAtTime(1800, t);
    bp.frequency.exponentialRampToValueAtTime(380, t + 0.7);
    n.connect(bp);
    bp.connect(env(ctx, v, t, 0.34 * vel, 0.03, 0.75));
  }
  [700, 940, 620].forEach((f, i) => {
    const ts = t + 0.12 + i * 0.09;
    const o = osc(ctx, v, 'sine', f, ts, 0.14, env(ctx, v, ts, 0.06 * vel, 0.004, 0.1));
    o.frequency.exponentialRampToValueAtTime(f * 1.4, ts + 0.09);
  });
};

/** Hitting a wall: a dull stone knock, short and low. */
export const bonk: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 0.6);
  if (!v) return;
  const ctx = e.ctx!;
  const o = osc(ctx, v, 'sine', 170, t, 0.3, env(ctx, v, t, 0.6 * vel, 0.004, 0.22));
  o.frequency.exponentialRampToValueAtTime(70, t + 0.16);
  const n = noiseSrc(e, v, t, 0.06);
  if (n) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 600;
    n.connect(bp);
    bp.connect(env(ctx, v, t, 0.2 * vel, 0.002, 0.05));
  }
  osc(ctx, v, 'sine', midiToFreq(midi) / 2, t + 0.02, 0.4, env(ctx, v, t + 0.02, 0.12 * vel, 0.01, 0.3));
};

/** Soft thud when the marble lands on the ground. */
export const thud: Fn<[number]> = (e, t, vel) => {
  const v = e.voice(t, 0.5);
  if (!v) return;
  const ctx = e.ctx!;
  const o = osc(ctx, v, 'sine', 110, t, 0.35, env(ctx, v, t, 0.5 * vel, 0.006, 0.26));
  o.frequency.exponentialRampToValueAtTime(52, t + 0.24);
};

/** A faint breath of something falling. */
export const whistle: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 0.8);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const lp = lowpass(ctx, 1600, v.out);
  const o = osc(ctx, v, 'sine', f, t, 0.7, envTo(ctx, v, t, 0.1 * vel, 0.1, 0.5, lp));
  o.frequency.exponentialRampToValueAtTime(f * 0.6, t + 0.65);
};

/** Slow motion: a soft air swell in, a softer exhale out. */
export const whoosh: Fn<[boolean]> = (e, t, tail) => {
  const v = e.voice(t, 1.2);
  if (!v) return;
  const ctx = e.ctx!;
  const n = noiseSrc(e, v, t, 1.0);
  if (!n) return;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.1;
  if (tail) {
    bp.frequency.setValueAtTime(1200, t);
    bp.frequency.exponentialRampToValueAtTime(260, t + 0.6);
  } else {
    bp.frequency.setValueAtTime(220, t);
    bp.frequency.exponentialRampToValueAtTime(1300, t + 0.5);
    bp.frequency.exponentialRampToValueAtTime(520, t + 0.9);
  }
  n.connect(bp);
  bp.connect(env(ctx, v, t, tail ? 0.1 : 0.17, tail ? 0.05 : 0.3, tail ? 0.5 : 0.6));
};

/** Soft intro note when the marble starts. */
export const startNote: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 1.2);
  if (!v) return;
  const ctx = e.ctx!;
  const lp = lowpass(ctx, 1400, v.out);
  osc(ctx, v, 'sine', midiToFreq(midi), t, 1.1, envTo(ctx, v, t, 0.26 * vel, 0.05, 0.95, lp));
  osc(ctx, v, 'sine', midiToFreq(midi) / 2, t, 1.1, envTo(ctx, v, t, 0.1 * vel, 0.06, 0.9, lp));
};

/** A miss: one soft low tone that sinks a little. No jingle, no cartoon sigh. */
export const aww: Fn<[number, number, number]> = (e, t, m1, m2, vel) => {
  const v = e.voice(t, 1.4);
  if (!v) return;
  const ctx = e.ctx!;
  const lp = lowpass(ctx, 700, v.out);
  const f1 = midiToFreq(m1) / 2;
  const f2 = midiToFreq(m2) / 2;
  const o = osc(ctx, v, 'sine', f1, t, 1.2, envTo(ctx, v, t, 0.32 * vel, 0.08, 1.0, lp));
  o.frequency.setValueAtTime(f1, t + 0.1);
  o.frequency.exponentialRampToValueAtTime(f2, t + 0.7);
  osc(ctx, v, 'triangle', f1, t, 1.0, envTo(ctx, v, t, 0.06 * vel, 0.1, 0.8, lp));
};

/** The goal's resolution: the home chord opening upward, one soft voice after another, then ringing out. */
export const fanfare: Fn<[number[], number]> = (e, t, midis, vel) => {
  const v = e.voice(t, 3.4);
  if (!v) return;
  const ctx = e.ctx!;
  const lp = lowpass(ctx, 2000, v.out);
  midis.forEach((m, i) => {
    const ts = t + i * 0.22;
    const last = i === midis.length - 1;
    const g = envTo(ctx, v, ts, (last ? 0.2 : 0.16) * vel, 0.06, last ? 2.6 : 1.8, lp);
    osc(ctx, v, 'sine', midiToFreq(m), ts, last ? 2.8 : 2.0, g);
    osc(ctx, v, 'sine', midiToFreq(m) * 2, ts, 1.2, envTo(ctx, v, ts, 0.04 * vel, 0.05, 0.9, lp));
  });
};

/** Mark ping on the Solved sheet: a small clear note. */
export const starPing: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 1.2);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  osc(ctx, v, 'sine', f, t, 1.1, env(ctx, v, t, 0.26 * vel, 0.004, 1.0));
  osc(ctx, v, 'sine', f * 2.01, t, 0.5, env(ctx, v, t, 0.08 * vel, 0.003, 0.4));
};

/** UI sounds: tap (button), place, erase, turn. Quiet and short. */
export const uiTap: Fn = (e, t) => {
  const v = e.voice(t, 0.15);
  if (!v) return;
  const ctx = e.ctx!;
  osc(ctx, v, 'sine', 540, t, 0.1, env(ctx, v, t, 0.14, 0.004, 0.07));
};
export const popUp: Fn = (e, t) => {
  const v = e.voice(t, 0.25);
  if (!v) return;
  const ctx = e.ctx!;
  const o = osc(ctx, v, 'sine', 300, t, 0.2, env(ctx, v, t, 0.26, 0.006, 0.14));
  o.frequency.exponentialRampToValueAtTime(520, t + 0.09);
};
export const popDown: Fn = (e, t) => {
  const v = e.voice(t, 0.25);
  if (!v) return;
  const ctx = e.ctx!;
  const o = osc(ctx, v, 'sine', 520, t, 0.2, env(ctx, v, t, 0.22, 0.006, 0.14));
  o.frequency.exponentialRampToValueAtTime(260, t + 0.1);
};
export const uiClick: Fn = (e, t) => {
  const v = e.voice(t, 0.1);
  if (!v) return;
  const ctx = e.ctx!;
  osc(ctx, v, 'sine', 900, t, 0.06, env(ctx, v, t, 0.14, 0.002, 0.035));
};

// ---- marble sound sets: the same tune in another timbre --------------------------------------

/** Steel tine: a kalimba-like pluck, dry and bright with a short metallic overtone. */
export const steelTine: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 1.1);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const lp = lowpass(ctx, 3600, v.out);
  osc(ctx, v, 'sine', f, t, 1.0, envTo(ctx, v, t, 0.34 * vel, 0.002, 0.8, lp));
  osc(ctx, v, 'sine', f * 5.4, t, 0.3, envTo(ctx, v, t, 0.1 * vel, 0.001, 0.15, lp));
  osc(ctx, v, 'sine', f * 2.01, t, 0.5, envTo(ctx, v, t, 0.07 * vel, 0.002, 0.35, lp));
};

/** Obsidian pad: dark, slow, two detuned triangles through a closing low-pass over a sub sine. */
export const obsidianPad: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 1.6);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 1.2;
  lp.frequency.setValueAtTime(1100, t);
  lp.frequency.exponentialRampToValueAtTime(380, t + 0.9);
  lp.connect(v.out);
  osc(ctx, v, 'triangle', f * 0.997, t, 1.5, envTo(ctx, v, t, 0.24 * vel, 0.04, 1.3, lp));
  osc(ctx, v, 'triangle', f * 1.004, t, 1.5, lp);
  osc(ctx, v, 'sine', f / 2, t, 1.5, envTo(ctx, v, t, 0.18 * vel, 0.05, 1.2, lp));
};

/** Porcelain bell: small, high and clear, with a thin partial and a long quiet ring. */
export const porcelainBell: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 1.8);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  osc(ctx, v, 'sine', f, t, 1.7, env(ctx, v, t, 0.28 * vel, 0.002, 1.6));
  osc(ctx, v, 'sine', f * 2.4, t, 0.9, env(ctx, v, t, 0.1 * vel, 0.002, 0.8));
  osc(ctx, v, 'sine', f * 5.95, t, 0.25, env(ctx, v, t, 0.04 * vel, 0.001, 0.2));
};

/** Brass bell: a warm, fuller struck bell with a soft octave below. */
export const brassBell: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 2.2);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const lp = lowpass(ctx, 3000, v.out);
  osc(ctx, v, 'sine', f, t, 2.0, envTo(ctx, v, t, 0.3 * vel, 0.003, 1.9, lp));
  osc(ctx, v, 'sine', f * 2.01, t, 1.4, envTo(ctx, v, t, 0.15 * vel, 0.003, 1.2, lp));
  osc(ctx, v, 'sine', f * 2.76, t, 0.8, envTo(ctx, v, t, 0.09 * vel, 0.002, 0.7, lp));
  osc(ctx, v, 'sine', f / 2, t, 1.2, envTo(ctx, v, t, 0.1 * vel, 0.006, 1.0, lp));
};

/** Aurora shimmer: three slightly detuned sines with a slow tremolo, like light on water. */
export const auroraShimmer: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 1.8);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const lp = lowpass(ctx, 2600, v.out);
  const amp = ctx.createGain();
  amp.gain.value = 1;
  amp.connect(lp);
  const depth = ctx.createGain();
  depth.gain.value = 0.35;
  osc(ctx, v, 'sine', 4.2, t, 1.7, depth);
  depth.connect(amp.gain);
  for (const [mul, vol] of [[1, 0.26], [1.006, 0.16], [0.994, 0.16], [2, 0.07]] as const) {
    osc(ctx, v, 'sine', f * mul, t, 1.7, envTo(ctx, v, t, vol * vel, 0.03, 1.5, amp));
  }
};

export const TIMBRES: Record<'steelTine' | 'obsidianPad' | 'porcelainBell' | 'brassBell' | 'auroraShimmer', Fn<[number, number]>> = {
  steelTine,
  obsidianPad,
  porcelainBell,
  brassBell,
  auroraShimmer,
};
