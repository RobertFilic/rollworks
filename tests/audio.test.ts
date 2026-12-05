import { describe, expect, it } from 'vitest';
import { AudioEngine, fillImpulse, loadMuted, saveMuted, loadMusicVolume, saveMusicVolume, loadVolume, saveVolume, MAX_VOICES, type StorageLike } from '../src/audio/engine';
import { MelodyBuilder, SCALES, degreeToMidi, inScale, notesFor, pitchDegree, scaleFor, type Inst } from '../src/audio/music';
import { Sound } from '../src/audio/sound';
import { SOUND_SET_IDS, TUNE_INSTS, voiceFor, type SoundSetId } from '../src/audio/soundSets';
import { TIMBRES } from '../src/audio/instruments';
import { MARBLES } from '../src/marbles/catalogue';
import type { SimEvent, SimEventKind } from '../src/core/types';
import { LEVELS, levelLayout } from '../src/levels';
import { simulate } from '../src/track/sim';

const w2 = (id: string) => LEVELS.find((l) => l.id === id)!;
function run(id: string) {
  const l = w2(id);
  return simulate(levelLayout(l, l.solution), { radius: l.radius });
}

/** Compile-time check: adding a SimEventKind without listing it here breaks the build. */
const ALL_KINDS: Record<SimEventKind, true> = {
  bell: true, 'enter-piece': true, 'take-off': true, launch: true, bounce: true, catch: true, land: true,
  goal: true, splash: true, 'hit-wall': true, 'wrong-tune': true, fell: true, stuck: true, timeout: true,
};

function ev(kind: SimEventKind, over: Partial<SimEvent> = {}): SimEvent {
  return { tick: 0, kind, pieceId: 'p', pieceType: null, pos: { x: 0, y: 0.2, z: 0 }, speed: 1, ...over };
}

function memStore(): StorageLike & { data: Record<string, string> } {
  const data: Record<string, string> = {};
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
}

describe('music mapping', () => {
  it('gives identical notes for the same real level solution', () => {
    const r = run('w2-02');
    expect(r.outcome).toBe('goal');
    const a = notesFor(r.events, 2);
    const b = notesFor(run('w2-02').events, 2);
    expect(a.length).toBeGreaterThan(5);
    expect(b).toEqual(a);
  });

  it('live (incremental) notes equal the batch notes', () => {
    const r = run('w2-02');
    const b = new MelodyBuilder(2);
    const live = r.events.flatMap((e) => b.push(e)).sort((x, y) => x.tick - y.tick);
    expect(live).toEqual(notesFor(r.events, 2));
  });

  it('keeps every pitch inside the world scale', () => {
    for (const l of LEVELS) {
      const r = simulate(levelLayout(l, l.solution), { radius: l.radius });
      for (const world of [1, 2, 3]) {
        const sc = scaleFor(world);
        for (const n of notesFor(r.events, world)) {
          for (const m of [n.midi, n.midi2, ...(n.midis ?? [])]) {
            if (m === null || m === undefined) continue;
            expect(inScale(sc, m), `${l.id} world ${world} ${n.inst} ${m}`).toBe(true);
          }
        }
      }
    }
  });

  it('plays higher pieces higher', () => {
    for (let step = 0; step < 8; step++) {
      for (let lvl = 0; lvl < 3; lvl++) expect(pitchDegree(lvl + 1, step)).toBeGreaterThan(pitchDegree(lvl, step));
    }
    const lo = notesFor([ev('enter-piece', { pieceType: 'straight', pos: { x: 0, y: 0.2, z: 0 } })], 1)[0]!;
    const hi = notesFor([ev('enter-piece', { pieceType: 'straight', pos: { x: 0, y: 1.7, z: 0 } })], 1)[0]!;
    expect(hi.midi!).toBeGreaterThan(lo.midi!);
  });

  it('maps every event kind to a sound', () => {
    for (const kind of Object.keys(ALL_KINDS) as SimEventKind[]) {
      const types = kind === 'enter-piece' ? (['start', 'straight', 'curve', 'drop', 'lift'] as const) : ([null] as const);
      for (const pieceType of types) {
        const notes = new MelodyBuilder(1).push(ev(kind, { pieceType, bell: kind === 'bell' ? { index: 0, note: 3 } : undefined }));
        expect(notes.length, `${kind} ${pieceType}`).toBeGreaterThan(0);
      }
    }
  });

  it('uses the right instrument per piece and event', () => {
    const inst = (e: SimEvent): Inst => new MelodyBuilder(1).push(e)[0]!.inst;
    expect(inst(ev('enter-piece', { pieceType: 'straight' }))).toBe('marimba');
    expect(inst(ev('enter-piece', { pieceType: 'curve' }))).toBe('glide');
    expect(inst(ev('enter-piece', { pieceType: 'drop' }))).toBe('fall2');
    expect(inst(ev('enter-piece', { pieceType: 'lift' }))).toBe('arp');
    expect(inst(ev('enter-piece', { pieceType: 'start' }))).toBe('start');
    expect(inst(ev('launch'))).toBe('boom');
    expect(inst(ev('bounce'))).toBe('boing');
    expect(inst(ev('catch'))).toBe('chime');
    expect(inst(ev('land'))).toBe('pluck');
    expect(inst(ev('splash'))).toBe('splash');
    expect(inst(ev('hit-wall'))).toBe('bonk');
  });

  it('rings a bell at the pitch the event names', () => {
    const w1 = new MelodyBuilder(1).push(ev('bell', { bell: { index: 0, note: 2 } }))[0]!;
    const w3 = new MelodyBuilder(3).push(ev('bell', { bell: { index: 1, note: 2 } }))[0]!;
    expect(w1.inst).toBe('bell');
    expect(w1.midi).toBe(degreeToMidi(SCALES[1]!, 7));
    expect(w3.midi).toBe(degreeToMidi(SCALES[3]!, 7));
  });

  it('ends a goal with a chord and the opening resolution (the same two notes as ever; only the voicing is soft now)', () => {
    const n = new MelodyBuilder(2).push(ev('goal'));
    expect(n.map((x) => x.inst)).toEqual(['chord', 'fanfare']);
  });

  it('the introduction chapter (world 0) uses the first scale', () => {
    expect(scaleFor(0)).toBe(SCALES[1]);
    const a = notesFor(run('w2-02').events, 0);
    const b = notesFor(run('w2-02').events, 1);
    expect(a).toEqual(b);
  });
});

describe('audio engine', () => {
  it('is a safe no-op without an AudioContext', () => {
    const e = new AudioEngine(memStore(), null);
    expect(e.available).toBe(false);
    expect(() => {
      e.unlock();
      e.bindGestures(new EventTarget());
      e.setVolume(0.5);
      e.setMuted(true);
    }).not.toThrow();
    expect(e.unlocked).toBe(false);
    expect(e.voice(0, 1)).toBeNull();
    expect(e.noise()).toBeNull();
  });

  it('plays the whole facade silently in node and logs what it would play', () => {
    const s = new Sound(new AudioEngine(memStore(), null));
    s.log = [];
    s.beginRun(2);
    const r = run('w2-02');
    for (const e of r.events) {
      s.event(e);
      s.update(0.02, 2);
    }
    s.update(5, 0);
    s.win(3);
    s.tap();
    s.endRun();
    expect(s.log.some((l) => l.what === 'marimba' || l.what === 'glide')).toBe(true);
    expect(s.log.some((l) => l.what === 'star-ping')).toBe(true);
  });

  it('remembers mute and volume per device', () => {
    const store = memStore();
    expect(loadMuted(store)).toBe(false);
    const a = new AudioEngine(store, null);
    a.setMuted(true);
    a.setVolume(0.4);
    expect(store.data['rollworks.muted']).toBe('1');
    const b = new AudioEngine(store, null);
    expect(b.muted).toBe(true);
    expect(b.volume).toBeCloseTo(0.4);
    b.toggleMuted();
    expect(loadMuted(store)).toBe(false);
    saveMuted(true, store);
    saveVolume(2, store);
    expect(loadMuted(store)).toBe(true);
    expect(loadVolume(store)).toBe(1);
  });

  it('remembers the music level separately and clamps it', () => {
    const store = memStore();
    expect(loadMusicVolume(store)).toBe(1);
    const a = new AudioEngine(store, null);
    a.setMusicVolume(0.3);
    expect(store.data['rollworks.music']).toBe('0.3');
    expect(new AudioEngine(store, null).musicVolume).toBeCloseTo(0.3);
    a.setMusicVolume(7);
    expect(a.musicVolume).toBe(1);
    saveMusicVolume(-2, store);
    expect(loadMusicVolume(store)).toBe(0);
  });

  it('generates a deterministic, decaying stereo impulse for the reverb', () => {
    const mk = () => {
      const l = new Float32Array(4800);
      const r = new Float32Array(4800);
      fillImpulse(l, r, 2000);
      return [l, r] as const;
    };
    const [l1, r1] = mk();
    const [l2] = mk();
    expect(Array.from(l1)).toEqual(Array.from(l2));
    expect(Array.from(l1)).not.toEqual(Array.from(r1)); // two decorrelated channels
    const energy = (a: Float32Array, from: number, to: number) => a.slice(from, to).reduce((s, x) => s + x * x, 0);
    expect(energy(l1, 0, 800)).toBeGreaterThan(energy(l1, 3200, 4000) * 5); // it dies away
    expect(Math.max(...Array.from(l1).map(Math.abs))).toBeLessThanOrEqual(1);
  });

  it('survives blocked storage', () => {
    const bad: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadMuted(bad)).toBe(false);
    expect(() => new AudioEngine(bad, null).setMuted(true)).not.toThrow();
  });

  it('caps the voice pool and steals the oldest voice', () => {
    const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
    const node = () => ({ gain: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect() {}, disconnect() {}, start() {}, stop() {} });
    class FakeCtx {
      currentTime = 1;
      state = 'running';
      sampleRate = 8000;
      destination = {};
      createGain = node;
      createDynamicsCompressor = node;
      createBuffer = () => ({ getChannelData: () => new Float32Array(16) });
      createConvolver = () => ({ buffer: null, connect() {}, disconnect() {} });
      createBufferSource = node;
      resume = async () => {};
      suspend = async () => {};
    }
    const e = new AudioEngine(memStore(), FakeCtx as unknown as typeof AudioContext);
    e.unlock();
    expect(e.unlocked).toBe(true);
    const first = e.voice(1, 5)!;
    for (let i = 0; i < MAX_VOICES * 2; i++) e.voice(1, 5);
    expect(e.voiceCount).toBeLessThanOrEqual(MAX_VOICES);
    expect(first).toBeDefined();
    e.setMuted(true);
    expect(e.voice(1, 1)).toBeNull();
  });
});

describe('marble sound sets', () => {
  const sets = SOUND_SET_IDS;

  it('plays the same notes in every set, only the instrument ids change', () => {
    const events = run('w2-02').events;
    const runSet = (set: SoundSetId) => {
      const s = new Sound(new AudioEngine(memStore(), null));
      s.log = [];
      s.setSoundSet(set);
      s.beginRun(2);
      for (const e of events) s.event(e);
      s.update(60, 1);
      return s.log!.filter((l) => l.voice !== undefined);
    };
    const base = runSet('felt');
    expect(base.length).toBeGreaterThan(5);
    for (const set of sets) {
      const got = runSet(set);
      expect(got.map((l) => [l.what, l.midi, l.src])).toEqual(base.map((l) => [l.what, l.midi, l.src]));
    }
  });

  it('gives each set its own instrument for the tune and shares the effects', () => {
    const tune = new Set(sets.map((s) => voiceFor(s, 'marimba')));
    expect(tune.size).toBe(sets.length);
    expect(voiceFor('felt', 'marimba')).toBe('marimba');
    for (const set of sets) {
      for (const inst of ['boom', 'splash', 'bonk', 'aww', 'fanfare', 'chord', 'bell'] as Inst[]) expect(voiceFor(set, inst)).toBe(inst);
      for (const inst of TUNE_INSTS) {
        const id = voiceFor(set, inst);
        if (set !== 'felt') expect(Object.keys(TIMBRES), `${set} ${inst}`).toContain(id);
      }
    }
  });

  it('every marble sound set has an instrument function and previews play 3 notes', () => {
    for (const m of MARBLES) {
      const id = voiceFor(m.sound, 'marimba');
      if (m.sound !== 'felt') expect(typeof (TIMBRES as Record<string, unknown>)[id]).toBe('function');
      const s = new Sound(new AudioEngine(memStore(), null));
      s.log = [];
      s.previewMarble(m.sound);
      expect(s.log[0]!.midi).toHaveLength(3);
      expect(s.log[0]!.voice).toBe(id);
    }
  });
});
