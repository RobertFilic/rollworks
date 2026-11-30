/** Small on-screen extras: the `#fps` stats panel and the "preview" badge of the new look. */
import type { WebGLRenderer } from 'three';
import type { Look, Quality } from '../render/settings';

const N = 60;
const BASE =
  'position:fixed;z-index:50;pointer-events:none;font:11px/1.35 ui-monospace,Menlo,Consolas,monospace;';

/** Rolling fps / frame ms / draw calls / triangles. Text updates twice a second; no per-frame allocation. */
export class FpsOverlay {
  readonly el = document.createElement('div');
  private readonly buf = new Float32Array(N);
  private n = 0;
  private i = 0;
  private sum = 0;
  private sinceText = 0;
  private lastMs = 0;
  private look: Look = 'classic';
  private quality: Quality | 'auto' = 'auto';
  private drops = 0;

  constructor(parent: HTMLElement) {
    this.el.style.cssText =
      BASE + 'left:6px;bottom:6px;padding:4px 6px;border-radius:6px;background:rgba(0,0,0,0.65);color:#9f9;white-space:pre;';
    this.el.hidden = true;
    parent.append(this.el);
  }

  setEnabled(on: boolean): void {
    this.el.hidden = !on;
  }

  setInfo(look: Look, quality: Quality | 'auto', drops = 0): void {
    this.look = look;
    this.quality = quality;
    this.drops = drops;
  }

  /** Call once per frame after rendering. */
  frame(dtMs: number, renderer: WebGLRenderer): void {
    if (this.el.hidden) return;
    this.lastMs = dtMs;
    this.sum += dtMs - this.buf[this.i]!;
    this.buf[this.i] = dtMs;
    this.i = (this.i + 1) % N;
    if (this.n < N) this.n++;
    this.sinceText += dtMs;
    if (this.sinceText < 500) return;
    this.sinceText = 0;
    const avg = this.sum / this.n;
    const info = renderer.info.render;
    this.el.textContent =
      `${(1000 / avg).toFixed(0)} fps  ${this.lastMs.toFixed(1)} ms\n` +
      `calls ${info.calls}  tris ${info.triangles}\n` +
      `look ${this.look}  quality ${this.quality}${this.drops > 0 ? `  auto↓${this.drops}` : ''}`;
  }
}

/** Tiny corner badge shown while the "next" look is on. */
export class PreviewBadge {
  readonly el = document.createElement('div');

  constructor(parent: HTMLElement) {
    this.el.style.cssText =
      BASE + 'right:6px;top:6px;padding:2px 8px;border-radius:10px;background:rgba(255,255,255,0.8);color:#6a4bd8;font-weight:700;font-family:inherit;font-size:11px;';
    this.el.textContent = 'preview';
    this.el.hidden = true;
    parent.append(this.el);
  }

  set(look: Look): void {
    this.el.hidden = look !== 'next';
  }
}
