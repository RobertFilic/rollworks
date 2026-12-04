/**
 * The introduction guide: a subtle pulsing highlight that shows what to do without any reading.
 * It follows the step machine in tutorialLogic.ts, rings real buttons and tiles (projected from the
 * 3D scene every frame), and never takes a tap (pointer-events: none). It only runs on chapter-0
 * levels. Also owns the "?" replay button and the Hint button, which appears after the first miss and
 * reveals ONE solution piece as a translucent placement (using it caps the level at two marks).
 */
import type { LevelFile } from '../core/types';
import type { BuildState } from '../build/buildState';
import { hintFor } from '../levels';
import type { GameScene } from '../render/scene';
import { ICONS } from './icons';
import { onLangChange, t } from './i18n';
import type { GameUI, UiPhase } from './ui';
import {
  isCorrect,
  markTutorialSeen,
  MissTracker,
  describeHint,
  planFor,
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
}

export class TutorialController {
  private readonly layer = div('tut');
  private readonly ring = div('tut-ring');
  private readonly skipBtn = document.createElement('button');
  private readonly helpBtn = document.createElement('button');
  private readonly hintBtn = document.createElement('button');
  private machine: TutorialMachine | null = null;
  private lastStep: TutorialStep = { kind: 'done' };
  private hint: Hint | null = null;
  private hinted = false;
  private readonly misses = new MissTracker();
  private pulsed: HTMLElement | null = null;
  private levelId: string | null = null;
  private shown = false;
  private hintWasShown = false;
  private cache = { ring: '', ringW: '' };

  constructor(
    root: HTMLElement,
    private readonly host: TutorialHost,
  ) {
    const { ui } = host;
    this.layer.append(this.ring);
    this.layer.hidden = true;

    this.skipBtn.type = 'button';
    this.skipBtn.className = 'ui-btn tut-skip';
    this.skipBtn.innerHTML = `<span class="ui-icon">${ICONS.close}</span>`;
    this.skipBtn.dataset.sfx = 'none';
    this.skipBtn.hidden = true;
    this.skipBtn.addEventListener('click', () => this.skip());

    this.helpBtn.type = 'button';
    this.helpBtn.className = 'ui-btn ui-tool ui-round ui-help';
    this.helpBtn.textContent = '?';
    this.helpBtn.hidden = true;
    this.helpBtn.addEventListener('click', () => this.replay());
    ui.top.querySelector('.ui-top-right')?.prepend(this.helpBtn);

    this.hintBtn.type = 'button';
    this.hintBtn.className = 'ui-btn ui-hintbtn';
    this.hintBtn.innerHTML = `<span class="ui-icon">${ICONS.hint}</span><span class="ui-hint-label"></span>`;
    this.hintBtn.hidden = true;
    this.hintBtn.addEventListener('click', () => this.showHint());
    ui.actions.append(this.hintBtn);
    root.append(this.layer, this.skipBtn);

    const labels = (): void => {
      this.helpBtn.setAttribute('aria-label', t('tutReplay'));
      this.hintBtn.setAttribute('aria-label', t('hintAria'));
      this.hintBtn.querySelector('.ui-hint-label')!.textContent = t('hint');
      this.skipBtn.setAttribute('aria-label', t('tutSkip'));
    };
    onLangChange(labels);
    labels();
  }

  /** True once the Hint was used on the open level: the level is capped at two marks. */
  get hintUsed(): boolean {
    return this.hinted;
  }

  /** A level (or the sandbox = null) was opened: reset help, and start the guide the first time. */
  openLevel(level: LevelFile | null): void {
    this.levelId = level?.id ?? null;
    this.misses.reset();
    this.hint = null;
    this.hinted = false;
    this.machine = null;
    this.lastStep = { kind: 'done' };
    this.host.gs.setHintGhost(null, []);
    this.clearPulse();
    this.hideLayer();
    if (!level) return;
    if (planFor(level) && !tutorialSeen(level.id)) this.start(level);
  }

  private start(level: LevelFile): void {
    const plan = planFor(level);
    this.machine = plan ? new TutorialMachine(plan) : null;
    this.hint = null;
  }

  /** "?" button: show the guide again. */
  replay(): void {
    const level = this.host.level();
    if (!level || !planFor(level)) return;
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

  /** Run was pressed. */
  onPlay(): void {
    this.hint = null;
    this.host.gs.setHintGhost(null, []);
    // Pressing Run early (before the guide got to it) doesn't end the lesson.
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
    this.host.gs.setHintGhost(null, []);
  }

  private showHint(): void {
    const level = this.host.level();
    if (!level) return;
    if (this.host.phase() !== 'building') this.host.stopRun();
    const placed = this.host.state().placed;
    const hint = describeHint(hintFor(level, placed), placed);
    if (!hint) return;
    // The guide (if any) gives way to the hint: one thing at a time.
    this.machine = null;
    this.hint = hint;
    this.hinted = true;
    this.hintWasShown = false;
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
        this.host.gs.setHintGhost(null, state.all);
        this.hideLayer();
        return;
      }
      this.showHintTarget(this.hint, state);
      return;
    }
    this.hideLayer();
  }

  private syncButtons(level: LevelFile | null, phase: UiPhase): void {
    const lesson = !!level && !!planFor(level);
    const canHint = !!level && this.misses.needsHelp && phase !== 'running';
    this.helpBtn.hidden = !lesson;
    if (this.hintBtn.hidden && canHint) {
      this.hintBtn.classList.remove('appear');
      void this.hintBtn.offsetWidth;
      this.hintBtn.classList.add('appear');
    }
    this.hintBtn.hidden = !canHint;
    this.skipBtn.hidden = !(this.machine && phase === 'building');
    this.skipBtn.style.bottom = `${this.host.ui.insets().bottom + 10}px`;
  }

  // ---- drawing ----

  private rectAnchor(el: HTMLElement | undefined): Anchor | null {
    if (!el || el.hidden) return null;
    const r = el.getBoundingClientRect();
    if (r.width === 0) return null;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, rx: r.width / 2 + 5, ry: r.height / 2 + 5, box: true };
  }

  private tileAnchor(q: number, r: number, level: number): Anchor {
    const b = this.host.gs.screenBoxOfHex(q, r, level);
    return { x: b.x, y: b.y, rx: b.rx * 0.92, ry: b.ry * 0.92, box: false };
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
        a = this.tileAnchor(step.target.q, step.target.r, step.target.level);
        break;
      case 'turn': {
        const float = step.active && !ui.floatEl.hidden ? ui.floatEl : null;
        pulse = float;
        a = float ? this.rectAnchor(float) : this.tileAnchor(step.target.q, step.target.r, step.target.level);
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
  }

  /** The hint: the piece itself, translucent, in the place and turn it belongs, with the tile ringed. */
  private showHintTarget(hint: Hint, state: BuildState): void {
    const t0 = hint.target;
    if (!this.hintWasShown) {
      this.hintWasShown = true;
      this.host.gs.setHintGhost(t0, state.all);
    }
    this.setPulse(null);
    this.draw(this.tileAnchor(t0.q, t0.r, t0.level));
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
    const sizeKey = `${w.toFixed(1)}x${h.toFixed(1)}`;
    if (c.ring !== ringKey || c.ringW !== sizeKey) {
      c.ring = ringKey;
      c.ringW = sizeKey;
      this.ring.style.width = `${w.toFixed(1)}px`;
      this.ring.style.height = `${h.toFixed(1)}px`;
      this.ring.style.transform = ringKey;
    }
  }

  private hideLayer(): void {
    this.setPulse(null);
    if (this.hint === null && this.hintWasShown) {
      this.hintWasShown = false;
      this.host.gs.setHintGhost(null, []);
    }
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
