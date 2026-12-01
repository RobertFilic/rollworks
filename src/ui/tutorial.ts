/**
 * The ghost hand: a cartoon pointer that shows a child what to do without any reading.
 * It follows the step machine in tutorialLogic.ts, points at real buttons and at tiles
 * (projected from the 3D scene every frame), and never takes a tap (pointer-events: none).
 * Also owns the "?" replay button, the 💡 help button that appears after repeated misses,
 * and the one-tile hint.
 */
import type { LevelFile, TrayPieceType } from '../core/types';
import type { BuildState } from '../build/buildState';
import type { GameScene } from '../render/scene';
import { PIECE_COLORS, cssColor } from '../render/palette';
import { ICONS } from './icons';
import { onLangChange, t } from './i18n';
import { ICON_OFFSET_DEG, type GameUI, type UiPhase } from './ui';
import {
  isCorrect,
  markTutorialSeen,
  MissTracker,
  pickHint,
  planFor,
  rotMatches,
  tutorialSeen,
  TutorialMachine,
  type Hint,
  type TutorialStep,
} from './tutorialLogic';

export interface TutorialHost {
  readonly ui: GameUI;
  readonly gs: GameScene;
  state(): BuildState;
  level(): LevelFile | null;
  phase(): UiPhase;
  /** Leave the result screen and go back to building. */
  stopRun(): void;
}

/** A pointing hand, fingertip at the top (viewBox x 36.5, y 5). */
const HAND_SVG = `<svg viewBox="0 0 84 100" aria-hidden="true">
<g stroke="#2b2d52" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round">
<rect x="14" y="40" width="54" height="50" rx="20" fill="#fff"/>
<rect x="29" y="5" width="15" height="52" rx="7.5" fill="#fff"/>
<rect x="46" y="34" width="17" height="24" rx="8.5" fill="#fff"/>
<rect x="55" y="40" width="15" height="22" rx="7.5" fill="#fff"/>
<path d="M18 52 Q4 50 6 62 Q10 74 24 76" fill="#fff"/>
<rect x="20" y="86" width="42" height="12" rx="5" fill="#ff6b81"/>
</g>
<path d="M31 14 V30" stroke="#ffd7dd" stroke-width="4" stroke-linecap="round" opacity=".9"/>
</svg>`;

function div(cls: string): HTMLDivElement {
  const d = document.createElement('div');
  d.className = cls;
  return d;
}

interface Anchor {
  x: number;
  y: number;
  /** Half-size of the ring around the target. */
  rx: number;
  ry: number;
  /** Button-shaped ring (rounded rectangle) instead of a tile ellipse. */
  box: boolean;
  /** Hand comes from above, pointing down (for targets low on the screen). */
  flip: boolean;
}

export class TutorialController {
  private readonly layer = div('tut');
  private readonly ring = div('tut-ring');
  private readonly hand = div('tut-hand');
  private readonly flipEl = div('tut-flip');
  private readonly bubble = div('tut-bubble');
  private readonly skipBtn = document.createElement('button');
  private readonly helpBtn = document.createElement('button');
  private readonly bulbBtn = document.createElement('button');
  private machine: TutorialMachine | null = null;
  private lastStep: TutorialStep = { kind: 'done' };
  private hint: Hint | null = null;
  private readonly misses = new MissTracker();
  private pulsed: HTMLElement | null = null;
  private levelId: string | null = null;
  private shown = false;
  private cache = { hand: '', ring: '', bubble: '', flip: false, bubbleKey: '', rot: NaN };

  constructor(
    root: HTMLElement,
    private readonly host: TutorialHost,
  ) {
    const { ui } = host;
    this.hand.append(this.flipEl);
    this.flipEl.innerHTML = `<div class="tut-hand-img">${HAND_SVG}</div><div class="tut-ripple"></div><div class="tut-ripple tut-ripple2"></div>`;
    this.layer.append(this.ring, this.hand, this.bubble);
    this.layer.hidden = true;

    this.skipBtn.type = 'button';
    this.skipBtn.className = 'ui-btn tut-skip';
    this.skipBtn.textContent = '✕';
    this.skipBtn.dataset.sfx = 'none';
    this.skipBtn.hidden = true;
    this.skipBtn.addEventListener('click', () => this.skip());

    const rowBreak = div('ui-rowbreak');
    this.helpBtn.type = 'button';
    this.helpBtn.className = 'ui-btn ui-tool ui-help';
    this.helpBtn.textContent = '?';
    this.helpBtn.hidden = true;
    this.helpBtn.addEventListener('click', () => this.replay());
    this.bulbBtn.type = 'button';
    this.bulbBtn.className = 'ui-btn ui-tool ui-bulb';
    this.bulbBtn.textContent = '💡';
    this.bulbBtn.hidden = true;
    this.bulbBtn.addEventListener('click', () => this.showHint());
    ui.top.append(rowBreak, this.bulbBtn, this.helpBtn);
    root.append(this.layer, this.skipBtn);

    const labels = (): void => {
      this.helpBtn.setAttribute('aria-label', t('tutReplay'));
      this.bulbBtn.setAttribute('aria-label', t('tutHint'));
      this.skipBtn.setAttribute('aria-label', t('tutSkip'));
    };
    onLangChange(labels);
    labels();
  }

  /** A level (or Free build = null) was opened: reset help, and start the tutorial the first time. */
  openLevel(level: LevelFile | null): void {
    this.levelId = level?.id ?? null;
    this.misses.reset();
    this.hint = null;
    this.machine = null;
    this.lastStep = { kind: 'done' };
    this.clearPulse();
    this.hideLayer();
    if (!level) return;
    if (planFor(level.id, level.solution) && !tutorialSeen(level.id)) this.start(level);
  }

  private start(level: LevelFile): void {
    const plan = planFor(level.id, level.solution);
    this.machine = plan ? new TutorialMachine(plan) : null;
    this.hint = null;
  }

  /** "?" button: show the walkthrough again. */
  replay(): void {
    const level = this.host.level();
    if (!level || !planFor(level.id, level.solution)) return;
    if (this.host.phase() !== 'building') this.host.stopRun();
    this.start(level);
  }

  skip(): void {
    if (this.machine && this.levelId) markTutorialSeen(this.levelId);
    this.machine = null;
    this.hint = null;
    this.clearPulse();
    this.hideLayer();
  }

  /** Play was pressed. */
  onPlay(): void {
    this.hint = null;
    // Pressing Play early (before the hand got to it) doesn't end the lesson.
    if (this.machine && this.lastStep.kind === 'play') {
      if (this.levelId) markTutorialSeen(this.levelId);
      this.machine = null;
    }
    this.clearPulse();
    this.hideLayer();
  }

  onMiss(): void {
    this.misses.miss();
  }

  onWin(): void {
    this.misses.reset();
    this.hint = null;
  }

  private showHint(): void {
    const level = this.host.level();
    if (!level) return;
    if (this.host.phase() !== 'building') this.host.stopRun();
    const hint = pickHint(level.solution, this.host.state().placed);
    if (!hint) return;
    // The lesson (if any) gives way to the hint: one thing at a time.
    this.machine = null;
    this.hint = hint;
    this.cache.bubbleKey = '';
  }

  /** Every frame, after the camera and floating button have moved. */
  frame(): void {
    const level = this.host.level();
    const phase = this.host.phase();
    this.syncButtons(level, phase);
    if (!level || phase !== 'building') {
      this.hideLayer();
      return;
    }
    const state = this.host.state();
    if (this.machine) {
      const step = this.machine.update({
        tool: state.tool,
        placed: state.placed,
        activeId: state.activeId,
        remaining: (type) => state.remaining(type),
        played: false,
      });
      this.lastStep = step;
      if (this.machine.finished) {
        if (this.levelId) markTutorialSeen(this.levelId);
        this.machine = null;
        this.clearPulse();
        this.hideLayer();
        return;
      }
      this.showStep(step);
      return;
    }
    if (this.hint) {
      if (isCorrect(this.hint.target, state.placed)) {
        this.hint = null;
        this.hideLayer();
        return;
      }
      this.showHintTarget(this.hint, state);
      return;
    }
    this.hideLayer();
  }

  private syncButtons(level: LevelFile | null, phase: UiPhase): void {
    const hasLesson = !!level && !!planFor(level.id, level.solution);
    const bulb = !!level && this.misses.needsHelp && phase !== 'running';
    this.helpBtn.hidden = !hasLesson;
    this.bulbBtn.hidden = !bulb;
    document.body.dataset.row2 = hasLesson || bulb ? '1' : '';
    this.skipBtn.hidden = !(this.machine && phase === 'building');
    this.skipBtn.style.bottom = `${this.host.ui.insets().bottom + 10}px`;
  }

  // ---- drawing ----

  private rectAnchor(el: HTMLElement | undefined, flip?: boolean): Anchor | null {
    if (!el || el.hidden) return null;
    const r = el.getBoundingClientRect();
    if (r.width === 0) return null;
    const y = r.top + r.height / 2;
    return { x: r.left + r.width / 2, y, rx: r.width / 2 + 6, ry: r.height / 2 + 6, box: true, flip: flip ?? y > window.innerHeight * 0.6 };
  }

  private tileAnchor(q: number, r: number, level: number, flip: boolean): Anchor {
    const b = this.host.gs.screenBoxOfHex(q, r, level);
    return { x: b.x, y: b.y, rx: b.rx * 0.92, ry: b.ry * 0.92, box: false, flip };
  }

  private showStep(step: TutorialStep): void {
    const { ui } = this.host;
    let a: Anchor | null = null;
    let pulse: HTMLElement | null = null;
    switch (step.kind) {
      case 'tool':
        pulse = ui.toolEl(step.type) ?? null;
        a = this.rectAnchor(pulse ?? undefined);
        break;
      case 'place':
        a = this.tileAnchor(step.target.q, step.target.r, step.target.level, false);
        break;
      case 'turn': {
        const float = step.active && !ui.floatEl.hidden ? ui.floatEl : null;
        pulse = float;
        a = float ? this.rectAnchor(float, true) : this.tileAnchor(step.target.q, step.target.r, step.target.level, false);
        break;
      }
      case 'reset':
        pulse = ui.resetEl;
        a = this.rectAnchor(pulse);
        break;
      case 'play':
        pulse = ui.playEl;
        a = this.rectAnchor(pulse);
        break;
      case 'done':
        break;
    }
    this.setPulse(pulse);
    if (!a) {
      this.hideLayer();
      return;
    }
    this.draw(a);
    this.setBubble(null);
  }

  private showHintTarget(hint: Hint, state: BuildState): void {
    const t0 = hint.target;
    const a = this.tileAnchor(t0.q, t0.r, t0.level, false);
    this.setPulse(null);
    this.draw(a);
    // The piece itself, drawn the way it should sit, plus a turn symbol when it only needs turning.
    const placed = state.placed.find((p) => p.type === t0.type && p.q === t0.q && p.r === t0.r);
    const needsTurn = !!placed && !rotMatches(t0.type, placed.rot, t0.rot);
    this.setBubble({ x: a.x, y: a.y - a.ry - 44 }, t0.type as TrayPieceType, t0.rot, needsTurn);
  }

  private draw(a: Anchor): void {
    this.shown = true;
    this.layer.hidden = false;
    document.body.dataset.tut = '1';
    const c = this.cache;
    const w = Math.max(a.rx * 2, 44);
    const h = Math.max(a.ry * 2, 44);
    this.ring.classList.toggle('box', a.box);
    const ringKey = `translate(${(a.x - w / 2).toFixed(1)}px, ${(a.y - h / 2).toFixed(1)}px)`;
    if (c.ring !== ringKey || this.ring.style.width !== `${w.toFixed(1)}px`) {
      c.ring = ringKey;
      this.ring.style.width = `${w.toFixed(1)}px`;
      this.ring.style.height = `${h.toFixed(1)}px`;
      this.ring.style.transform = ringKey;
    }
    const x = Math.min(Math.max(a.x, 12), window.innerWidth - 12);
    const handKey = `translate(${x.toFixed(1)}px, ${a.y.toFixed(1)}px)`;
    if (c.hand !== handKey) {
      c.hand = handKey;
      this.hand.style.transform = handKey;
    }
    if (c.flip !== a.flip) {
      c.flip = a.flip;
      this.flipEl.classList.toggle('flip', a.flip);
    }
  }

  private setBubble(at: { x: number; y: number } | null, type?: TrayPieceType, rot = 0, turn = false): void {
    if (!at || !type) {
      this.bubble.hidden = true;
      this.cache.bubble = '';
      return;
    }
    this.bubble.hidden = false;
    const key = `${type}|${turn}`;
    if (this.cache.bubbleKey !== key) {
      this.cache.bubbleKey = key;
      this.cache.rot = NaN;
      this.bubble.style.setProperty('--piece', cssColor(PIECE_COLORS[type]));
      this.bubble.innerHTML = `<span class="tut-b-piece"><span class="ui-icon">${ICONS[type]}</span></span>${turn ? `<span class="tut-b-turn">${ICONS.turnPiece}</span>` : ''}`;
    }
    const deg = (rot + this.host.gs.iso.step) * 60 + ICON_OFFSET_DEG[type];
    if (this.cache.rot !== deg) {
      this.cache.rot = deg;
      this.bubble.querySelector<HTMLElement>('.ui-icon')!.style.transform = `rotate(${deg}deg)`;
    }
    const ins = this.host.ui.insets();
    const x = Math.min(Math.max(at.x, 50), window.innerWidth - 50);
    const y = Math.max(at.y, ins.top + 40);
    const k = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    if (this.cache.bubble !== k) {
      this.cache.bubble = k;
      this.bubble.style.transform = k;
    }
  }

  private hideLayer(): void {
    this.setPulse(null);
    if (!this.shown) return;
    this.shown = false;
    this.layer.hidden = true;
    document.body.dataset.tut = '';
  }

  private setPulse(el: HTMLElement | null): void {
    if (this.pulsed === el) return;
    this.pulsed?.classList.remove('tut-pulse');
    this.pulsed = el;
    el?.classList.add('tut-pulse');
  }

  private clearPulse(): void {
    this.setPulse(null);
  }
}
