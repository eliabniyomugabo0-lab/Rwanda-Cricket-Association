'use server';

/**
 * Maintenance management server actions (FR-06).
 *
 * Reporting (`maintenance.report`) creates a request attributed to the caller;
 * every follow-up change (`maintenance.manage`) is validated again by the
 * shared Zod schema and re-checked by RLS. Completion timestamps are derived
 * here because the schema keeps them as plain columns, not a trigger.
 */

import { revalidatePath } from 'next/cache';
import type { ZodType } from 'zod';
import { zodErrorDetails } from '@rca/validation';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createMaintenanceSchema, updateMaintenanceSchema } from '@rca/validation';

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

/**
 * Report a facility issue. The `reference` (RCA-M-0001) is assigned by a
 * database trigger, so the client never invents one.
 */
export async function createMaintenanceAction(input: unknown): Promise<ActionResult> {
  try {
    const session = await requirePermission('maintenance.report');

    const parsed = validate(createMaintenanceSchema, input);
    if (!parsed.ok) return parsed.result;
    const values = parsed.value;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('maintenance_requests')
      .insert({
        facility_id: values.facilityId || null,
        title: values.title,
        description: values.description || null,
        priority: values.priority,
        assigned_to: values.assignedTo || null,
        scheduled_date: values.scheduledDate || null,
        reported_by: session.id,
      })
      .select('id')
      .single();

    if (error) return fail(error.message || 'Could not report the issue.');

    revalidatePath('/maintenance');
    return succeed(data?.id);
  } catch (error) {
    return toFailure(error, 'Could not report the issue. Please try again.');
  }
}

/** Update a maintenance request: status, priority, assignee, schedule, notes. */
export async function updateMaintenanceAction(
  requestId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    await requirePermission('maintenance.manage');

    const parsed = validate(updateMaintenanceSchema, input);
    if (!parsed.ok) return parsed.result;
    const values = parsed.value;

    const supabase = await createClient();

    const { data: current, error: readError } = await supabase
      .from('maintenance_requests')
      .select('id, status')
      .eq('id', requestId)
      .maybeSingle();

    if (readError) return fail(readError.message);
    if (!current) return fail('That maintenance request no longer exists.');

    const payload: Record<string, unknown> = {};
    if (values.title !== undefined) payload.title = values.title;
    if (values.description !== undefined) payload.description = values.description || null;
    if (values.status !== undefined) payload.status = values.status;
    if (values.priority !== undefined) payload.priority = values.priority;
    if (values.assignedTo !== undefined) payload.assigned_to = values.assignedTo || null;
    if (values.scheduledDate !== undefined) payload.scheduled_date = values.scheduledDate || null;
    if (values.resolutionNotes !== undefined) {
      payload.resolution_notes = values.resolutionNotes || null;
    }

    // Stamp completion exactly once; reopening clears the timestamp.
    if (values.status !== undefined) {
      if (values.status === 'completed' && current.status !== 'completed') {
        payload.completed_at = new Date().toISOString();
      } else if (values.status !== 'completed') {
        payload.completed_at = null;
      }
    }

    if (Object.keys(payload).length === 0) return succeed(requestId);

    const { data, error } = await supabase
      .from('maintenance_requests')
      .update(payload)
      .eq('id', requestId)
      .select('id')
      .single();

    if (error) {
      if (error.code === 'PGRST116') return fail('That maintenance request no longer exists.');
      return fail(error.message || 'Could not update the request.');
    }

    revalidatePath('/maintenance');
    revalidatePath(`/maintenance/${requestId}`);
    return succeed(data?.id);
  } catch (error) {
    return toFailure(error, 'Could not update the maintenance request.');
  }
}
