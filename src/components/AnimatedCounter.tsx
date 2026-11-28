import React from 'react';
import { cn } from '@/lib/utils';

interface AnimatedCounterProps {
  value: number;
  label: string;
  description?: string;
  suffix?: string;
  className?: string;
}

const formatter = new Intl.NumberFormat('en-IN');

/**
 * Counts up from zero each time the component mounts. The accessible text is
 * the final value, so screen readers never hear every animation frame.
 */
export const AnimatedCounter: React.FC<AnimatedCounterProps> = ({
  value,
  label,
  description,
  suffix,
  className,
}) => {
  const target = Math.max(0, Math.floor(value));
  const [display, setDisplay] = React.useState(0);

  React.useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || target === 0) {
      setDisplay(target);
      return undefined;
    }

    let frame = 0;
    const startedAt = performance.now();
    const duration = 1200;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - (1 - progress) ** 3;
      setDisplay(Math.round(target * eased));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);

  return (
    <div className={cn('rounded-xl border bg-card p-4 text-center shadow-sm sm:p-5', className)}>
      <div className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl" data-counter-value={target}>
        <span aria-hidden="true">
          {formatter.format(display)}
          {suffix ? <span className="ml-0.5 text-lg align-top text-muted-foreground">{suffix}</span> : null}
        </span>
        <span className="sr-only">{formatter.format(target)} {label}</span>
      </div>
      <div className="mt-1 text-sm font-medium text-foreground">{label}</div>
      {description ? <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</p> : null}
    </div>
  );
};
