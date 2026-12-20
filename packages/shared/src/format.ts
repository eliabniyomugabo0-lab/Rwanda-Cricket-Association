/**
 * Formatting helpers. Platform-agnostic (no DOM / React Native imports) so
 * both applications can import them safely.
 */

/** `Jean Claude` + `Mugisha` → `Jean Claude Mugisha` */
export function formatFullName(first: string, last: string): string {
  return `${first.trim()} ${last.trim()}`.replace(/\s+/g, ' ').trim();
}

/** Inverse: full name → { firstName, lastName } (last word is the surname). */
export function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0]!, lastName: '' };
  return { firstName: parts.slice(0, -1).join(' '), lastName: parts[parts.length - 1]! };
}

/** `JM` — initials for avatar placeholders (max two letters). */
export function getInitials(first: string, last: string): string {
  const a = first.trim().charAt(0).toUpperCase();
  const b = last.trim().charAt(0).toUpperCase();
  return (a + b) || '?';
}

/** 1500 → `1,500` (locale-aware when a locale is supplied). */
export function formatNumber(value: number, locale?: string): string {
  return new Intl.NumberFormat(locale ?? 'en-GB').format(value);
}

/** 1250.5 → `RWF 1,251` — used for informational values only (no financial module). */
export function formatRwf(value: number, locale?: string): string {
  return `RWF ${new Intl.NumberFormat(locale ?? 'en-GB', {
    maximumFractionDigits: 0,
  }).format(value)}`;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Days between two ISO dates (positive when `date` is after `from`). */
export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${to.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / MS_PER_DAY);
}

/** `2026-12-11` → `11 Dec 2026` */
export function formatDate(iso: string | null | undefined, locale = 'en-GB'): string {
  if (!iso) return '—';
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/** `2026-12-11T09:30:00Z` → `11 Dec 2026, 09:30` */
export function formatDateTime(iso: string | null | undefined, locale = 'en-GB'): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** Relative label: `just now`, `3 hours ago`, `in 2 days`. */
export function formatRelativeTime(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const diffMs = date.getTime() - now.getTime();
  const abs = Math.abs(diffMs);
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 365 * MS_PER_DAY],
    ['month', 30 * MS_PER_DAY],
    ['day', MS_PER_DAY],
    ['hour', 60 * 60 * 1000],
    ['minute', 60 * 1000],
  ];

  for (const [unit, ms] of units) {
    if (abs >= ms) return rtf.format(Math.round(diffMs / ms), unit);
  }
  return 'just now';
}

/** `1536000` → `1.5 MB` */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${value >= 10 || i === 0 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}

/** `RCA-T-0042` reference formatter. */
export function formatTaskReference(sequence: number): string {
  return `RCA-T-${String(sequence).padStart(4, '0')}`;
}

/** `RCA-M-0007` maintenance reference formatter. */
export function formatMaintenanceReference(sequence: number): string {
  return `RCA-M-${String(sequence).padStart(4, '0')}`;
}

/** Truncate for card previews while keeping whole words. */
export function truncate(text: string, max = 120): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
