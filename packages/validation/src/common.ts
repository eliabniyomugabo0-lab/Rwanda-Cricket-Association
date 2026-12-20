/**
 * Shared validation primitives.
 *
 * Used by React Hook Form (via `zodResolver`) on the client AND by Next.js
 * Route Handlers on the server. Client validation is a convenience only —
 * every server handler must re-validate.
 */

import { z } from 'zod';

/* ------------------------------------------------------------------ */
/* Scalars                                                             */
/* ------------------------------------------------------------------ */

export const uuidSchema = z.uuid();

/** ISO calendar date, e.g. `2026-12-11`. */
export const isoDateSchema = z.iso.date();

/** ISO date-time; Supabase timestamps are UTC with offset. */
export const isoDateTimeSchema = z.iso.datetime({ offset: true });

/**
 * Trim + lowercase BEFORE validating: the raw input arrives with stray
 * whitespace and mixed case, which would fail `z.email()` if validated first.
 */
export const emailSchema = z
  .string()
  .trim()
  .max(254, 'Email must be 254 characters or fewer')
  .transform((v) => v.toLowerCase())
  .pipe(z.email('Enter a valid email address'));

/**
 * Password policy: minimum 10 characters, at least one letter and one
 * number. Length-first policy — length is the dominant factor for
 * resistance to offline cracking.
 */
export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password must be 128 characters or fewer')
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/[0-9]/, 'Password must contain a number');

export const phoneSchema = z
  .string()
  .trim()
  .min(7, 'Enter a valid phone number')
  .max(20, 'Phone number is too long')
  .regex(/^[+0-9()\-.\s]+$/, 'Phone number contains invalid characters');

/** Free text with explicit length bounds. */
export const shortTextSchema = z.string().trim().min(1, 'This field is required').max(200);
export const mediumTextSchema = z.string().trim().min(1, 'This field is required').max(2000);
export const optionalTextSchema = z.string().trim().max(5000).optional().or(z.literal(''));

/** Human-facing identifier, e.g. task reference `RCA-T-0001`. */
export const referenceSchema = z.string().trim().min(3).max(40);

/* ------------------------------------------------------------------ */
/* Pagination & list queries                                            */
/* ------------------------------------------------------------------ */

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const sortSchema = z.object({
  sort: z.string().trim().max(60).optional(),
  order: z.enum(['asc', 'desc']).default('desc'),
});

/** Coerces comma-separated query params (`?status=a,b`) into arrays. */
export const csvArraySchema = z
  .string()
  .optional()
  .transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined));

export const dateRangeSchema = z
  .object({
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
  })
  .refine((r) => !r.from || !r.to || r.from <= r.to, {
    message: 'Start date must be on or before end date',
    path: ['to'],
  });

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Convert a ZodError into the `details` map of the API error envelope. */
export function zodErrorDetails(error: z.ZodError): Record<string, string[]> {
  const details: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    (details[key] ??= []).push(issue.message);
  }
  return details;
}
