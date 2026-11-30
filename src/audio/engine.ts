/**
 * Audio engine: lazy AudioContext (created on the first user gesture, which iOS requires),
 * master gain -> compressor/limiter -> output, mute + volume remembered per device, a small
 * voice pool with oldest-voice stealing. Every method is a safe no-op when there is no
 * AudioContext (tests run in node).
 */

/** Master level is -12 dB at full volume: quiet by default. */
export const MASTER_BASE = 0.25;
export const MAX_VOICES = 16;
const MUTE_KEY = 'rollworks.muted';
const VOL_KEY = 'rollworks.volume';

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Remembered mute flag (false when nothing is stored or storage is blocked). */
export function loadMuted(storage: StorageLike | null = defaultStorage()): boolean {
  try {
    return storage?.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}
export function saveMuted(muted: boolean, storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    /* ignore */
  }
}
export function loadVolume(storage: StorageLike | null = defaultStorage()): number {
  try {
    const v = Number(storage?.getItem(VOL_KEY));
    return storage?.getItem(VOL_KEY) != null && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
  } catch {
    return 1;
  }
}
export function saveVolume(v: number, storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.setItem(VOL_KEY, String(v));
  } catch {
    /* ignore */
  }
}

/** One sounding note or effect: an output gain plus the sources to stop on steal. */
export class Voice {
  readonly sources: AudioScheduledSourceNode[] = [];
  constructor(
    readonly out: GainNode,
    readonly born: number,
    readonly end: number,
  ) {}
  private pending = 0;
  add<T extends AudioScheduledSourceNode>(src: T): T {
    this.sources.push(src);
    this.pending++;
    src.onended = () => {
      if (--this.pending <= 0) this.out.disconnect();
    };
    return src;
  }
}

type Ctor = typeof AudioContext;

export class AudioEngine {
  ctx: AudioContext | null = null;
  /** Everything effects play into (under the master). */
  sfx: GainNode | null = null;
  /** The music bed plays into this (ducked while a run plays). */
  music: GainNode | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private voices: Voice[] = [];
  private _muted: boolean;
  private _volume: number;
  private hidden = false;
  private readonly listeners: Array<() => void> = [];
  private readonly readyListeners: Array<() => void> = [];

  constructor(
    private readonly storage: StorageLike | null = defaultStorage(),
    private readonly ctor: Ctor | null = AudioEngine.detect(),
  ) {
    this._muted = loadMuted(storage);
    this._volume = loadVolume(storage);
  }

  static detect(): Ctor | null {
    const g = globalThis as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
    return g.AudioContext ?? g.webkitAudioContext ?? null;
  }

  get available(): boolean {
    return this.ctor !== null;
  }
  get muted(): boolean {
    return this._muted;
  }
  get volume(): number {
    return this._volume;
  }
  /** True once the context exists (after the first gesture). */
  get unlocked(): boolean {
    return this.ctx !== null;
  }
  /** True when sound can actually be heard right now. */
  get live(): boolean {
    return this.ctx !== null && !this._muted && !this.hidden;
  }
  get now(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }
  get voiceCount(): number {
    return this.voices.length;
  }

  onChange(fn: () => void): void {
    this.listeners.push(fn);
  }
  /** Called once when the context is first created. */
  onReady(fn: () => void): void {
    if (this.ctx) fn();
    else this.readyListeners.push(fn);
  }

  setMuted(m: boolean): void {
    if (m === this._muted) return;
    this._muted = m;
    saveMuted(m, this.storage);
    this.applyState();
    for (const fn of this.listeners) fn();
  }
  toggleMuted(): boolean {
    this.setMuted(!this._muted);
    return this._muted;
  }
  setVolume(v: number): void {
    this._volume = Math.min(1, Math.max(0, v));
    saveVolume(this._volume, this.storage);
    this.applyState();
  }

  /** Create or resume the context. Must be called from inside a user gesture the first time. */
  unlock(): void {
    if (!this.ctor) return;
    if (!this.ctx) {
      try {
        const ctx = new this.ctor();
        this.ctx = ctx;
        const master = ctx.createGain();
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -18;
        comp.knee.value = 24;
        comp.ratio.value = 6;
        comp.attack.value = 0.004;
        comp.release.value = 0.25;
        master.connect(comp);
        comp.connect(ctx.destination);
        this.master = master;
        this.sfx = ctx.createGain();
        this.sfx.connect(master);
        this.music = ctx.createGain();
        this.music.connect(master);
        // A silent buffer in the gesture wakes iOS up.
        const b = ctx.createBuffer(1, 1, 22050);
        const s = ctx.createBufferSource();
        s.buffer = b;
        s.connect(ctx.destination);
        s.start(0);
        this.applyState(true);
        for (const fn of this.readyListeners.splice(0)) fn();
      } catch {
        this.ctx = null;
        return;
      }
    }
    this.applyState();
  }

  /** Listen for the first gestures on a target (window). Removes itself once the context runs. */
  bindGestures(target: EventTarget): void {
    if (!this.ctor) return;
    const handler = (): void => {
      this.unlock();
      if (this.ctx && this.ctx.state === 'running') for (const n of names) target.removeEventListener(n, handler, true);
    };
    const names = ['pointerdown', 'touchend', 'keydown', 'click'];
    for (const n of names) target.addEventListener(n, handler, true);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        this.hidden = document.visibilityState === 'hidden';
        this.applyState();
      });
    }
  }

  private applyState(immediate = false): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const target = this._muted ? 0 : this._volume * MASTER_BASE;
    const t = ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    if (immediate) this.master.gain.setValueAtTime(target, t);
    else this.master.gain.setTargetAtTime(target, t, 0.03);
    const shouldRun = !this._muted && !this.hidden;
    if (shouldRun && ctx.state !== 'running') void ctx.resume().catch(() => undefined);
    // Suspend after the fade so a muted or hidden page uses no audio CPU.
    if (!shouldRun && ctx.state === 'running') {
      const c = ctx;
      setTimeout(() => {
        if (this._muted || this.hidden) void c.suspend().catch(() => undefined);
      }, 150);
    }
  }

  /** Looping white noise, generated once. */
  noise(): AudioBuffer | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    if (!this.noiseBuf) {
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      // Deterministic LCG: same noise every time, no Math.random.
      let s = 12345;
      for (let i = 0; i < len; i++) {
        s = (s * 1664525 + 1013904223) >>> 0;
        d[i] = (s / 4294967296) * 2 - 1;
      }
      this.noiseBuf = buf;
    }
    return this.noiseBuf;
  }

  /**
   * Take a voice for an effect lasting about `dur` seconds from time `t`. Returns null when audio
   * is off. At 16 live voices the oldest is faded out and stolen.
   */
  voice(t: number, dur: number): Voice | null {
    const ctx = this.ctx;
    const dest = this.sfx;
    if (!ctx || !dest || !this.live) return null;
    const now = ctx.currentTime;
    const live = this.voices;
    for (let i = live.length - 1; i >= 0; i--) if (live[i]!.end < now) live.splice(i, 1);
    while (live.length >= MAX_VOICES) {
      const old = live.shift()!;
      old.out.gain.cancelScheduledValues(now);
      old.out.gain.setTargetAtTime(0, now, 0.01);
      for (const s of old.sources) {
        try {
          s.stop(now + 0.08);
        } catch {
          /* already stopped */
        }
      }
    }
    const out = ctx.createGain();
    out.connect(dest);
    const v = new Voice(out, now, t + dur + 0.1);
    live.push(v);
    return v;
  }
}
