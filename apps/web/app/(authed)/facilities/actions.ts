'use server';

/**
 * Facility management server actions (FR-06).
 *
 * Every action follows the same contract: authenticate, authorise against
 * `facility.manage`, validate with the shared Zod schema, write through the
 * RLS-protected client, then revalidate the affected routes. The database
 * enforces the same permission again through RLS policies.
 */

import { revalidatePath } from 'next/cache';
import type { ZodType } from 'zod';
import { zodErrorDetails } from '@rca/validation';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createFacilitySchema, updateFacilitySchema } from '@rca/validation';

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

/** Create a facility (ground, pavilion, nets, …). */
export async function createFacilityAction(input: unknown): Promise<ActionResult> {
  try {
    await requirePermission('facility.manage');

    const parsed = validate(createFacilitySchema, input);
    if (!parsed.ok) return parsed.result;
    const values = parsed.value;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('facilities')
      .insert({
        name: values.name,
        type: values.type,
        location: values.location || null,
        condition: values.condition,
        status: values.status,
        // The schema's coercion treats an empty input as 0; only a genuine
        // number is persisted so "no capacity" stays NULL.
        capacity: typeof values.capacity === 'number' ? values.capacity : null,
        description: values.description || null,
      })
      .select('id')
      .single();

    if (error) return fail(error.message || 'Could not create the facility.');

    revalidatePath('/facilities');
    return succeed(data?.id);
  } catch (error) {
    return toFailure(error, 'Could not create the facility. Please try again.');
  }
}

/** Update an existing facility's attributes. */
export async function updateFacilityAction(
  facilityId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    await requirePermission('facility.manage');

    const parsed = validate(updateFacilitySchema, input);
    if (!parsed.ok) return parsed.result;
    const values = parsed.value;

    const payload: Record<string, unknown> = {};
    if (values.name !== undefined) payload.name = values.name;
    if (values.type !== undefined) payload.type = values.type;
    if (values.location !== undefined) payload.location = values.location || null;
    if (values.condition !== undefined) payload.condition = values.condition;
    if (values.status !== undefined) payload.status = values.status;
    if (values.capacity !== undefined) {
      payload.capacity = typeof values.capacity === 'number' ? values.capacity : null;
    }
    if (values.description !== undefined) payload.description = values.description || null;

    if (Object.keys(payload).length === 0) return succeed(facilityId);

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('facilities')
      .update(payload)
      .eq('id', facilityId)
      .select('id')
      .single();

    if (error) {
      if (error.code === 'PGRST116') return fail('That facility no longer exists.');
      return fail(error.message || 'Could not update the facility.');
    }

    revalidatePath('/facilities');
    return succeed(data?.id);
  } catch (error) {
    return toFailure(error, 'Could not update the facility.');
  }
}
