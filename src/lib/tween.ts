/**
 * Shared single-RAF tween scheduler for zero-re-render, zero-idle-CPU UI animations.
 * All active numeric and sparkline tweens share one requestAnimationFrame loop,
 * which stops immediately once all tweens settle.
 */

type TweenStep = (now: number) => boolean;

const activeJobs = new Set<TweenStep>();
let rafId = 0;

export function easeOutCubic(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function tick(now: number): void {
  rafId = 0;
  if (activeJobs.size === 0) return;

  for (const job of Array.from(activeJobs)) {
    const keepRunning = job(now);
    if (!keepRunning) {
      activeJobs.delete(job);
    }
  }

  if (activeJobs.size > 0) {
    rafId = requestAnimationFrame(tick);
  }
}

export function scheduleTween(step: TweenStep): () => void {
  activeJobs.add(step);
  if (!rafId) {
    rafId = requestAnimationFrame(tick);
  }
  return () => {
    activeJobs.delete(step);
    if (activeJobs.size === 0 && rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };
}
