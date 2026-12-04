/**
 * The game's sound facade: owns the engine, schedules melody notes against playback time,
 * and exposes the UI/effect sounds. Slow motion stretches the playback clock that the
 * scheduler follows, so timing slows but pitch never changes.
 */
import { SIM_DT } from '../core/constants';
import type { SimEvent } from '../core/types';
import * as I from './instruments';
import { AudioEngine } from './engine';
import { MusicBed, Rolling } from './ambience';
import { degreeToMidi, MelodyBuilder, scaleFor, type Note } from './music';
import { JINGLE_MIDI, PREVIEW_MIDI, voiceFor, type SoundSetId, type TimbreId } from './soundSets';

export interface LogEntry {
  /** Playback clock, seconds of simulation time. */
  sim: number;
  /** Wall time in ms since the page loaded. */
  real: number;
  what: string;
  midi?: (number | null)[];
  src?: string;
  /** Instrument id that actually voiced the note (differs per marble sound set). */
  voice?: string;
}

interface SlowCue {
  phase: 'start' | 'end';
}

export class Sound {
  readonly engine: AudioEngine;
  /** Dev log of everything fired; null when off. */
  log: LogEntry[] | null = null;
  private roll: Rolling | null = null;
  private bed: MusicBed | null = null;
  private bedWorld: number | null = null;
  private builder = new MelodyBuilder(1);
  private world = 1;
  private queue: Note[] = [];
  private clock = 0;
  private running = false;
  private onTrack = false;
  private set: SoundSetId = 'felt';

  constructor(engine = new AudioEngine()) {
    this.engine = engine;
    engine.onReady(() => {
      this.roll = new Rolling(engine);
      this.bed = new MusicBed(engine);
      this.bed.setWorld(this.bedWorld);
      this.bed.duck(this.running);
    });
  }

  /** Call once at boot: unlocks audio on the first tap or key press. */
  init(target: EventTarget): void {
    this.engine.bindGestures(target);
  }

  /** Which marble's instrument family plays the tune. */
  get soundSet(): SoundSetId {
    return this.set;
  }
  setSoundSet(id: SoundSetId): void {
    this.set = id;
  }

  get muted(): boolean {
    return this.engine.muted;
  }

  private note(what: string, midi?: (number | null)[], src?: string, voice?: string): void {
    if (this.log) this.log.push({ sim: Math.round(this.clock * 1000) / 1000, real: Math.round(performance.now()), what, midi, src, voice });
  }

  // ---- run playback -------------------------------------------------------------------

  beginRun(world: number): void {
    this.world = world;
    this.builder = new MelodyBuilder(world);
    this.queue.length = 0;
    this.clock = 0;
    this.running = true;
    this.onTrack = false;
    this.bed?.duck(true);
    this.note('run-start');
  }

  endRun(): void {
    this.running = false;
    this.queue.length = 0;
    this.onTrack = false;
    this.roll?.set(0, 0);
    this.bed?.duck(false);
  }

  /** One simulation event, handed over as playback reaches it. */
  event(ev: SimEvent): void {
    if (!this.running) return;
    const t = ev.tick * SIM_DT;
    if (t > this.clock) this.clock = t;
    switch (ev.kind) {
      case 'enter-piece':
      case 'land':
      case 'catch':
        this.onTrack = true;
        break;
      case 'take-off':
      case 'launch':
      case 'bounce':
        this.onTrack = false;
        break;
      default:
        break;
    }
    if (
      ev.kind === 'goal' || ev.kind === 'splash' || ev.kind === 'hit-wall' || ev.kind === 'wrong-tune' ||
      ev.kind === 'fell' || ev.kind === 'stuck' || ev.kind === 'timeout'
    ) {
      this.onTrack = false;
      this.roll?.set(0, 0);
      this.bed?.duck(false, true);
    }
    for (const n of this.builder.push(ev)) {
      let i = this.queue.length;
      while (i > 0 && this.queue[i - 1]!.tick > n.tick) i--;
      this.queue.splice(i, 0, n);
    }
    this.flush();
  }

  /** Advance the playback clock by `simDt` (already slowed by slow motion) and play what is due. */
  update(simDt: number, speed: number): void {
    if (!this.running) return;
    this.clock += simDt;
    if (this.queue.length > 0) this.flush();
    this.roll?.set(this.onTrack && speed > 0.05 ? Math.min(1, speed / 3.5) : 0, speed);
  }

  private flush(): void {
    while (this.queue.length > 0 && this.queue[0]!.tick * SIM_DT <= this.clock) this.fire(this.queue.shift()!);
  }

  private fire(n: Note): void {
    const voice = voiceFor(this.set, n.inst);
    this.note(n.inst, n.midis ?? [n.midi, ...(n.midi2 !== undefined ? [n.midi2] : [])], n.src, voice);
    const e = this.engine;
    if (!e.live) return;
    const t = e.now + 0.005;
    const m = n.midi ?? 60;
    if (voice !== n.inst) {
      // Same note, another instrument family.
      const play = I.TIMBRES[voice as TimbreId];
      play(e, t, m, n.vel);
      if (n.inst === 'fall2') play(e, t + 0.13, n.midi2 ?? m - 4, n.vel);
      return;
    }
    switch (n.inst) {
      case 'start': I.startNote(e, t, m, n.vel); break;
      case 'marimba': I.marimba(e, t, m, n.vel); break;
      case 'glide': I.glide(e, t, m, n.vel); break;
      case 'fall2': I.fall2(e, t, m, n.midi2 ?? m - 4, n.vel); break;
      case 'arp': I.arp(e, t, m, n.vel); break;
      case 'boom': I.boom(e, t, m, n.vel); break;
      case 'pluck': I.pluck(e, t, m, n.vel); break;
      case 'boing': I.boing(e, t, m, n.vel); break;
      case 'chime': I.chime(e, t, m, n.vel); break;
      case 'chord': I.chord(e, t, n.midis ?? [m], n.vel); break;
      case 'bell': I.bell(e, t, m, n.vel); break;
      case 'splash': I.splash(e, t, n.vel); break;
      case 'bonk': I.bonk(e, t, m, n.vel); break;
      case 'thud': I.thud(e, t, n.vel); break;
      case 'whistle': I.whistle(e, t, m, n.vel); break;
      case 'aww': I.aww(e, t, m, n.midi2 ?? m - 2, n.vel); break;
      case 'fanfare': I.fanfare(e, t, n.midis ?? [m], n.vel); break;
    }
  }

  /** The slow-motion moment: whoosh in, softer whoosh out. */
  slowMo(cue: SlowCue): void {
    this.note(cue.phase === 'start' ? 'whoosh' : 'whoosh-tail');
    if (this.engine.live) I.whoosh(this.engine, this.engine.now + 0.005, cue.phase === 'end');
  }

  /** The Solved sheet: one small clear note per mark earned, climbing the home chord. */
  win(stars: number): void {
    const sc = scaleFor(this.world);
    const deg = [sc.chord[0]! + 5, sc.chord[1]! + 5, sc.chord[2]! + 5];
    for (let i = 0; i < stars; i++) {
      const m = degreeToMidi(sc, i === 2 ? sc.chord[0]! + 10 : deg[i]!);
      this.note('star-ping', [m]);
      if (this.engine.live) I.starPing(this.engine, this.engine.now + 0.4 + i * 0.3, m, 0.7);
    }
  }

  /** Three notes on a marble's instrument (the shelf, when a marble is tapped). */
  previewMarble(set: SoundSetId): void {
    this.playTimbres(set, PREVIEW_MIDI, 0.13, 'marble-preview');
  }

  /** The unlock card's quiet phrase on the new marble's instrument. */
  jingle(set: SoundSetId): void {
    this.playTimbres(set, JINGLE_MIDI, 0.14, 'marble-jingle');
  }

  private playTimbres(set: SoundSetId, midis: readonly number[], gap: number, what: string): void {
    this.note(what, [...midis], undefined, voiceFor(set, 'marimba'));
    const e = this.engine;
    if (!e.live) return;
    const t0 = e.now + 0.02;
    midis.forEach((m, i) => {
      const t = t0 + i * gap;
      const voice = voiceFor(set, 'marimba');
      if (voice === 'marimba') I.marimba(e, t, m, 0.8);
      else I.TIMBRES[voice as TimbreId](e, t, m, 0.8);
    });
  }

  // ---- background and UI ---------------------------------------------------------------

  /** The calm bed for a world (null = none). */
  setBed(world: number | null): void {
    this.bedWorld = world;
    this.bed?.setWorld(world);
  }

  private ui(what: string, fn: (e: AudioEngine, t: number) => void): void {
    this.note(what);
    if (this.engine.live) fn(this.engine, this.engine.now + 0.002);
  }
  tap(): void { this.ui('ui-tap', I.uiTap); }
  popUp(): void { this.ui('ui-place', I.popUp); }
  popDown(): void { this.ui('ui-erase', I.popDown); }
  click(): void { this.ui('ui-turn', I.uiClick); }
  /** Play a UI sound by name (data-sfx on a button). */
  sfx(name: string | undefined): void {
    if (name === 'none') return;
    if (name === 'click') this.click();
    else this.tap();
  }
}

export const sound = new Sound();
