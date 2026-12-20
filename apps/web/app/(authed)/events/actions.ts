'use server';

/**
 * Event management server actions (FR-06).
 *
 * Same contract as the staff actions:
 *   1. authenticate (`requirePermission`);
 *   2. authorise against the caller's role;
 *   3. validate input with the shared Zod schema — client-side validation is
 *      a convenience only and is never trusted;
 *   4. write through the RLS-protected client;
 *   5. revalidate the affected routes.
 *
 * The result is a discriminated `ActionResult` so the form can render an
 * alert banner plus field-level errors without parsing exceptions.
 */

import { revalidatePath } from 'next/cache';
import type { ZodType } from 'zod';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createEventSchema, updateEventSchema, zodErrorDetails } from '@rca/validation';

export interface ActionResult {
  ok: boolean;
  error?: { message: string; details?: Record<string, string[]> };
  data?: { id?: string };
}

const fail = (message: string, details?: Record<string, string[]>): ActionResult => ({
  ok: false,
  error: { message, ...(details ? { details } : {}) },
});

const succeed = (id?: string): ActionResult => ({ ok: true, data: id ? { id } : {} });

/** Validate untrusted input; returns field-level details on failure. */
function validate<T>(
  schema: ZodType<T>,
  input: unknown,
): { ok: true; value: T } | { ok: false; result: ActionResult } {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      result: fail('Please correct the highlighted fields.', zodErrorDetails(parsed.error)),
    };
  }
  return { ok: true, value: parsed.data };
}

/** Convert a thrown AppError into a failed result without leaking internals. */
function toFailure(error: unknown, fallback: string): ActionResult {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = String((error as { message: unknown }).message);
    if (message) return fail(message);
  }
  return fail(fallback);
}

/** Create an event. `created_by` is forced to the caller — RLS requires it. */
export async function createEventAction(input: unknown): Promise<ActionResult> {
  try {
    const user = await requirePermission('event.manage');

    const parsed = validate(createEventSchema, input);
    if (!parsed.ok) return parsed.result;
    const values = parsed.value;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('events')
      .insert({
        title: values.title,
        description: values.description || null,
        start_date: values.startDate,
        end_date: values.endDate || null,
        location: values.location || null,
        status: values.status,
        created_by: user.id,
      })
      .select('id')
      .single();

    if (error) return fail(error.message);

    revalidatePath('/events');
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not create the event. Please try again.');
  }
}

/** Update an existing event. Only fields present in the payload are touched. */
export async function updateEventAction(eventId: string, input: unknown): Promise<ActionResult> {
  try {
    await requirePermission('event.manage');

    const parsed = validate(updateEventSchema, input);
    if (!parsed.ok) return parsed.result;
    const values = parsed.value;

    const payload: Record<string, unknown> = {};
    if (values.title !== undefined) payload.title = values.title;
    if (values.description !== undefined) payload.description = values.description || null;
    if (values.startDate !== undefined) payload.start_date = values.startDate;
    if (values.endDate !== undefined) payload.end_date = values.endDate || null;
    if (values.location !== undefined) payload.location = values.location || null;
    if (values.status !== undefined) payload.status = values.status;

    if (Object.keys(payload).length === 0) return succeed(eventId);

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('events')
      .update(payload)
      .eq('id', eventId)
      .select('id')
      .single();

    if (error) {
      if (error.code === 'PGRST116') return fail('That event no longer exists.');
      return fail(error.message);
    }

    revalidatePath('/events');
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not update the event.');
  }
}
