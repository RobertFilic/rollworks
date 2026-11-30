/** The user's `prefers-reduced-motion` setting, tracked live. Safe where matchMedia is missing. */
let reduced = false;
try {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  reduced = mq.matches;
  mq.addEventListener('change', (e) => {
    reduced = e.matches;
  });
} catch {
  /* no matchMedia (tests, old browsers): full motion */
}

export const reducedMotion = (): boolean => reduced;
