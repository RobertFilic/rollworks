/** DOM overlay: segmented piece tray, camera and rotate buttons, run/stop, messages, the Solved sheet. */
import type { TrayPieceType } from '../core/types';
import { TRAY_PIECES } from '../track/pieces';
import type { BuildState, Tool } from '../build/buildState';
import { PIECE_COLORS, cssColor } from '../render/palette';
import { ICONS, markSvg } from './icons';
import { getLang, onLangChange, t, type StringKey } from './i18n';
import { chapterName } from './chapters';
import './ui.css';

/**
 * Per-icon correction so a tray icon matches the piece as it appears on screen.
 * A ground direction at world angle θ shows on screen (clockwise from right) at
 * θ + azimuth, and the camera starts at azimuth 120°. At rot 0 the pieces show:
 * straight 90°/270°, curve 90°/210°, drop running toward 270°, lift/cannon/catcher
 * outputs toward 90°. The SVGs are drawn as straight 0°/180°, curve 180°/60°,
 * drop arrow → 0°, machines output → 0°, hence these offsets.
 */
export const ICON_OFFSET_DEG: Record<TrayPieceType, number> = {
  straight: 90,
  curve: 30,
  drop: 270,
  // Lift, cannon and catcher all run / fire / output toward side 0 (ground angle -30°,
  // screen 90° at rot 0). Their SVGs point right (0°), so the offset is 90.
  lift: 90,
  cannon: 90,
  catcher: 90,
  // Trampoline: arrow on the pad points toward side 0, like the machines above.
  trampoline: 90,
};

export interface UiHandlers {
  onTool(tool: Tool): void;
  onRotatePiece(): void;
  onRotateCamera(dir: 1 | -1): void;
  onPlay(): void;
  onStop(): void;
  onHome(): void;
  onResetPieces(): void;
  onNext(): void;
  onRetry(): void;
  onSettings(): void;
}

/** What the header shows while a level is played (null = Sandbox). */
export interface LevelInfo {
  order: number;
  name: { en: string; sl: string };
  /** Chapter (0 = Introduction). */
  world: number;
}

export interface WinInfo {
  /** Marks earned, 0..3. */
  stars: number;
  hasNext: boolean;
  /** Pieces the player used from the tray, and the level's par. */
  used: number;
  par: number;
  hintUsed: boolean;
}

export type UiPhase = 'building' | 'running' | 'finished';
export type MessageKind = 'win' | 'miss';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  e.innerHTML = html;
  return e;
}

export class GameUI {
  readonly top = el('div', 'ui-top');
  readonly dock = el('div', 'ui-dock');
  /** The row beside Run (Clear on the left, Hint on the right): the tutorial adds its Hint button here. */
  readonly actions = el('div', 'ui-actions');
  private readonly toolButtons = new Map<Tool, HTMLButtonElement>();
  private readonly labelled: Array<{ node: HTMLElement; key: StringKey; attr?: 'aria-label' }> = [];
  private readonly playBtn: HTMLButtonElement;
  private readonly playIcon: HTMLElement;
  private readonly playLabel: HTMLElement;
  private readonly rotateBtn: HTMLButtonElement;
  private readonly floatBtn: HTMLButtonElement;
  private floatShown = false;
  private readonly toast = el('div', 'ui-toast');
  private readonly hint = el('div', 'ui-hint');
  private phase: UiPhase = 'building';
  private message: { kind: MessageKind; key: StringKey } | null = null;
  private readonly homeBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;
  private readonly levelLabel = el('div', 'ui-level');
  private readonly tools = el('div', 'ui-tools');
  private readonly badges = new Map<Tool, HTMLElement>();
  private readonly win = el('div', 'ui-win');
  private winInfo: WinInfo | null = null;
  private winLang = getLang();
  private levelInfo: LevelInfo | null = null;
  private placedNone = true;

  constructor(
    root: HTMLElement,
    private readonly handlers: UiHandlers,
  ) {
    // Top bar: levels on the left, the level's name in the middle, view and settings on the right.
    const camL = this.iconButton('camLeft', 'camLeft', () => handlers.onRotateCamera(-1));
    const camR = this.iconButton('camRight', 'camRight', () => handlers.onRotateCamera(1));
    const settings = this.iconButton('settings', 'settings', () => handlers.onSettings());
    settings.dataset.sfx = 'tap';
    this.homeBtn = this.iconButton('back', 'homeBtn', () => handlers.onHome());
    for (const b of [camL, camR, settings, this.homeBtn]) b.classList.add('ui-round');
    const right = el('div', 'ui-top-right');
    right.append(camL, camR, settings);
    this.top.append(this.homeBtn, this.levelLabel, right);

    // Dock: one compact segmented bar (pieces, eraser, rotate), then Clear / Run.
    for (const type of TRAY_PIECES) this.tools.append(this.toolButton(type));
    this.tools.append(this.toolButton('erase'));
    this.rotateBtn = this.iconButton('turnPiece', 'turnPiece', () => handlers.onRotatePiece(), true);
    this.rotateBtn.classList.add('ui-rotate');
    this.rotateBtn.dataset.sfx = 'click';
    this.tools.append(this.rotateBtn);

    this.playBtn = this.button('ui-btn ui-play', '', () => {
      if (this.phase === 'building') handlers.onPlay();
      else handlers.onStop();
    });
    this.playIcon = el('span', 'ui-icon');
    this.playLabel = el('span', 'ui-play-label');
    this.playBtn.append(this.playIcon, this.playLabel);

    // Floating rotate button that follows the active piece.
    this.floatBtn = this.button('ui-btn ui-float', `<span class="ui-icon">${ICONS.turnPiece}</span>`, () => handlers.onRotatePiece());
    this.labelled.push({ node: this.floatBtn, key: 'turnActive', attr: 'aria-label' });
    this.floatBtn.hidden = true;
    this.floatBtn.dataset.sfx = 'click';
    // Never let a press here reach anything underneath.
    for (const ev of ['pointerdown', 'pointerup', 'touchstart']) this.floatBtn.addEventListener(ev, (e) => e.stopPropagation());

    this.resetBtn = this.iconButton('clear', 'resetPieces', () => handlers.onResetPieces());
    this.resetBtn.classList.add('ui-resetpieces', 'ui-quiet');
    this.actions.append(this.resetBtn, this.playBtn);
    this.dock.append(this.tools, this.actions);
    this.hint.setAttribute('aria-live', 'polite');
    this.toast.setAttribute('role', 'status');
    this.win.hidden = true;
    root.append(this.top, this.dock, this.toast, this.hint, this.floatBtn, this.win);

    onLangChange(() => this.refreshText());
    this.refreshText();
    this.setPhase('building');
    this.setTool('straight');
  }

  /** Buttons the tutorial points at. */
  toolEl(tool: Tool): HTMLElement | undefined {
    return this.toolButtons.get(tool);
  }
  get playEl(): HTMLElement {
    return this.playBtn;
  }
  get resetEl(): HTMLElement {
    return this.resetBtn;
  }
  get floatEl(): HTMLElement {
    return this.floatBtn;
  }
  get rotateEl(): HTMLElement {
    return this.rotateBtn;
  }

  private button(cls: string, html: string, onClick: () => void): HTMLButtonElement {
    const b = el('button', cls, html);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  /** An icon button; `withLabel` adds the small caption (shown on wide screens only). */
  private iconButton(icon: keyof typeof ICONS, labelKey: StringKey, onClick: () => void, withLabel = false): HTMLButtonElement {
    const b = this.button('ui-btn ui-tool', `<span class="ui-icon">${ICONS[icon]}</span>`, onClick);
    this.labelled.push({ node: b, key: labelKey, attr: 'aria-label' });
    if (withLabel) {
      const l = el('span', 'ui-label');
      this.labelled.push({ node: l, key: labelKey });
      b.append(l);
    }
    return b;
  }

  private toolButton(tool: Tool): HTMLButtonElement {
    const b = this.iconButton(
      tool,
      tool,
      () => {
        if (!b.classList.contains('empty')) this.handlers.onTool(tool);
      },
      true,
    );
    b.classList.add('ui-seg');
    const badge = el('span', 'ui-badge');
    badge.hidden = true;
    b.append(badge);
    this.badges.set(tool, badge);
    if (tool !== 'erase') b.style.setProperty('--piece', cssColor(PIECE_COLORS[tool as TrayPieceType]));
    b.dataset.tool = tool;
    this.toolButtons.set(tool, b);
    return b;
  }

  /** Highlight the selected tool. */
  setTool(tool: Tool): void {
    for (const [k, b] of this.toolButtons) {
      b.classList.toggle('selected', k === tool);
      b.setAttribute('aria-pressed', String(k === tool));
    }
  }

  /** Header for a level (info) or Sandbox (null). */
  setLevel(info: LevelInfo | null): void {
    this.levelInfo = info;
    document.body.dataset.mode = info ? 'level' : 'free';
    document.body.dataset.chapter = String(info ? info.world : 1);
    this.hideWin();
    this.hideMessage();
    this.refreshText();
  }

  /** Show/hide tray buttons and count badges from the build state. Cheap; call on every change. */
  setTray(state: BuildState): void {
    let shown = 0;
    for (const [tool, b] of this.toolButtons) {
      if (tool === 'erase') continue;
      const type = tool as TrayPieceType;
      b.hidden = !state.inTray(type);
      if (!b.hidden) shown++;
      const left = state.remaining(type);
      const badge = this.badges.get(tool);
      if (badge) {
        badge.hidden = !Number.isFinite(left);
        if (Number.isFinite(left)) badge.textContent = String(left);
      }
      b.classList.toggle('empty', left <= 0);
    }
    // One row up to six segments (pieces + eraser + rotate); more wrap into two even rows.
    const items = shown + 2;
    this.tools.style.setProperty('--cols', String(items <= 6 ? items : Math.ceil(items / 2)));
    this.tools.dataset.rows = items <= 6 ? '1' : '2';
    this.resetBtn.hidden = state.trayLimit === undefined;
    const none = state.placedCount() === 0;
    if (none !== this.placedNone) {
      this.placedNone = none;
      this.refreshHint();
    }
  }

  /** The Solved sheet. */
  showWin(info: WinInfo): void {
    this.winInfo = info;
    this.win.hidden = false;
    this.renderWin();
  }

  hideWin(): void {
    this.winInfo = null;
    this.win.hidden = true;
  }

  private renderWin(): void {
    const info = this.winInfo;
    if (!info) return;
    this.winLang = getLang();
    const lang = getLang();
    const marks = [1, 2, 3].map((i) => `<span class="ui-win-mark${i <= info.stars ? ' earned' : ''}" style="--i:${i - 1}">${markSvg(i <= info.stars)}</span>`).join('');
    const where = this.levelInfo ? `${chapterName(this.levelInfo.world, getLang())} · ${String(this.levelInfo.order).padStart(2, '0')}` : t('freeBuild');
    const name = this.levelInfo ? this.levelInfo.name[lang] : '';
    this.win.innerHTML = `<div class="ui-win-sheet" role="dialog" aria-live="polite"><div class="ui-win-where"></div><div class="ui-win-text"></div><div class="ui-win-marks" role="img"></div><div class="ui-win-note"></div><div class="ui-win-buttons"></div></div>`;
    this.win.querySelector('.ui-win-where')!.textContent = name ? `${where} — ${name}` : where;
    this.win.querySelector('.ui-win-text')!.textContent = t('win');
    const m = this.win.querySelector('.ui-win-marks')!;
    m.innerHTML = marks;
    m.setAttribute('aria-label', `${info.stars} ${t('starsWord')}`);
    const note = info.hintUsed ? t('hintUsedNote') : `${info.used} ${t('solvedIn')} · ${t('par')} ${info.par}`;
    this.win.querySelector('.ui-win-note')!.textContent = note;
    const box = this.win.querySelector('.ui-win-buttons')!;
    const add = (cls: string, label: string, fn: () => void): void => {
      const b = this.button(`ui-btn ui-win-btn ${cls}`, '', fn);
      b.textContent = label;
      box.append(b);
    };
    if (info.hasNext) add('primary', t('nextLevel'), () => this.handlers.onNext());
    add('', t('tryAgain'), () => this.handlers.onRetry());
    add('quiet', t('levels'), () => this.handlers.onHome());
  }

  setPhase(phase: UiPhase): void {
    this.phase = phase;
    document.body.dataset.phase = phase;
    for (const b of this.toolButtons.values()) b.disabled = phase !== 'building';
    this.resetBtn.disabled = phase !== 'building';
    this.rotateBtn.disabled = phase !== 'building';
    if (phase !== 'building') this.setFloatingTurn(null);
    this.refreshHint();
    this.refreshText();
  }

  /**
   * Put the floating rotate button at a client-pixel point (centre of the button),
   * clamped inside the viewport; null hides it. Cheap enough to call every frame.
   */
  setFloatingTurn(pos: { x: number; y: number } | null): void {
    const show = pos !== null && this.phase === 'building';
    if (this.floatShown !== show) {
      this.floatShown = show;
      this.floatBtn.hidden = !show;
    }
    if (!show || !pos) return;
    const half = 24;
    const m = 8;
    const ins = this.insets();
    const x = Math.min(Math.max(pos.x, half + m), window.innerWidth - half - m);
    const y = Math.min(Math.max(pos.y - 58, ins.top + half + m), window.innerHeight - ins.bottom - half - m);
    this.floatBtn.style.transform = `translate(${(x - half).toFixed(1)}px, ${(y - half).toFixed(1)}px)`;
  }

  /** Turn the tray icons to match the current piece rotation as seen on screen. */
  setTrayRotation(rot: number, cameraStep: number): void {
    const deg = (rot + cameraStep) * 60;
    for (const [tool, b] of this.toolButtons) {
      if (tool === 'erase') continue;
      const icon = b.querySelector<HTMLElement>('.ui-icon');
      if (icon) icon.style.transform = `rotate(${deg + ICON_OFFSET_DEG[tool]}deg)`;
    }
  }

  /** A short line under the header (a miss, or a win in Sandbox). The optional third argument is ignored. */
  showMessage(kind: MessageKind, key: StringKey, _icon?: string): void {
    this.message = { kind, key };
    this.toast.className = `ui-toast show ${kind}`;
    this.refreshText();
  }

  hideMessage(): void {
    this.message = null;
    this.toast.className = 'ui-toast';
  }

  /** Pixels covered by overlay chrome, so the 3D view can centre in what is left. */
  insets(): { top: number; bottom: number } {
    return { top: this.top.offsetHeight, bottom: this.dock.offsetHeight };
  }

  private refreshHint(): void {
    // The one-line instruction is only for the first levels and the sandbox, and only on an empty board.
    const intro = !this.levelInfo || this.levelInfo.world === 0;
    this.hint.hidden = !(this.phase === 'building' && intro && this.placedNone);
  }

  private refreshText(): void {
    for (const { node, key, attr } of this.labelled) {
      if (attr) node.setAttribute(attr, t(key));
      else node.textContent = t(key);
    }
    const icon = this.phase === 'building' ? 'play' : this.phase === 'running' ? 'stop' : 'reset';
    const label: StringKey = this.phase === 'building' ? 'play' : this.phase === 'running' ? 'stop' : 'reset';
    this.playIcon.innerHTML = ICONS[icon];
    this.playLabel.textContent = t(label);
    this.playBtn.classList.toggle('running', this.phase === 'running');
    this.hint.textContent = t('hintStart');
    this.refreshHint();
    const info = this.levelInfo;
    this.levelLabel.hidden = false;
    if (info) {
      this.levelLabel.innerHTML = '<span class="ui-level-name"></span><span class="ui-level-where"></span>';
      this.levelLabel.querySelector('.ui-level-name')!.textContent = info.name[getLang()];
      this.levelLabel.querySelector('.ui-level-where')!.textContent = `${chapterName(info.world, getLang())} · ${String(info.order).padStart(2, '0')}`;
    } else {
      this.levelLabel.innerHTML = '<span class="ui-level-name"></span><span class="ui-level-where"></span>';
      this.levelLabel.querySelector('.ui-level-name')!.textContent = t('freeBuild');
    }
    if (this.winInfo && this.winLang !== getLang()) this.renderWin();
    if (this.message) {
      this.toast.innerHTML = `<span class="ui-toast-dot" aria-hidden="true"></span><span class="ui-toast-text"></span>`;
      this.toast.querySelector('.ui-toast-text')!.textContent = t(this.message.key);
    }
  }
}
