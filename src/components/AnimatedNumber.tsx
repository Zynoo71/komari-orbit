import { useEffect, useLayoutEffect, useRef } from "react";
import { easeOutCubic, prefersReducedMotion, scheduleTween } from "@/lib/tween";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function isFiniteNum(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

export interface AnimatedNumberProps {
  value: number | null | undefined;
  format: (value: number) => string;
  fallback?: string;
  /** Tween duration in milliseconds (default 540ms — settles well within 2s WS cadence) */
  duration?: number;
  className?: string;
  title?: string;
}

/**
 * Smoothly interpolates numeric telemetry updates directly on the DOM text node
 * via a single shared requestAnimationFrame loop:
 * - Zero React re-renders during animation
 * - Zero idle CPU once values settle
 * - Instant first paint (never counts up from 0 on initial load)
 * - Seamlessly retargets mid-flight when new WebSocket ticks arrive
 */
export function AnimatedNumber({
  value,
  format,
  fallback = "-",
  duration = 540,
  className,
  title,
}: AnimatedNumberProps) {
  const spanRef = useRef<HTMLSpanElement>(null);
  const formatRef = useRef(format);
  formatRef.current = format;

  const initialValue = isFiniteNum(value) ? value : null;
  const initialTextRef = useRef<string>(
    initialValue !== null ? format(initialValue) : fallback
  );

  const currentValRef = useRef<number | null>(initialValue);
  const lastTextRef = useRef<string>(initialTextRef.current);
  const cancelRef = useRef<(() => void) | null>(null);

  useIsomorphicLayoutEffect(() => {
    const el = spanRef.current;
    if (!el) return;

    const writeText = (text: string) => {
      if (lastTextRef.current !== text) {
        lastTextRef.current = text;
        el.textContent = text;
      }
    };

    if (cancelRef.current) {
      cancelRef.current();
      cancelRef.current = null;
    }

    if (!isFiniteNum(value)) {
      currentValRef.current = null;
      writeText(fallback);
      return;
    }

    const from = currentValRef.current;
    const to = value;

    // Snap directly on null->number, reduced motion, background tab, or negligible delta
    if (
      from === null ||
      prefersReducedMotion() ||
      (typeof document !== "undefined" && document.hidden) ||
      Math.abs(to - from) < 1e-6
    ) {
      currentValRef.current = to;
      writeText(formatRef.current(to));
      return;
    }

    const startTime = performance.now();
    const safeDuration = Math.max(120, duration);

    cancelRef.current = scheduleTween((now) => {
      if (typeof document !== "undefined" && document.hidden) {
        currentValRef.current = to;
        writeText(formatRef.current(to));
        cancelRef.current = null;
        return false;
      }

      const progress = Math.min(1, (now - startTime) / safeDuration);
      const eased = easeOutCubic(progress);
      const next = progress >= 1 ? to : from + (to - from) * eased;
      currentValRef.current = next;
      writeText(formatRef.current(next));

      if (progress >= 1) {
        cancelRef.current = null;
        return false;
      }
      return true;
    });

    return () => {
      if (cancelRef.current) {
        cancelRef.current();
        cancelRef.current = null;
      }
    };
  }, [value, fallback, duration]);

  return (
    <span ref={spanRef} className={className} title={title}>
      {initialTextRef.current}
    </span>
  );
}
