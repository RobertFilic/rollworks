/**
 * Procedural instruments: oscillators, a noise buffer made once, envelopes and filters. Every
 * function plays one sound at audio time `t` (seconds on the context clock). Warm and soft:
 * sines and triangles, low-passed noise, no hard edges. Samples can replace these later behind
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

type Fn<A extends unknown[] = []> = (e: AudioEngine, t: number, ...a: A) => void;

/** Soft wooden marimba tick: a sine with a quick woody overtone. */
export const marimba: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 0.5);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  osc(ctx, v, 'sine', f, t, 0.5, env(ctx, v, t, 0.5 * vel, 0.004, 0.42));
  osc(ctx, v, 'sine', f * 4, t, 0.1, env(ctx, v, t, 0.12 * vel, 0.002, 0.07));
};

/** A gliding note: slides up into the pitch. */
export const glide: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 0.6);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const o = osc(ctx, v, 'triangle', f * 0.89, t, 0.6, env(ctx, v, t, 0.4 * vel, 0.02, 0.5));
  o.frequency.exponentialRampToValueAtTime(f, t + 0.14);
};

/** Two notes falling. */
export const fall2: Fn<[number, number, number]> = (e, t, m1, m2, vel) => {
  const v = e.voice(t, 0.6);
  if (!v) return;
  const ctx = e.ctx!;
  osc(ctx, v, 'sine', midiToFreq(m1), t, 0.3, env(ctx, v, t, 0.4 * vel, 0.005, 0.25));
  osc(ctx, v, 'sine', midiToFreq(m2), t + 0.13, 0.4, env(ctx, v, t + 0.13, 0.4 * vel, 0.005, 0.35));
};

/** One note of the lift's rising arpeggio: a bright little pluck. */
export const arp: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 0.35);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  osc(ctx, v, 'triangle', f, t, 0.35, env(ctx, v, t, 0.3 * vel, 0.004, 0.25));
  osc(ctx, v, 'sine', f * 2, t, 0.2, env(ctx, v, t, 0.1 * vel, 0.004, 0.15));
};

/** Low boom of the cannon: a falling sine and a puff of low noise. */
export const boom: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 0.7);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const o = osc(ctx, v, 'sine', f * 2.2, t, 0.6, env(ctx, v, t, 0.9 * vel, 0.006, 0.55));
  o.frequency.exponentialRampToValueAtTime(Math.max(30, f * 0.7), t + 0.4);
  const n = noiseSrc(e, v, t, 0.2);
  if (n) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 400;
    n.connect(lp);
    lp.connect(env(ctx, v, t, 0.5 * vel, 0.004, 0.16));
  }
};

/** A plucked note on landing. */
export const pluck: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 0.5);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(3200, t);
  lp.frequency.exponentialRampToValueAtTime(500, t + 0.25);
  lp.connect(env(ctx, v, t, 0.55 * vel, 0.003, 0.4));
  osc(ctx, v, 'triangle', f, t, 0.5, lp);
  osc(ctx, v, 'sawtooth', f * 1.003, t, 0.5, lp);
};

/** Cartoon boing: the pitch bends up, then wobbles down. */
export const boing: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 0.6);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const o = osc(ctx, v, 'sine', f * 0.8, t, 0.6, env(ctx, v, t, 0.5 * vel, 0.01, 0.5));
  o.frequency.exponentialRampToValueAtTime(f * 1.9, t + 0.09);
  o.frequency.exponentialRampToValueAtTime(f * 0.9, t + 0.28);
  o.frequency.exponentialRampToValueAtTime(f * 1.15, t + 0.4);
  osc(ctx, v, 'triangle', f * 2, t, 0.3, env(ctx, v, t, 0.1 * vel, 0.01, 0.2));
};

/** Catcher chime: a soft bell with inharmonic overtones. */
export const chime: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 1.4);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  osc(ctx, v, 'sine', f, t, 1.3, env(ctx, v, t, 0.4 * vel, 0.005, 1.2));
  osc(ctx, v, 'sine', f * 2.01, t, 0.8, env(ctx, v, t, 0.18 * vel, 0.005, 0.7));
  osc(ctx, v, 'sine', f * 3.2, t, 0.3, env(ctx, v, t, 0.08 * vel, 0.003, 0.25));
};

/** A warm chord (the goal's resolution). */
export const chord: Fn<[number[], number]> = (e, t, midis, vel) => {
  const v = e.voice(t, 1.8);
  if (!v) return;
  const ctx = e.ctx!;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2200;
  lp.connect(v.out);
  for (const m of midis) {
    const g = env(ctx, v, t, 0.24 * vel, 0.03, 1.5);
    g.disconnect();
    g.connect(lp);
    osc(ctx, v, 'triangle', midiToFreq(m), t, 1.6, g);
    osc(ctx, v, 'sine', midiToFreq(m) / 2, t, 1.6, g);
  }
};

/** Glockenspiel bell: bright, clear, ringing. */
export const bell: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 1.5);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  osc(ctx, v, 'sine', f, t, 1.4, env(ctx, v, t, 0.45 * vel, 0.002, 1.3));
  osc(ctx, v, 'sine', f * 3, t, 0.5, env(ctx, v, t, 0.2 * vel, 0.001, 0.4));
  osc(ctx, v, 'sine', f * 5.4, t, 0.2, env(ctx, v, t, 0.07 * vel, 0.001, 0.12));
};

/** Splash: a burst of filtered noise that sweeps down, plus a few droplets. */
export const splash: Fn<[number]> = (e, t, vel) => {
  const v = e.voice(t, 1);
  if (!v) return;
  const ctx = e.ctx!;
  const n = noiseSrc(e, v, t, 0.8);
  if (n) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(2600, t);
    bp.frequency.exponentialRampToValueAtTime(500, t + 0.6);
    n.connect(bp);
    bp.connect(env(ctx, v, t, 0.55 * vel, 0.02, 0.6));
  }
  const drops = [820, 1100, 700, 950];
  drops.forEach((f, i) => {
    const ts = t + 0.1 + i * 0.07;
    const o = osc(ctx, v, 'sine', f, ts, 0.12, env(ctx, v, ts, 0.12 * vel, 0.003, 0.09));
    o.frequency.exponentialRampToValueAtTime(f * 1.6, ts + 0.08);
  });
};

/** Bonk: a wooden thunk, then a cartoon "doink". */
export const bonk: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 0.7);
  if (!v) return;
  const ctx = e.ctx!;
  const o = osc(ctx, v, 'sine', 200, t, 0.2, env(ctx, v, t, 0.7 * vel, 0.003, 0.14));
  o.frequency.exponentialRampToValueAtTime(80, t + 0.12);
  const n = noiseSrc(e, v, t, 0.05);
  if (n) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    n.connect(bp);
    bp.connect(env(ctx, v, t, 0.3 * vel, 0.002, 0.04));
  }
  const f = midiToFreq(midi + 12) * 1.5;
  const d = osc(ctx, v, 'sine', f, t + 0.07, 0.4, env(ctx, v, t + 0.07, 0.3 * vel, 0.005, 0.3));
  d.frequency.setValueAtTime(f, t + 0.07);
  d.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.36);
};

/** Soft thud when the marble lands on the ground. */
export const thud: Fn<[number]> = (e, t, vel) => {
  const v = e.voice(t, 0.4);
  if (!v) return;
  const ctx = e.ctx!;
  const o = osc(ctx, v, 'sine', 120, t, 0.3, env(ctx, v, t, 0.6 * vel, 0.004, 0.22));
  o.frequency.exponentialRampToValueAtTime(55, t + 0.2);
};

/** Soft whistle of something falling. */
export const whistle: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 0.7);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const o = osc(ctx, v, 'sine', f, t, 0.6, env(ctx, v, t, 0.18 * vel, 0.08, 0.45));
  o.frequency.exponentialRampToValueAtTime(f * 0.5, t + 0.55);
};

/** Whoosh: a noise sweep that rises and falls. Used for the slow-motion moment. */
export const whoosh: Fn<[boolean]> = (e, t, tail) => {
  const v = e.voice(t, 0.9);
  if (!v) return;
  const ctx = e.ctx!;
  const n = noiseSrc(e, v, t, 0.8);
  if (!n) return;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.6;
  if (tail) {
    bp.frequency.setValueAtTime(1800, t);
    bp.frequency.exponentialRampToValueAtTime(300, t + 0.5);
  } else {
    bp.frequency.setValueAtTime(250, t);
    bp.frequency.exponentialRampToValueAtTime(2000, t + 0.4);
    bp.frequency.exponentialRampToValueAtTime(700, t + 0.75);
  }
  n.connect(bp);
  bp.connect(env(ctx, v, t, tail ? 0.18 : 0.3, tail ? 0.03 : 0.22, tail ? 0.4 : 0.5));
};

/** Soft intro note when the marble starts. */
export const startNote: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 0.8);
  if (!v) return;
  const ctx = e.ctx!;
  osc(ctx, v, 'sine', midiToFreq(midi), t, 0.8, env(ctx, v, t, 0.3 * vel, 0.03, 0.6));
};

/** Gentle "aww": two soft notes stepping down. Kind, not sad. */
export const aww: Fn<[number, number, number]> = (e, t, m1, m2, vel) => {
  const v = e.voice(t, 0.9);
  if (!v) return;
  const ctx = e.ctx!;
  const a = osc(ctx, v, 'sine', midiToFreq(m1), t, 0.4, env(ctx, v, t, 0.3 * vel, 0.03, 0.3));
  a.frequency.exponentialRampToValueAtTime(midiToFreq(m1) * 0.97, t + 0.3);
  const b = osc(ctx, v, 'sine', midiToFreq(m2), t + 0.22, 0.6, env(ctx, v, t + 0.22, 0.3 * vel, 0.03, 0.5));
  b.frequency.exponentialRampToValueAtTime(midiToFreq(m2) * 0.96, t + 0.7);
};

/** A short, happy rising fanfare. */
export const fanfare: Fn<[number[], number]> = (e, t, midis, vel) => {
  const v = e.voice(t, 1.6);
  if (!v) return;
  const ctx = e.ctx!;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 3200;
  lp.connect(v.out);
  midis.forEach((m, i) => {
    const ts = t + i * 0.1;
    const last = i === midis.length - 1;
    const g = env(ctx, v, ts, 0.3 * vel, 0.01, last ? 1.0 : 0.25);
    g.disconnect();
    g.connect(lp);
    osc(ctx, v, 'triangle', midiToFreq(m), ts, last ? 1.1 : 0.3, g);
    osc(ctx, v, 'sine', midiToFreq(m) * 2, ts, last ? 1.1 : 0.3, g);
  });
};

/** Star ping: a short sparkly note. */
export const starPing: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 0.9);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  osc(ctx, v, 'sine', f, t, 0.8, env(ctx, v, t, 0.4 * vel, 0.002, 0.7));
  osc(ctx, v, 'sine', f * 2, t, 0.5, env(ctx, v, t, 0.2 * vel, 0.002, 0.4));
  osc(ctx, v, 'sine', f * 4.1, t, 0.15, env(ctx, v, t, 0.06 * vel, 0.001, 0.1));
};

/** UI sounds: tap (button), pop up (place), pop down (erase), click (turn). */
export const uiTap: Fn = (e, t) => {
  const v = e.voice(t, 0.15);
  if (!v) return;
  const ctx = e.ctx!;
  osc(ctx, v, 'sine', 620, t, 0.12, env(ctx, v, t, 0.3, 0.003, 0.08));
  osc(ctx, v, 'sine', 930, t, 0.08, env(ctx, v, t, 0.1, 0.003, 0.05));
};
export const popUp: Fn = (e, t) => {
  const v = e.voice(t, 0.2);
  if (!v) return;
  const ctx = e.ctx!;
  const o = osc(ctx, v, 'sine', 380, t, 0.15, env(ctx, v, t, 0.4, 0.004, 0.1));
  o.frequency.exponentialRampToValueAtTime(900, t + 0.07);
};
export const popDown: Fn = (e, t) => {
  const v = e.voice(t, 0.2);
  if (!v) return;
  const ctx = e.ctx!;
  const o = osc(ctx, v, 'sine', 800, t, 0.15, env(ctx, v, t, 0.35, 0.004, 0.1));
  o.frequency.exponentialRampToValueAtTime(300, t + 0.08);
};
export const uiClick: Fn = (e, t) => {
  const v = e.voice(t, 0.1);
  if (!v) return;
  const ctx = e.ctx!;
  osc(ctx, v, 'triangle', 1250, t, 0.05, env(ctx, v, t, 0.25, 0.001, 0.025));
  const n = noiseSrc(e, v, t, 0.03);
  if (n) {
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 3000;
    n.connect(hp);
    hp.connect(env(ctx, v, t, 0.08, 0.001, 0.02));
  }
};

// ---- marble sound sets: the same tune in another timbre --------------------------------------

/** Glass chime: a pure ring with inharmonic shimmer and a slow beat from a detuned twin. */
export const glassChime: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 1.3);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  osc(ctx, v, 'sine', f, t, 1.2, env(ctx, v, t, 0.34 * vel, 0.002, 1.1));
  osc(ctx, v, 'sine', f * 1.006, t, 1.0, env(ctx, v, t, 0.16 * vel, 0.002, 0.9));
  osc(ctx, v, 'sine', f * 2.76, t, 0.6, env(ctx, v, t, 0.16 * vel, 0.001, 0.5));
  osc(ctx, v, 'sine', f * 5.4, t, 0.25, env(ctx, v, t, 0.07 * vel, 0.001, 0.2));
};

/** Woodblock: a short hollow knock, pitched, with a tiny click. */
export const woodBlock: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 0.25);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const o = osc(ctx, v, 'triangle', f * 1.6, t, 0.18, env(ctx, v, t, 0.6 * vel, 0.001, 0.09));
  o.frequency.exponentialRampToValueAtTime(f, t + 0.03);
  osc(ctx, v, 'sine', f * 2.4, t, 0.1, env(ctx, v, t, 0.2 * vel, 0.001, 0.05));
  const n = noiseSrc(e, v, t, 0.03);
  if (n) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = f * 3;
    bp.Q.value = 2;
    n.connect(bp);
    bp.connect(env(ctx, v, t, 0.18 * vel, 0.001, 0.02));
  }
};

/** Soft synth pad pluck: two detuned saws through a closing low-pass, an octave-down sine under. */
export const padPluck: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 0.9);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 2;
  lp.frequency.setValueAtTime(2400, t);
  lp.frequency.exponentialRampToValueAtTime(500, t + 0.5);
  lp.connect(env(ctx, v, t, 0.3 * vel, 0.02, 0.7));
  osc(ctx, v, 'sawtooth', f * 0.997, t, 0.8, lp);
  osc(ctx, v, 'sawtooth', f * 1.004, t, 0.8, lp);
  osc(ctx, v, 'sine', f / 2, t, 0.8, env(ctx, v, t, 0.2 * vel, 0.02, 0.6));
};

/** Jelly pluck: a bouncy note that starts flat, springs up and wobbles with a little vibrato. */
export const jellyPluck: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 0.5);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  const o = osc(ctx, v, 'triangle', f * 0.88, t, 0.45, env(ctx, v, t, 0.5 * vel, 0.004, 0.36));
  o.frequency.exponentialRampToValueAtTime(f * 1.04, t + 0.05);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.14);
  const depth = ctx.createGain();
  depth.gain.setValueAtTime(f * 0.025, t);
  depth.gain.exponentialRampToValueAtTime(f * 0.002, t + 0.45);
  osc(ctx, v, 'sine', 11, t, 0.45, depth);
  depth.connect(o.frequency);
  osc(ctx, v, 'sine', f * 2, t, 0.2, env(ctx, v, t, 0.12 * vel, 0.003, 0.12));
};

/** Gold bell: a warm struck bell, longer and fuller than the level bells. */
export const goldBell: Fn<[number, number]> = (e, t, midi, vel) => {
  const v = e.voice(t, 1.7);
  if (!v) return;
  const ctx = e.ctx!;
  const f = midiToFreq(midi);
  osc(ctx, v, 'sine', f, t, 1.6, env(ctx, v, t, 0.36 * vel, 0.002, 1.5));
  osc(ctx, v, 'sine', f * 2.01, t, 1.2, env(ctx, v, t, 0.2 * vel, 0.002, 1.1));
  osc(ctx, v, 'sine', f * 2.76, t, 0.7, env(ctx, v, t, 0.14 * vel, 0.001, 0.6));
  osc(ctx, v, 'sine', f * 4.07, t, 0.35, env(ctx, v, t, 0.08 * vel, 0.001, 0.3));
  osc(ctx, v, 'sine', f / 2, t, 1.0, env(ctx, v, t, 0.1 * vel, 0.004, 0.9));
};

export const TIMBRES: Record<'glassChime' | 'woodBlock' | 'padPluck' | 'jellyPluck' | 'goldBell', Fn<[number, number]>> = {
  glassChime,
  woodBlock,
  padPluck,
  jellyPluck,
  goldBell,
};
