import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";

const DIGIT_REEL = "0\n1\n2\n3\n4\n5\n6\n7\n8\n9";

function isFiniteNum(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

interface DigitToken {
  key: string;
  char: string;
  digit: number | null;
}

function tokenizeNumberText(text: string): {
  prefix: string;
  tokens: DigitToken[];
  suffix: string;
} | null {
  const match = text.match(/^([^0-9-]*)(-?[\d,]+(?:\.\d+)?)(.*)$/);
  if (!match) return null;

  const [, prefix, numericCore, suffix] = match;
  const negative = numericCore.startsWith("-");
  const unsigned = negative ? numericCore.slice(1) : numericCore;
  const [intPart, fracPart] = unsigned.split(".");

  const tokens: DigitToken[] = [];
  if (negative) {
    tokens.push({ key: "sign", char: "-", digit: null });
  }

  // Right-anchored keys for integer digits so 9 -> 10 rolls the ones digit instead of remounting
  const intChars = [...intPart];
  let digitIdxFromRight = 0;
  let sepIdxFromRight = 0;
  const intTokens: DigitToken[] = new Array(intChars.length);
  for (let i = intChars.length - 1; i >= 0; i--) {
    const ch = intChars[i];
    if (ch >= "0" && ch <= "9") {
      intTokens[i] = {
        key: `i-${digitIdxFromRight++}`,
        char: ch,
        digit: Number(ch),
      };
    } else {
      intTokens[i] = {
        key: `s-${sepIdxFromRight++}`,
        char: ch,
        digit: null,
      };
    }
  }
  tokens.push(...intTokens);

  if (fracPart !== undefined) {
    tokens.push({ key: "dot", char: ".", digit: null });
    for (let i = 0; i < fracPart.length; i++) {
      const ch = fracPart[i];
      tokens.push({
        key: `f-${i}`,
        char: ch,
        digit: ch >= "0" && ch <= "9" ? Number(ch) : null,
      });
    }
  }

  return { prefix, tokens, suffix };
}

function DigitSlot({
  char,
  digit,
  enterOnMount,
  duration,
}: {
  char: string;
  digit: number;
  enterOnMount: boolean;
  duration?: number;
}) {
  const shouldEnterRef = useRef(enterOnMount);
  return (
    <span
      aria-hidden="true"
      className={cn("orbit-digit", shouldEnterRef.current && "orbit-digit-in")}
    >
      <span className="invisible">{char}</span>
      <span
        className="orbit-digit-reel"
        style={{
          transform: `translate3d(0, ${-digit * 10}%, 0)`,
          ...(duration ? { transitionDuration: `${duration}ms` } : undefined),
        }}
      >
        {DIGIT_REEL}
      </span>
    </span>
  );
}

export interface AnimatedNumberProps {
  value: number | null | undefined;
  format: (value: number) => string;
  fallback?: string;
  /** Transition duration in milliseconds (default 680ms smooth mechanical glide) */
  duration?: number;
  className?: string;
  title?: string;
}

/**
 * Pure-CSS rolling-digit odometer ticker (NumberFlow / Apple Stocks style):
 * - Every digit rolls on the compositor thread; zero requestAnimationFrame loops, 0% idle CPU
 * - Digits sit in one `.orbit-digits` mask per number; the invisible spacer glyph
 *   provides the baseline, so alignment matches plain text in Blink and WebKit
 */
export function AnimatedNumber({
  value,
  format,
  fallback = "-",
  duration,
  className,
  title,
}: AnimatedNumberProps) {
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
  }, []);

  const text = isFiniteNum(value) ? format(value) : fallback;
  const parsed = tokenizeNumberText(text);

  if (!parsed) {
    return (
      <span className={cn("tabular-nums", className)} title={title}>
        {text}
      </span>
    );
  }

  const animateEnter = mountedRef.current;

  return (
    <span
      className={cn("whitespace-nowrap tabular-nums", className)}
      title={title}
      aria-label={text}
    >
      {parsed.prefix ? <span aria-hidden="true">{parsed.prefix}</span> : null}
      <span className="orbit-digits" aria-hidden="true">
        {parsed.tokens.map((tok) =>
          tok.digit !== null ? (
            <DigitSlot
              key={tok.key}
              char={tok.char}
              digit={tok.digit}
              enterOnMount={animateEnter}
              duration={duration}
            />
          ) : (
            <span key={tok.key} aria-hidden="true">
              {tok.char}
            </span>
          )
        )}
      </span>
      {parsed.suffix ? <span aria-hidden="true">{parsed.suffix}</span> : null}
    </span>
  );
}
