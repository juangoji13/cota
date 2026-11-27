import confetti from 'canvas-confetti';

/**
 * Editorial 3-color confetti explosion (#111111, #D4D4D4, #10B981)
 * triggered on Parlay Won, respecting prefers-reduced-motion.
 */
export function triggerEditorialConfetti() {
  if (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return;
  }

  confetti({
    particleCount: 56,
    spread: 68,
    origin: { y: 0.62 },
    colors: ['#111111', '#D4D4D4', '#10B981'],
    ticks: 180,
    gravity: 1.15,
    scalar: 0.9,
  });
}
