import { motion, useReducedMotion } from 'motion/react';

interface CotaLogoProps {
  className?: string;
  compact?: boolean;
}

/**
 * Minimalist vector logo in code (no PNG/JPG).
 * 3 horizontal bars animated with spring physics, #10B981 dot on the first fulfilled line,
 * and uppercase COTA wordmark with tracking-[0.18em] using currentColor.
 */
export function CotaLogo({ className = '', compact = false }: CotaLogoProps) {
  const prefersReduced = useReducedMotion();

  const barTransition = (delay: number) =>
    prefersReduced
      ? { duration: 0 }
      : { type: 'spring' as const, stiffness: 380, damping: 28, delay };

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width="26"
        height="20"
        viewBox="0 0 26 20"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <motion.rect
          x="0"
          y="2"
          width="17"
          height="3"
          rx="1.5"
          fill="currentColor"
          initial={prefersReduced ? false : { scaleX: 0.4, originX: 0 }}
          animate={{ scaleX: 1 }}
          transition={barTransition(0.02)}
        />
        <motion.circle
          cx="22.5"
          cy="3.5"
          r="2.5"
          fill="#10B981"
          initial={prefersReduced ? false : { scale: 0 }}
          animate={{ scale: 1 }}
          transition={barTransition(0.14)}
        />
        <motion.rect
          x="0"
          y="8.5"
          width="24"
          height="3"
          rx="1.5"
          fill="currentColor"
          initial={prefersReduced ? false : { scaleX: 0.35, originX: 0 }}
          animate={{ scaleX: 1 }}
          transition={barTransition(0.08)}
        />
        <motion.rect
          x="0"
          y="15"
          width="14"
          height="3"
          rx="1.5"
          fill="currentColor"
          fillOpacity="0.42"
          initial={prefersReduced ? false : { scaleX: 0.3, originX: 0 }}
          animate={{ scaleX: 1 }}
          transition={barTransition(0.14)}
        />
      </svg>
      {!compact && (
        <span className="text-[15px] font-semibold tracking-[0.18em] uppercase text-current">
          COTA
        </span>
      )}
    </div>
  );
}
