/**
 * Continuous sounds: the rolling rumble that follows the marble's speed, and the calm music
 * bed (a slow chord pad per world). Both live outside the voice pool: a handful of nodes in
 * total, created once, and parameters are only touched when they change.
 */
import type { AudioEngine } from './engine';
import { degreeToMidi, midiToFreq, scaleFor } from './music';

export class Rolling {
  private readonly gain: GainNode;
  private readonly bp: BiquadFilterNode;
  private readonly tone: OscillatorNode;
  private level = 0;
  private speed = 0;

  constructor(private readonly e: AudioEngine) {
    const ctx = e.ctx!;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(e.dry ?? e.sfx!);
    this.bp = ctx.createBiquadFilter();
    this.bp.type = 'bandpass';
    this.bp.Q.value = 0.8;
    this.bp.frequency.value = 400;
    this.bp.connect(this.gain);
    const buf = e.noise();
    if (buf) {
      const n = ctx.createBufferSource();
      n.buffer = buf;
      n.loop = true;
      n.connect(this.bp);
      n.start();
    }
    this.tone = ctx.createOscillator();
    this.tone.type = 'sine';
    this.tone.frequency.value = 90;
    const tg = ctx.createGain();
    tg.gain.value = 0.35;
    this.tone.connect(tg);
    tg.connect(this.gain);
    this.tone.start();
  }

  /** level 0..1 (0 = silent: in the air or finished); speed in world units / s. */
  set(level: number, speed: number): void {
    const l = Math.round(level * 40) / 40;
    const sp = Math.round(speed * 10) / 10;
    if (l === this.level && (l === 0 || sp === this.speed)) return;
    this.level = l;
    this.speed = sp;
    const t = this.e.now;
    this.gain.gain.setTargetAtTime(l * 0.16, t, 0.06);
    this.bp.frequency.setTargetAtTime(260 + Math.min(sp, 6) * 120, t, 0.08);
    this.tone.frequency.setTargetAtTime(70 + Math.min(sp, 6) * 22, t, 0.08);
  }
}

/** Four calm chords per world, as scale degrees. */
const PROGRESSION: readonly (readonly number[])[] = [
  [0, 2, 3],
  [-1, 0, 2],
  [-2, 0, 1],
  [-1, 1, 3],
];
const CHORD_SECONDS = 9;

interface Pad {
  g: GainNode;
  end: number;
}

export class MusicBed {
  private world: number | null = null;
  private nextAt = 0;
  private index = 0;
  private pads: Pad[] = [];
  private ducked = false;

  constructor(private readonly e: AudioEngine) {
    e.music!.gain.value = this.level();
    setInterval(() => this.tick(), 500);
    e.onChange(() => {
      this.applyLevel();
      this.tick();
    });
  }

  /** The bed's gain: the player's music volume, lower while a run plays. */
  private level(): number {
    return (this.ducked ? 0.3 : 1) * 0.6 * this.e.musicVolume;
  }

  private applyLevel(): void {
    this.e.music!.gain.setTargetAtTime(this.level(), this.e.now, 0.2);
  }

  setWorld(world: number | null): void {
    if (world === this.world) return;
    this.world = world;
    const now = this.e.now;
    for (const p of this.pads) {
      p.g.gain.cancelScheduledValues(now);
      p.g.gain.setTargetAtTime(0, now, 0.6);
      p.end = now + 3;
    }
    this.nextAt = 0;
    this.index = 0;
    this.tick();
  }

  /** Quieter while a run plays; `slow` eases back gently after a win. */
  duck(on: boolean, slow = false): void {
    if (on === this.ducked) return;
    this.ducked = on;
    this.e.music!.gain.setTargetAtTime(this.level(), this.e.now, on ? 0.2 : slow ? 1.5 : 0.5);
  }

  private tick(): void {
    const e = this.e;
    const ctx = e.ctx;
    if (!ctx || !e.live || this.world === null) return;
    const now = ctx.currentTime;
    this.pads = this.pads.filter((p) => {
      if (p.end >= now) return true;
      p.g.disconnect();
      return false;
    });
    if (this.nextAt - now > 1.2) return;
    const start = Math.max(now + 0.05, this.nextAt);
    const sc = scaleFor(this.world);
    const chord = PROGRESSION[this.index++ % PROGRESSION.length]!;
    const g = ctx.createGain();
    const end = start + CHORD_SECONDS + 3;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(0.2, start + 3.2);
    g.gain.setTargetAtTime(0.0001, start + CHORD_SECONDS - 0.5, 1);
    g.connect(e.music!);
    for (const d of chord) {
      for (const [oct, vol, detune] of [[-5, 1, 0], [-5, 0.6, 7], [0, 0.35, -5]] as const) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = midiToFreq(degreeToMidi(sc, d + oct));
        o.detune.value = detune;
        const og = ctx.createGain();
        og.gain.value = vol * 0.4;
        o.connect(og);
        og.connect(g);
        o.start(start);
        o.stop(end + 0.1);
      }
    }
    this.pads.push({ g, end: end + 0.1 });
    this.nextAt = start + CHORD_SECONDS;
  }
}
