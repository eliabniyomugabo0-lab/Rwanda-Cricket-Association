import { cn } from '@rca/shared';

const TONES = {
  /** White wordmark — for navy/photo surfaces (sidebar, login panel). */
  onDark: 'text-white',
  /** Theme-aware foreground — for light surfaces (landing header). */
  onLight: 'text-foreground',
  /** Fixed dark navy — for always-white surfaces (landing CTA card). */
  fixedDark: 'text-primary-950',
} as const;

/**
 * RCA lockup: blue/yellow/green swoosh (echoing the Rwanda flag ribbon in
 * the design templates) beside the RCA wordmark. No figurative mark is
 * drawn — there is no approved logo asset in the repo.
 */
export function RcaLogo({
  tone = 'onLight',
  stacked = false,
  className,
  markClassName,
}: {
  tone?: keyof typeof TONES;
  /** Stacked lockup (mark above wordmark) — sidebar template style. */
  stacked?: boolean;
  className?: string;
  markClassName?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex',
        stacked ? 'flex-col items-center gap-1' : 'items-center gap-2.5',
        className,
      )}
    >
      <svg
        viewBox="0 0 48 36"
        className={cn(stacked ? 'h-10 w-auto shrink-0' : 'h-8 w-auto shrink-0', markClassName)}
        aria-hidden="true"
        focusable="false"
      >
        <path d="M5 27C13 10 28 4 43 6" fill="none" stroke="#0EA5E9" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M3 31C12 17 28 11 45 14" fill="none" stroke="#FAD165" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M8 34C17 24 31 20 42 23" fill="none" stroke="#22C55E" strokeWidth="3.5" strokeLinecap="round" />
      </svg>
      <span className={cn('font-extrabold tracking-wide', stacked ? 'text-2xl' : 'text-2xl', TONES[tone])}>RCA</span>
    </span>
  );
}
