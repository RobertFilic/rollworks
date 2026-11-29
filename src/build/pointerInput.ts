/**
 * Pointer input for the canvas: hover/drag-over (mouse or finger) and taps.
 * Distinguishes a tap from a drag by distance, works with mouse, touch and pen.
 */
export interface PointerCallbacks {
  /** Pointer over the canvas at client coords, or null when it left / lifted. */
  onHover(x: number, y: number): void;
  onHoverEnd(): void;
  onTap(x: number, y: number): void;
}

/** Max movement (px) for a press to still count as a tap. */
export const TAP_SLOP = 12;

export function bindPointer(el: HTMLElement, cb: PointerCallbacks): () => void {
  let downId: number | null = null;
  let sx = 0;
  let sy = 0;
  let moved = false;

  const down = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    downId = e.pointerId;
    sx = e.clientX;
    sy = e.clientY;
    moved = false;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* capture is optional */
    }
    cb.onHover(e.clientX, e.clientY);
  };
  const move = (e: PointerEvent): void => {
    if (downId === e.pointerId && Math.hypot(e.clientX - sx, e.clientY - sy) > TAP_SLOP) moved = true;
    // Touch only hovers while a finger is down.
    if (e.pointerType !== 'touch' || downId === e.pointerId) cb.onHover(e.clientX, e.clientY);
  };
  const up = (e: PointerEvent): void => {
    if (downId !== e.pointerId) return;
    downId = null;
    if (!moved) cb.onTap(e.clientX, e.clientY);
    if (e.pointerType === 'touch') cb.onHoverEnd();
  };
  const cancel = (e: PointerEvent): void => {
    if (downId === e.pointerId) downId = null;
    cb.onHoverEnd();
  };
  const leave = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch' && downId === null) cb.onHoverEnd();
  };

  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('pointerleave', leave);
  return () => {
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', cancel);
    el.removeEventListener('pointerleave', leave);
  };
}
