/** DOM overlay: piece tray, camera/rotate buttons, play/stop, messages, language toggle. */
import type { TrayPieceType } from '../core/types';
import { TRAY_PIECES } from '../track/pieces';
import type { Tool } from '../build/buildState';
import { PIECE_COLORS, cssColor } from '../render/palette';
import { ICONS } from './icons';
import { getLang, onLangChange, setLang, t, type StringKey } from './i18n';
import './ui.css';

/**
 * Per-icon correction so a tray icon matches the piece as it appears on screen.
 * A ground direction at world angle θ shows on screen (clockwise from right) at
 * θ + azimuth, and the camera starts at azimuth 120°. At rot 0 the pieces show:
 * straight 90°/270°, curve 90°/210°, drop running toward 270°. The SVGs are drawn
 * as straight 0°/180°, curve 180°/60°, drop arrow → 0°, hence these offsets.
 */
const ICON_OFFSET_DEG: Record<'straight' | 'curve' | 'drop', number> = {
  straight: 90,
  curve: 30,
  drop: 270,
};

export interface UiHandlers {
  onTool(tool: Tool): void;
  onRotatePiece(): void;
  onRotateCamera(dir: 1 | -1): void;
  onPlay(): void;
  onStop(): void;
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
  private message: { kind: MessageKind; key: StringKey } | null = null;

  constructor(
    root: HTMLElement,
    private readonly handlers: UiHandlers,
  ) {
    // Top bar: language left, camera turn right.
    this.langBtn = this.button('ui-btn ui-lang', '', () => setLang(getLang() === 'en' ? 'sl' : 'en'));
    this.langBtn.setAttribute('aria-label', 'Language / Jezik');
    const camL = this.iconButton('camLeft', 'camLeft', () => handlers.onRotateCamera(-1));
    const camR = this.iconButton('camRight', 'camRight', () => handlers.onRotateCamera(1));
    this.top.append(this.langBtn, el('div', 'ui-spacer'), camL, camR);

    // Dock: tool row + play.
    const tools = el('div', 'ui-tools');
    for (const type of TRAY_PIECES) tools.append(this.toolButton(type));
    tools.append(this.toolButton('erase'));
    this.rotateBtn = this.iconButton('turnPiece', 'turnPiece', () => handlers.onRotatePiece(), true);
    this.rotateBtn.classList.add('ui-rotate');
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
    // Never let a press here reach anything underneath.
    for (const ev of ['pointerdown', 'pointerup', 'touchstart']) this.floatBtn.addEventListener(ev, (e) => e.stopPropagation());

    this.dock.append(tools, this.playBtn);
    this.hint.setAttribute('aria-live', 'polite');
    this.toast.setAttribute('role', 'status');
    root.append(this.top, this.dock, this.toast, this.hint, this.floatBtn);

    onLangChange(() => this.refreshText());
    this.refreshText();
    this.setPhase('building');
    this.setTool('straight');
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
    const b = this.iconButton(tool, tool, () => this.handlers.onTool(tool), true);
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

  setPhase(phase: UiPhase): void {
    this.phase = phase;
    document.body.dataset.phase = phase;
    for (const b of this.toolButtons.values()) b.disabled = phase !== 'building';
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

  showMessage(kind: MessageKind, key: StringKey): void {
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
    this.hint.textContent = t('hintStart');
    if (this.message) {
      const emoji = this.message.kind === 'win' ? '🎉' : '🌈';
      const head = this.message.kind === 'win' ? `<div class="ui-toast-emoji">${emoji}</div>` : `<div class="ui-toast-emoji">${emoji}</div>`;
      this.toast.innerHTML = `${head}<div class="ui-toast-text"></div>`;
      this.toast.querySelector('.ui-toast-text')!.textContent = t(this.message.key);
    }
  }
}
