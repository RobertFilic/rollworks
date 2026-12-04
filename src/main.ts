/** Wire-up: state, scene, UI, input, and the frame loop. */
import { BuildState, type Tool } from './build/buildState';
import { EventFx } from './build/eventFx';
import { reducedMotion } from './build/motion';
import { Playback } from './build/playback';
import { ORBIT_MS, RunCamera, Shake, SlowMo } from './camera/runCamera';
import { RunFx } from './render/runFx';
import { pickHex } from './build/pick';
import { bindPointer } from './build/pointerInput';
import { levelSetup, SANDBOX } from './build/sandbox';
import { hexToWorld } from './core/hex';
import type { Hex, LevelFile, MissReason } from './core/types';
import { bellRimHeights, LEVELS, starsFor } from './levels';
import { GameScene } from './render/scene';
import { moodForWorld } from './render/mood';
import { GameUI, type UiPhase } from './ui/ui';
import { initLang, type StringKey } from './ui/i18n';
import { HomeScreen } from './ui/home';
import { recordStars, totalStars } from './ui/progress';
import { UnlockCard } from './ui/unlockCard';
import { SettingsSheet, type QualityChoice } from './ui/settingsSheet';
import { TutorialController } from './ui/tutorial';
import { loadSelected, marbleById, newlyUnlocked, resolveSelected, saveSelected, type MarbleDef, type MarbleId } from './marbles/catalogue';
import { formatHash, parseHash, parseParams, sameRoute, settingsSuffix, type Route } from './ui/route';
import {
  loadLook,
  loadPinnedQuality,
  loadQuality,
  savePinnedQuality,
  resolveLook,
  resolveQuality,
  saveLook,
  saveQuality,
  TierSampler,
  AdaptiveTier,
  asQuality,
  deviceInfo,
  phoneDefault,
  type Look,
  type Quality,
} from './render/settings';
import { FpsOverlay } from './ui/devOverlay';
import { sound } from './audio/sound';
import { SIM_DT } from './core/constants';


const MISS_KEYS: Record<MissReason, StringKey> = {
  'fell-off': 'missOff',
  'out-of-bounds': 'missOut',
  'rolled-back': 'missBack',
  'no-start': 'missStart',
  splash: 'missSplash',
  'hit-wall': 'missWall',
  melody: 'missMelody',
};

const TIER_RANK: Record<Quality, number> = { low: 0, medium: 1, high: 2 };

function boot(): void {
  initLang();
  sound.init(window);
  if (import.meta.env.DEV) sound.log = [];
  // Every button makes a soft sound (data-sfx on a button picks 'click' or 'none').
  document.addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement | null)?.closest?.('button');
    if (b && !b.disabled) sound.sfx(b.dataset.sfx);
  });
  const root = document.getElementById('app')!;
  const canvas = document.createElement('canvas');
  canvas.id = 'game';
  root.append(canvas);

  let state = new BuildState(SANDBOX);
  let level: LevelFile | null = null;
  let route: Route | null = null;
  /** Frame-time countdowns (ms) so they follow the animation, not the wall clock. */
  let winDelay = -1;
  let winInfo: { stars: number; hasNext: boolean; used: number; par: number; hintUsed: boolean } | null = null;
  /** A marble earned by this win: its card shows a moment after the win card. */
  let pendingUnlock: MarbleDef | null = null;
  let unlockDelay = -1;
  let releaseDelay = -1;
  let phase: UiPhase = 'building';
  let playback: Playback | null = null;
  let hover: Hex | null = null;

  let look: Look = resolveLook(parseParams(location.hash).look, loadLook());
  let quality: Quality = 'medium';
  let qualityKnown = false;
  let sampler: TierSampler | null = null;
  /** Drops the tier when frames run slow (not when #quality= pins it). */
  let adaptive: AdaptiveTier | null = null;
  let adaptDrops = 0;

  const ui: GameUI = new GameUI(root, {
    onTool: (tool: Tool) => {
      state.setTool(tool);
      ui.setTool(tool);
      updateGhost();
    },
    onRotatePiece: () => {
      state.rotate(1);
      updateGhost();
    },
    onRotateCamera: (dir) => {
      gs.iso.rotate(dir);
      ui.setTrayRotation(state.rotation, gs.iso.step);
    },
    onPlay: () => play(),
    onStop: () => stop(),
    onHome: () => go({ kind: 'home' }),
    onResetPieces: () => {
      if (phase !== 'building') return;
      state.clear();
      updateGhost();
    },
    onNext: () => {
      const next = level ? LEVELS[LEVELS.findIndex((l) => l.id === level!.id) + 1] : undefined;
      go(next ? { kind: 'level', id: next.id } : { kind: 'home' });
    },
    onRetry: () => stop(),
    onSettings: () => settings.show(),
  });

  const levelIds = LEVELS.map((l) => l.id);
  /** Marks available in all levels: the unlock thresholds are shares of this. */
  const maxStars = LEVELS.length * 3;
  let marbleId: MarbleId = resolveSelected(loadSelected(), totalStars(levelIds), maxStars);
  /** Wear a marble: its look on the board and its instrument for the tune. */
  function useMarble(id: MarbleId): void {
    marbleId = id;
    saveSelected(id);
    gs.marble.setSkin(id);
    sound.setSoundSet(marbleById(id).sound);
  }

  const home = new HomeScreen(root, {
    selectedMarble: () => marbleId,
    onMarble: (id) => {
      useMarble(id);
      sound.previewMarble(marbleById(id).sound);
    },
    onLevel: (id) => go({ kind: 'level', id }),
    onFree: () => go({ kind: 'free' }),
    onSettings: () => settings.show(),
  });

  /** The look and the quality tier, chosen in the settings sheet. */
  const settings = new SettingsSheet(root, {
    look: () => look,
    setLook: (l) => {
      look = l;
      saveLook(look);
      // A look in the hash would override the choice on the next navigation: keep it in step.
      if (parseParams(location.hash).look !== null) {
        try {
          history.replaceState(null, '', location.pathname + location.search + location.hash.replace(/([#&])look=[^&]*/, `$1look=${look}`));
        } catch {
          /* ignore */
        }
      }
      applySettings();
    },
    quality: (): QualityChoice => asQuality(loadPinnedQuality()) ?? 'auto',
    setQuality: (q) => {
      savePinnedQuality(q);
      adaptDrops = 0;
      if (q === 'auto') {
        // Forget what was measured before and measure again (phones start at medium).
        qualityKnown = false;
        sampler = new TierSampler();
        const start = phoneDefault(deviceInfo());
        if (start) {
          quality = start;
          qualityKnown = true;
          sampler = null;
        }
        adaptive = qualityKnown ? new AdaptiveTier(quality) : null;
      } else {
        quality = q;
        qualityKnown = true;
        sampler = null;
        adaptive = null;
      }
      applySettings();
    },
  });

  const gs = new GameScene(canvas, state.radius, () => ui.insets());
  useMarble(marbleId);
  const unlockCard = new UnlockCard(root, {
    onUse: (def) => useMarble(def.id),
    onShow: (def) => sound.jingle(def.sound),
  });
  // Run camera, slow motion and event effects ('next' look only; classic never touches them).
  const runCam = new RunCamera();
  const shake = new Shake();
  const slow = new SlowMo();
  const runFx = new RunFx(gs, runCam, shake, slow, () => quality === 'low');
  const eventFx = new EventFx(runFx.handle);
  eventFx.onSlowMo((cue) => sound.slowMo(cue));
  let viewDirty = false;
  const marblePos = { x: 0, y: 0, z: 0 };

  function cancelPending(): void {
    winDelay = -1;
    winInfo = null;
    releaseDelay = -1;
    pendingUnlock = null;
    unlockDelay = -1;
    unlockCard.hide();
  }

  /** Drop every run effect and ease the camera back to the build view. */
  function resetRun(): void {
    runCam.release();
    slow.cancel();
    runFx.reset();
    gs.setVignette(0);
    eventFx.reset();
    sound.endRun();
    gs.resetMachines();
    gs.resetBells();
    gs.particles.clear();
  }
  const overlay = new FpsOverlay(root);
  const tutorial = new TutorialController(root, {
    ui,
    gs,
    state: () => state,
    level: () => level,
    phase: () => phase,
    stopRun: () => stop(),
  });

  // Look and quality: hash > remembered > default (quality: measured when unknown).

  function applySettings(): void {
    const params = parseParams(location.hash);
    gs.setLook(look);
    gs.setQuality(quality);
    overlay.setEnabled(params.fps);
    overlay.setInfo(look, qualityKnown ? quality : 'auto', adaptDrops);
  }
  function resolveSettings(): void {
    const params = parseParams(location.hash);
    // A look in the hash wins over the remembered one (and is not remembered itself).
    look = resolveLook(params.look, loadLook());
    const hashQ = asQuality(params.quality);
    if (hashQ) saveQuality(hashQ);
    // hash > remembered (incl. earlier auto-drops) > phone default > measure (desktops and tablets).
    // A tier pinned in the settings sheet beats a measured one.
    const pinned = asQuality(loadPinnedQuality());
    let q = resolveQuality(params.quality, pinned ?? loadQuality()) ?? phoneDefault(deviceInfo());
    // Never go back up within a session, even if storage is blocked and forgot the drop.
    if (q && adaptDrops > 0 && !asQuality(params.quality) && TIER_RANK[q] > TIER_RANK[quality]) q = quality;
    if (q) {
      quality = q;
      qualityKnown = true;
      sampler = null;
    } else if (!qualityKnown) {
      sampler = new TierSampler();
    }
    // A pinned #quality= disables adaptation; otherwise it starts from the current tier.
    adaptive = qualityKnown && !asQuality(params.quality) && !pinned ? new AdaptiveTier(quality) : null;
    applySettings();
  }
  let goalPos = { x: 0, y: 0, z: 0 };

  function updateGhost(): void {
    if (phase !== 'building' || !hover) {
      gs.setGhost(null, state.all);
      gs.setHighlight(null);
      return;
    }
    const pv = state.preview(hover);
    if (pv && state.activeId !== null && state.topPieceAt(hover)?.id === state.activeId) {
      // Tapping the active piece turns it, so don't preview a stacked piece there.
      gs.setGhost(null, state.all);
      gs.setHighlight(hover, false);
    } else if (pv) {
      gs.setGhost(pv, state.all);
      gs.setHighlight(hover, pv.problem !== null);
    } else {
      // Eraser: highlight red when there's something to take away.
      gs.setGhost(null, state.all);
      const erasable = state.placed.some((p) => p.q === hover!.q && p.r === hover!.r);
      gs.setHighlight(hover, erasable);
    }
  }

  /** Swap in a fresh BuildState for a level (or the sandbox) and rebuild the board. */
  function openBoard(next: BuildState, lv: LevelFile | null): void {
    cancelPending();
    playback = null;
    resetRun();
    phase = 'building';
    hover = null;
    state = next;
    level = lv;
    const g = state.fixed.find((p) => p.type === 'goal');
    goalPos = g ? hexToWorld(g, g.level) : { x: 0, y: 0, z: 0 };
    state.onChange(() => {
      gs.syncPieces(state.all);
      gs.setActive(state.active);
      ui.setTray(state);
      ui.setTrayRotation(state.rotation, gs.iso.step);
    });
    gs.setMood(moodForWorld(lv?.world));
    sound.setBed(lv?.world ?? 1);
    gs.setBoard(state.radius, state.terrain);
    // Bells after setBoard, which clears them.
    gs.setBells(lv?.bells, lv?.melody, lv ? bellRimHeights(lv) : undefined);
    gs.syncPieces(state.all);
    gs.setActive(null);
    ui.setPhase('building');
    gs.setAimVisible(true);
    ui.setLevel(lv ? { order: lv.order, name: lv.name, world: lv.world } : null);
    tutorial.openLevel(lv);
    ui.setTool(state.tool);
    ui.setTray(state);
    ui.setTrayRotation(state.rotation, gs.iso.step);
    gs.resize();
    updateGhost();
  }

  function apply(r: Route): void {
    if (route && sameRoute(route, r)) return;
    route = r;
    if (r.kind === 'home') {
      cancelPending();
      playback = null;
      resetRun();
      gs.marble.hideMarble();
      ui.hideWin();
      tutorial.openLevel(null);
      home.show();
      sound.setBed(1);
      return;
    }
    const lv = r.kind === 'level' ? (LEVELS.find((l) => l.id === r.id) ?? null) : null;
    openBoard(new BuildState(lv ? levelSetup(lv) : SANDBOX), lv);
    home.hide();
  }

  /** Navigate: update the URL hash (a history entry) and show the route. */
  function go(r: Route): void {
    if (route && sameRoute(route, r)) return;
    try {
      history.pushState(null, '', location.pathname + location.search + formatHash(r, settingsSuffix(location.hash)));
    } catch {
      /* some embeds forbid it; the screen still changes */
    }
    apply(r);
  }
  const fromHash = (): void => {
    resolveSettings();
    apply(parseHash(location.hash, LEVELS.map((l) => l.id)));
  };
  window.addEventListener('hashchange', fromHash);
  window.addEventListener('popstate', fromHash);

  function hexAt(x: number, y: number): Hex | null {
    const ray = gs.rayAt(x, y);
    return pickHex(ray.origin, ray.dir, state.board(), state.radius);
  }

  bindPointer(canvas, {
    onHover: (x, y) => {
      if (phase !== 'building') return;
      hover = hexAt(x, y);
      updateGhost();
    },
    onHoverEnd: () => {
      hover = null;
      updateGhost();
    },
    onTap: (x, y) => {
      if (phase !== 'building') return;
      const h = hexAt(x, y);
      if (!h) return;
      hover = h;
      const count = state.placedCount();
      const rot = state.active?.rot;
      const changed = state.tap(h);
      if (changed) {
        const now = state.placedCount();
        if (now > count) sound.popUp();
        else if (now < count) sound.popDown();
        else if (state.active?.rot !== rot) sound.click();
      }
      updateGhost();
    },
  });

  function setPhase(p: UiPhase): void {
    phase = p;
    gs.setAimVisible(p === 'building');
    ui.setPhase(p);
  }

  function play(): void {
    gs.marble.hideTrail();
    gs.marble.clearConfetti();
    ui.hideMessage();
    ui.hideWin();
    cancelPending();
    hover = null;
    state.deactivate();
    updateGhost();
    tutorial.onPlay();
    playback = new Playback(state.toLayout(), state.radius);
    resetRun();
    sound.beginRun(level?.world ?? 1);
    const motion = look === 'next' && !reducedMotion();
    runCam.enabled = motion;
    slow.enabled = motion;
    runCam.follow();
    setPhase('running');
  }

  function stop(): void {
    const wasFinished = phase === 'finished';
    const missed = wasFinished && playback !== null && playback.outcome !== 'goal';
    if (!missed) gs.marble.hideTrail();
    gs.marble.hideMarble();
    gs.marble.clearConfetti();
    ui.hideMessage();
    ui.hideWin();
    cancelPending();
    playback = null;
    resetRun();
    setPhase('building');
  }

  function finish(pb: Playback): void {
    setPhase('finished');
    if (pb.outcome === 'goal') {
      // The next look bursts its own confetti from the 'goal' event; classic keeps the old burst.
      if (look !== 'next') gs.marble.burst(goalPos.x, goalPos.y + 0.3, goalPos.z);
      if (level) {
        const lv = level;
        tutorial.onWin();
        const used = state.placedCount();
        const hintUsed = tutorial.hintUsed;
        // The hint caps a level at two marks (starsFor applies it too once it takes the 4th argument).
        const base = (starsFor as (l: LevelFile, reached: boolean, used: number, hint?: boolean) => 0 | 1 | 2 | 3)(lv, true, used, hintUsed);
        const stars = hintUsed ? Math.min(2, base) : base;
        const before = totalStars(levelIds);
        recordStars(lv.id, stars);
        // Crossing a threshold unlocks a marble (the best one if several at once).
        const won = newlyUnlocked(before, totalStars(levelIds), maxStars);
        pendingUnlock = won.length > 0 ? won[won.length - 1]! : null;
        const hasNext = LEVELS.findIndex((l) => l.id === lv.id) < LEVELS.length - 1;
        // Let the confetti (and the camera orbit) be seen before the card covers the board.
        const orbiting = look === 'next' && runCam.mode === 'orbit';
        winInfo = { stars, hasNext, used, par: lv.par, hintUsed };
        winDelay = orbiting ? ORBIT_MS + 150 : 900;
      } else {
        ui.showMessage('win', 'win');
      }
    } else {
      gs.marble.showTrail(pb.trail, pb.trailCount);
      // Let the camera settle back so the whole board and the ghost trail are in view.
      releaseDelay = 700;
      const reason = pb.missReason;
      ui.showMessage('miss', reason ? MISS_KEYS[reason] : 'miss');
      if (level) tutorial.onMiss();
    }
  }

  const keys: Record<string, () => void> = {
    q: () => {
      gs.iso.rotate(-1);
      ui.setTrayRotation(state.rotation, gs.iso.step);
    },
    e: () => {
      gs.iso.rotate(1);
      ui.setTrayRotation(state.rotation, gs.iso.step);
    },
    r: () => {
      if (phase === 'building' && route?.kind !== 'home') {
        state.rotate(1);
        updateGhost();
      }
    },
    '1': () => selectTool('straight'),
    '2': () => selectTool('curve'),
    '3': () => selectTool('drop'),
    '4': () => selectTool('lift'),
    '5': () => selectTool('cannon'),
    '6': () => selectTool('catcher'),
    '7': () => selectTool('erase'),
    '8': () => selectTool('trampoline'),
    '9': () => selectTool('erase'),
    escape: () => {
      if (phase !== 'building') stop();
    },
  };
  function selectTool(tool: Tool): void {
    if (phase !== 'building' || route?.kind === 'home') return;
    if (tool !== 'erase' && (!state.inTray(tool) || state.remaining(tool) <= 0)) return;
    state.setTool(tool);
    ui.setTool(tool);
    updateGhost();
  }
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    keys[e.key.toLowerCase()]?.();
  });

  const onResize = (): void => gs.resize();
  window.addEventListener('resize', onResize);
  const ro = new ResizeObserver(onResize);
  ro.observe(ui.dock);
  ro.observe(ui.top);

  let last = performance.now();
  /** Dev only (screenshots): scales frame time, e.g. `__rw.dev.timeScale = 0.2` for slow motion. */
  const dev = { timeScale: 1 };
  function frame(now: number): void {
    const dtMs = Math.min(now - last, 100) * (import.meta.env.DEV ? dev.timeScale : 1);
    last = now;
    tick(dtMs);
    requestAnimationFrame(frame);
  }
  function tick(dtMs: number, draw = true): void {
    gs.iso.update(dtMs);
    // Smoke and machines keep time with the slowed marble (playback rate; 1 outside slow motion).
    gs.update(dtMs, look === 'next' ? slow.rate : 1);
    ui.setFloatingTurn(phase === 'building' && !gs.iso.animating ? gs.activeScreenPos() : null);
    tutorial.frame();
    if (winDelay >= 0) {
      winDelay -= dtMs;
      if (winDelay < 0 && winInfo) {
        const info = winInfo;
        winInfo = null;
        ui.showWin(info);
        sound.win(info.stars);
        if (pendingUnlock) unlockDelay = 1500 + info.stars * 280;
      }
    }
    if (unlockDelay >= 0) {
      unlockDelay -= dtMs;
      if (unlockDelay < 0 && pendingUnlock) {
        const def = pendingUnlock;
        pendingUnlock = null;
        unlockCard.show(def);
      }
    }
    if (releaseDelay >= 0) {
      releaseDelay -= dtMs;
      if (releaseDelay < 0) runCam.release();
    }
    const isNext = look === 'next';
    if (playback) {
      // Slow motion stretches playback time only; the simulation steps exactly as before.
      const simDt = isNext ? slow.step(dtMs / 1000) : dtMs / 1000;
      if (playback.running) playback.advance(simDt);
      for (let ev = playback.nextEvent(); ev !== null; ev = playback.nextEvent()) {
        sound.event(ev);
        if (ev.kind === 'bell' && ev.bell) gs.ringBell(ev.bell.index);
        if (isNext) eventFx.dispatch(ev);
      }
      {
        const sx = playback.cur.x - playback.prev.x;
        const sy = playback.cur.y - playback.prev.y;
        const sz = playback.cur.z - playback.prev.z;
        sound.update(simDt, playback.running ? Math.sqrt(sx * sx + sy * sy + sz * sz) / SIM_DT : 0);
      }
      const a = playback.alpha;
      const { prev, cur } = playback;
      marblePos.x = prev.x + (cur.x - prev.x) * a;
      marblePos.y = prev.y + (cur.y - prev.y) * a;
      marblePos.z = prev.z + (cur.z - prev.z) * a;
      gs.marble.setMarble(marblePos.x, marblePos.y, marblePos.z);
      if (isNext) runFx.tick(simDt, marblePos);
      if (phase === 'running' && !playback.running) finish(playback);
    }
    if (isNext) {
      // The slow-motion moment: push-in, streak behind the marble, edge vignette.
      const depth = slow.depth;
      runCam.setPush(depth);
      gs.setVignette(depth);
      gs.motionTrail.update(dtMs / 1000, marblePos.x, marblePos.y, marblePos.z, depth > 0.05 && playback !== null && playback.running, gs.towardCamera());
      runCam.update(dtMs / 1000, playback ? marblePos : null);
      shake.update(dtMs / 1000);
      const active = runCam.active || shake.active;
      if (active || viewDirty) {
        gs.iso.setView(runCam.fx, runCam.fy, runCam.fz, runCam.zoom, runCam.orbit, shake.x, shake.y);
        viewDirty = active;
      }
    } else if (viewDirty) {
      runCam.release();
      runCam.fx = runCam.fy = runCam.fz = runCam.orbit = 0;
      runCam.zoom = 1;
      gs.iso.setView(0, 0, 0, 1, 0, 0, 0);
      viewDirty = false;
    }
    gs.marble.update((dtMs / 1000) * (isNext ? slow.rate : 1));
    if (route?.kind !== 'home' && draw) {
      gs.render();
      if (sampler) {
        const tier = sampler.push(dtMs);
        if (tier) {
          sampler = null;
          quality = tier;
          qualityKnown = true;
          saveQuality(tier);
          adaptive = asQuality(parseParams(location.hash).quality) ? null : new AdaptiveTier(tier);
          applySettings();
        }
      } else if (adaptive && look === 'next') {
        const lower = adaptive.push(dtMs);
        if (lower) {
          quality = lower;
          adaptDrops = adaptive.drops;
          saveQuality(lower);
          applySettings();
        }
      }
    }
    overlay.frame(dtMs, gs.renderer);
  }
  requestAnimationFrame(frame);

  if (import.meta.env.DEV) {
    const hook = {
      dev,
      /** Advance one frame by `ms` of frame time, without waiting for the browser (screenshot scripts); draws only when asked. */
      step: (ms: number, draw = false) => tick(ms, draw),
      slow,
      sound,
      audioLog: sound.log,
      runCam,
      gs,
      ui,
      tutorial,
      /** Client-pixel centre of a hex on screen (tests tap real tiles with it). */
      tileAt: (q: number, r: number, level = 0) => gs.screenBoxOfHex(q, r, level),
      play,
      stop,
      openLevel: (id: string) => go({ kind: 'level', id }),
      openFree: () => go({ kind: 'free' }),
      home: () => go({ kind: 'home' }),
    };
    Object.defineProperty(hook, 'state', { get: () => state, enumerable: true });
    (window as unknown as { __rw: unknown }).__rw = hook;
  }
  fromHash();
}

boot();
