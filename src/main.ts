/** Wire-up: state, scene, UI, input, and the frame loop. */
import { BuildState, type Tool } from './build/buildState';
import { Playback } from './build/playback';
import { pickHex } from './build/pick';
import { bindPointer } from './build/pointerInput';
import { SANDBOX } from './build/sandbox';
import { hexToWorld } from './core/hex';
import type { Hex, MissReason } from './core/types';
import { GameScene } from './render/scene';
import { GameUI, type UiPhase } from './ui/ui';
import { initLang, type StringKey } from './ui/i18n';


const MISS_KEYS: Record<MissReason, StringKey> = {
  'fell-off': 'missOff',
  'out-of-bounds': 'missOut',
  'rolled-back': 'missBack',
  'no-start': 'missStart',
};

function boot(): void {
  initLang();
  const root = document.getElementById('app')!;
  const canvas = document.createElement('canvas');
  canvas.id = 'game';
  root.append(canvas);

  const state = new BuildState(SANDBOX);
  let phase: UiPhase = 'building';
  let playback: Playback | null = null;
  let hover: Hex | null = null;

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
  });

  const gs = new GameScene(canvas, state.radius, () => ui.insets());
  gs.syncPieces(state.all);

  const goalPos = (() => {
    const g = state.fixed.find((p) => p.type === 'goal');
    return g ? hexToWorld(g, g.level) : { x: 0, y: 0, z: 0 };
  })();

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

  state.onChange(() => {
    gs.syncPieces(state.all);
    gs.setActive(state.active);
    ui.setTrayRotation(state.rotation, gs.iso.step);
  });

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
      state.tap(h);
      updateGhost();
    },
  });

  function setPhase(p: UiPhase): void {
    phase = p;
    ui.setPhase(p);
  }

  function play(): void {
    gs.marble.hideTrail();
    gs.marble.clearConfetti();
    ui.hideMessage();
    hover = null;
    state.deactivate();
    updateGhost();
    playback = new Playback(state.toLayout(), state.radius);
    setPhase('running');
  }

  function stop(): void {
    const wasFinished = phase === 'finished';
    const missed = wasFinished && playback !== null && playback.outcome !== 'goal';
    if (!missed) gs.marble.hideTrail();
    gs.marble.hideMarble();
    gs.marble.clearConfetti();
    ui.hideMessage();
    playback = null;
    setPhase('building');
  }

  function finish(pb: Playback): void {
    setPhase('finished');
    if (pb.outcome === 'goal') {
      gs.marble.burst(goalPos.x, goalPos.y + 0.3, goalPos.z);
      ui.showMessage('win', 'win');
    } else {
      gs.marble.showTrail(pb.trail, pb.trailCount);
      const reason = pb.missReason;
      ui.showMessage('miss', reason ? MISS_KEYS[reason] : 'miss');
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
      if (phase === 'building') {
        state.rotate(1);
        updateGhost();
      }
    },
    '1': () => selectTool('straight'),
    '2': () => selectTool('curve'),
    '3': () => selectTool('drop'),
    '4': () => selectTool('erase'),
    escape: () => {
      if (phase !== 'building') stop();
    },
  };
  function selectTool(tool: Tool): void {
    if (phase !== 'building') return;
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
  function frame(now: number): void {
    const dtMs = Math.min(now - last, 100);
    last = now;
    gs.iso.update(dtMs);
    gs.update(dtMs);
    ui.setFloatingTurn(phase === 'building' && !gs.iso.animating ? gs.activeScreenPos() : null);
    if (playback) {
      if (playback.running) playback.advance(dtMs / 1000);
      const a = playback.alpha;
      const { prev, cur } = playback;
      gs.marble.setMarble(prev.x + (cur.x - prev.x) * a, prev.y + (cur.y - prev.y) * a, prev.z + (cur.z - prev.z) * a);
      if (phase === 'running' && !playback.running) finish(playback);
    }
    gs.marble.update(dtMs / 1000);
    gs.render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  if (import.meta.env.DEV) (window as unknown as { __rw: unknown }).__rw = { state, gs, ui, play, stop };
  ui.setTrayRotation(state.rotation, gs.iso.step);
  updateGhost();
}

boot();
