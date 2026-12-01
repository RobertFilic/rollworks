/** DOM overlay: piece tray, camera/rotate buttons, play/stop, messages, language toggle. */
import type { TrayPieceType } from '../core/types';
import { TRAY_PIECES } from '../track/pieces';
import type { BuildState, Tool } from '../build/buildState';
import { PIECE_COLORS, cssColor } from '../render/palette';
import { ICONS, starSvg } from './icons';
import { getLang, onLangChange, setLang, t, type StringKey } from './i18n';
import { createSoundButton } from './soundButton';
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
}

/** What the header shows while a level is played (null = Free build). */
export interface LevelInfo {
  order: number;
  name: { en: string; sl: string };
}

export interface WinInfo {
  stars: number;
  hasNext: boolean;
  /** Client-pixel point (the goal) the earned stars fly out from; omit for no flight. */
  flyFrom?: { x: number; y: number };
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
  private readonly toolButtons = new Map<Tool, HTMLButtonElement>();
  private readonly labelled: Array<{ node: HTMLElement; key: StringKey; attr?: 'aria-label' }> = [];
  private readonly playBtn: HTMLButtonElement;
  private readonly playIcon: HTMLElement;
  private readonly playLabel: HTMLElement;
  private readonly rotateBtn: HTMLButtonElement;
  private readonly langBtn: HTMLButtonElement;
  private readonly floatBtn: HTMLButtonElement;
  private floatShown = false;
  private readonly toast = el('div', 'ui-toast');
  private readonly hint = el('div', 'ui-hint');
  private phase: UiPhase = 'building';
  private message: { kind: MessageKind; key: StringKey; icon?: string } | null = null;
  private readonly homeBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;
  private readonly levelLabel = el('div', 'ui-level');
  private readonly tools = el('div', 'ui-tools');
  private readonly badges = new Map<Tool, HTMLElement>();
  private readonly win = el('div', 'ui-win');
  private winInfo: WinInfo | null = null;
  private winLang = getLang();
  private levelInfo: LevelInfo | null = null;

  constructor(
    root: HTMLElement,
    private readonly handlers: UiHandlers,
  ) {
    // Top bar: language left, camera turn right.
    this.langBtn = this.button('ui-btn ui-lang', '', () => setLang(getLang() === 'en' ? 'sl' : 'en'));
    this.langBtn.setAttribute('aria-label', 'Language / Jezik');
    const camL = this.iconButton('camLeft', 'camLeft', () => handlers.onRotateCamera(-1));
    const camR = this.iconButton('camRight', 'camRight', () => handlers.onRotateCamera(1));
    this.homeBtn = this.iconButton('home', 'homeBtn', () => handlers.onHome());
    this.top.append(this.homeBtn, this.langBtn, createSoundButton(), el('div', 'ui-spacer'), camL, camR, this.levelLabel);

    // Dock: tool row + play.
    const tools = this.tools;
    for (const type of TRAY_PIECES) tools.append(this.toolButton(type));
    tools.append(this.toolButton('erase'));
    this.rotateBtn = this.iconButton('turnPiece', 'turnPiece', () => handlers.onRotatePiece(), true);
    this.rotateBtn.classList.add('ui-rotate');
    this.rotateBtn.dataset.sfx = 'click';
    tools.append(this.rotateBtn);

    this.playBtn = this.button('ui-btn ui-play', '', () => {
      if (this.phase === 'building') handlers.onPlay();
      else handlers.onStop();
    });
    this.playIcon = el('span', 'ui-icon');
    this.playLabel = el('span', 'ui-play-label');
    this.playBtn.append(this.playIcon, this.playLabel);

    // Floating turn button that follows the active piece.
    this.floatBtn = this.button('ui-btn ui-float', `<span class="ui-icon">${ICONS.turnPiece}</span>`, () => handlers.onRotatePiece());
    this.labelled.push({ node: this.floatBtn, key: 'turnActive', attr: 'aria-label' });
    this.floatBtn.hidden = true;
    this.floatBtn.dataset.sfx = 'click';
    // Never let a press here reach anything underneath.
    for (const ev of ['pointerdown', 'pointerup', 'touchstart']) this.floatBtn.addEventListener(ev, (e) => e.stopPropagation());

    this.resetBtn = this.iconButton('reset', 'resetPieces', () => handlers.onResetPieces(), true);
    this.resetBtn.classList.add('ui-resetpieces');
    const actions = el('div', 'ui-actions');
    actions.append(this.resetBtn, this.playBtn);
    this.dock.append(tools, actions);
    this.hint.setAttribute('aria-live', 'polite');
    this.toast.setAttribute('role', 'status');
    this.win.hidden = true;
    root.append(this.top, this.dock, this.toast, this.hint, this.floatBtn, this.win);

    onLangChange(() => this.refreshText());
    this.refreshText();
    this.setPhase('building');
    this.setTool('straight');
  }

  /** Buttons the ghost hand points at. */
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
    const badge = el('span', 'ui-badge');
    badge.hidden = true;
    b.append(badge);
    this.badges.set(tool, badge);
    if (tool !== 'erase') b.style.setProperty('--piece', cssColor(PIECE_COLORS[tool as TrayPieceType]));
    else b.style.setProperty('--piece', '#ff6b81');
    b.dataset.tool = tool;
    this.toolButtons.set(tool, b);
    return b;
  }

  /** Highlight the selected tool. */
  setTool(tool: Tool): void {
    for (const [k, b] of this.toolButtons) b.classList.toggle('selected', k === tool);
  }

  /** Header for a level (info) or Free build (null). */
  setLevel(info: LevelInfo | null): void {
    this.levelInfo = info;
    document.body.dataset.mode = info ? 'level' : 'free';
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
    // Up to 3 piece types fit one row with eraser and turn; 4-6 wrap into two rows of 4; 7 (+eraser +turn = 9) go in 5 columns.
    this.tools.dataset.rows = shown > 6 ? '3' : shown > 3 ? '2' : '1';
    this.resetBtn.hidden = state.trayLimit === undefined;
  }

  /** Celebration card for a solved level. */
  showWin(info: WinInfo): void {
    this.winInfo = info;
    this.win.hidden = false;
    this.renderWin();
    if (info.flyFrom) this.flyStars(info.flyFrom, info.stars);
  }

  /** Earned stars fly from a point on screen (the goal) to their places on the win card. */
  private flyStars(from: { x: number; y: number }, count: number): void {
    const targets = this.win.querySelectorAll('.ui-win-star.earned');
    const half = 20;
    targets.forEach((target, i) => {
      if (i >= count || typeof target.animate !== 'function') return;
      const r = target.getBoundingClientRect();
      const tx = r.left + r.width / 2;
      const ty = r.top + r.height / 2;
      const star = el('div', 'ui-flystar', starSvg(true));
      document.body.append(star);
      const at = (x: number, y: number, s: number, rot: number): string => `translate(${x - half}px, ${y - half}px) scale(${s}) rotate(${rot}deg)`;
      const mx = (from.x + tx) / 2 + (i - 1) * 40;
      const my = Math.min(from.y, ty) - 70;
      const anim = star.animate(
        [
          { transform: at(from.x, from.y, 0.3, -30), opacity: 0 },
          { transform: at(mx, my, 1.2, 160), opacity: 1, offset: 0.45 },
          { transform: at(tx, ty, r.width / 40 * 0.9, 360), opacity: 0.9 },
        ],
        { duration: 640, delay: i * 140, easing: 'cubic-bezier(.35,.1,.4,1)', fill: 'both' },
      );
      anim.onfinish = () => star.remove();
    });
  }

  hideWin(): void {
    for (const f of document.querySelectorAll('.ui-flystar')) f.remove();
    this.winInfo = null;
    this.win.hidden = true;
  }

  private renderWin(): void {
    const info = this.winInfo;
    if (!info) return;
    this.winLang = getLang();
    const stars = [1, 2, 3].map((i) => `<span class="ui-win-star${i <= info.stars ? ' earned' : ''}" style="--i:${i - 1}">${starSvg(i <= info.stars)}</span>`).join('');
    this.win.classList.toggle('fly', !!info.flyFrom);
    this.win.innerHTML = `<div class="ui-win-card" role="dialog" aria-live="polite"><div class="ui-win-stars" role="img" aria-label="${info.stars} ${t('starsWord')}">${stars}</div><div class="ui-win-text"></div><div class="ui-win-buttons"></div></div>`;
    this.win.querySelector('.ui-win-text')!.textContent = t('win');
    const box = this.win.querySelector('.ui-win-buttons')!;
    const add = (cls: string, label: string, fn: () => void): void => {
      const b = this.button(`ui-btn ui-win-btn ${cls}`, '', fn);
      b.textContent = label;
      box.append(b);
    };
    if (info.hasNext) add('primary', `${t('nextLevel')} ▶`, () => this.handlers.onNext());
    add('', t('tryAgain'), () => this.handlers.onRetry());
    add('', t('levels'), () => this.handlers.onHome());
  }

  setPhase(phase: UiPhase): void {
    this.phase = phase;
    document.body.dataset.phase = phase;
    for (const b of this.toolButtons.values()) b.disabled = phase !== 'building';
    this.resetBtn.disabled = phase !== 'building';
    this.rotateBtn.disabled = phase !== 'building';
    if (phase !== 'building') this.setFloatingTurn(null);
    this.hint.hidden = phase !== 'building';
    this.refreshText();
  }

  /**
   * Put the floating turn button at a client-pixel point (centre of the button),
   * clamped inside the viewport; null hides it. Cheap enough to call every frame.
   */
  setFloatingTurn(pos: { x: number; y: number } | null): void {
    const show = pos !== null && this.phase === 'building';
    if (this.floatShown !== show) {
      this.floatShown = show;
      this.floatBtn.hidden = !show;
    }
    if (!show || !pos) return;
    const half = 30;
    const m = 8;
    const ins = this.insets();
    const x = Math.min(Math.max(pos.x, half + m), window.innerWidth - half - m);
    const y = Math.min(Math.max(pos.y - 62, ins.top + half + m), window.innerHeight - ins.bottom - half - m);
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

  /** `icon` is a picture for kids who can't read the text (a splash, a bonk...). */
  showMessage(kind: MessageKind, key: StringKey, icon?: string): void {
    this.message = { kind, key, icon };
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

  private refreshText(): void {
    for (const { node, key, attr } of this.labelled) {
      if (attr) node.setAttribute(attr, t(key));
      else node.textContent = t(key);
    }
    this.langBtn.textContent = getLang() === 'en' ? 'EN · sl' : 'SL · en';
    const icon = this.phase === 'building' ? 'play' : this.phase === 'running' ? 'stop' : 'reset';
    const label: StringKey = this.phase === 'building' ? 'play' : this.phase === 'running' ? 'stop' : 'reset';
    this.playIcon.innerHTML = ICONS[icon];
    this.playLabel.textContent = t(label);
    this.playBtn.classList.toggle('running', this.phase === 'running');
    // A picture sequence (piece, tap, tile) for kids who can't read, then the words.
    this.hint.innerHTML = `<span class="ui-hint-icons" aria-hidden="true"><span class="ui-hint-ic piece">${ICONS.straight}</span><i>›</i><span class="ui-hint-ic">${ICONS.tap}</span><i>›</i><span class="ui-hint-ic tile">${ICONS.hexes}</span></span><span class="ui-hint-text"></span>`;
    this.hint.querySelector('.ui-hint-text')!.textContent = t('hintStart');
    const info = this.levelInfo;
    this.levelLabel.hidden = !info;
    if (info) this.levelLabel.textContent = `${t('levelWord')} ${info.order} · ${info.name[getLang()]}`;
    if (this.winInfo && this.winLang !== getLang()) this.renderWin();
    if (this.message) {
      const emoji = this.message.icon ?? (this.message.kind === 'win' ? '🎉' : '🌈');
      this.toast.innerHTML = `<div class="ui-toast-emoji" aria-hidden="true">${emoji}</div><div class="ui-toast-text"></div>`;
      this.toast.querySelector('.ui-toast-text')!.textContent = t(this.message.key);
    }
  }
}
