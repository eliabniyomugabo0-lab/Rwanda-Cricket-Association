'use server';

/**
 * Announcement server actions (FR-07).
 *
 * The contract mirrors the other mutation modules: authenticate → authorise
 * → validate with the shared Zod schema → write through the RLS-protected
 * client → revalidate.
 *
 * IMPORTANT: inserting an announcement does NOT create notifications here.
 * The `announcements_notify` trigger (supabase/migrations/00001) fans the new
 * row out to its audience — every active member for `audience = 'all'`, or the
 * department's members for `audience = 'department'`. Writing notifications in
 * application code as well would deliver every message twice.
 */

import { revalidatePath } from 'next/cache';
import type { ZodType } from 'zod';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createAnnouncementSchema, uuidSchema, zodErrorDetails } from '@rca/validation';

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

function toFailure(error: unknown, fallback: string): ActionResult {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = String((error as { message: unknown }).message);
    if (message) return fail(message);
  }
  return fail(fallback);
}

/** Publish an announcement. The database trigger handles the fan-out. */
export async function createAnnouncementAction(input: unknown): Promise<ActionResult> {
  try {
    const user = await requirePermission('announcement.create');

    const parsed = validate(createAnnouncementSchema, input);
    if (!parsed.ok) return parsed.result;
    const values = parsed.value;

    // A department announcement always carries its department; the schema's
    // refinement guarantees it, and the DB has a matching CHECK constraint.
    const departmentId = values.audience === 'department' ? values.departmentId || null : null;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('announcements')
      .insert({
        title: values.title,
        body: values.body,
        audience: values.audience,
        department_id: departmentId,
        published_by: user.id,
      })
      .select('id')
      .single();

    if (error) return fail(error.message);

    revalidatePath('/announcements');
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not publish the announcement. Please try again.');
  }
}

/**
 * Delete an announcement.
 *
 * The RLS policy only lets the publisher delete their own announcements, so
 * the row is read first to return a precise message instead of a silent
 * no-op (a delete that matches zero rows still reports success).
 */
export async function deleteAnnouncementAction(announcementId: string): Promise<ActionResult> {
  try {
    const user = await requirePermission('announcement.create');

    const parsed = validate(uuidSchema, announcementId);
    if (!parsed.ok) return parsed.result;

    const supabase = await createClient();
    const { data: existing, error: readError } = await supabase
      .from('announcements')
      .select('id, published_by')
      .eq('id', announcementId)
      .maybeSingle();

    if (readError) return fail(readError.message);
    if (!existing) return fail('That announcement no longer exists.');
    if (existing.published_by !== user.id) {
      return fail('Only the publisher can delete this announcement.');
    }

    const { error } = await supabase.from('announcements').delete().eq('id', announcementId);
    if (error) return fail(error.message);

    revalidatePath('/announcements');
    return succeed(announcementId);
  } catch (error) {
    return toFailure(error, 'Could not delete the announcement.');
  }
}
