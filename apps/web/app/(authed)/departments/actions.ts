'use server';

/**
 * Department management server actions (FR-03).
 *
 * Same contract as the staff actions:
 *   1. authenticate (`requirePermission`);
 *   2. validate with the shared Zod schema — client validation is never trusted;
 *   3. write through the RLS-protected client;
 *   4. revalidate the affected routes.
 *
 * Profile-pointer updates (profiles.department_id) are best effort: RLS
 * grants them to `staff.update` holders only, and the staff module remains
 * the authority for profile edits.
 */

import { revalidatePath } from 'next/cache';
import type { ZodType } from 'zod';
import {
  addDepartmentMemberSchema,
  createDepartmentSchema,
  removeDepartmentMemberSchema,
  updateDepartmentSchema,
  zodErrorDetails,
} from '@rca/validation';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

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

/** Postgres unique_violation — surfaced as a friendly field error. */
function isUniqueViolation(error: { code?: string } | null | undefined): boolean {
  return error?.code === '23505';
}

/** Create a department (requires `department.manage`). */
export async function createDepartmentAction(input: unknown): Promise<ActionResult> {
  try {
    await requirePermission('department.manage');

    const parsed = validate(createDepartmentSchema, input);
    if (!parsed.ok) return parsed.result;
    const values = parsed.value;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('departments')
      .insert({
        name: values.name,
        code: values.code,
        description: values.description || null,
        head_id: values.headId || null,
      })
      .select('id')
      .single();

    if (error) {
      if (isUniqueViolation(error)) {
        return fail('That department code is already in use.', {
          code: ['Choose a different code.'],
        });
      }
      return fail(error.message || 'Could not create the department.');
    }

    revalidatePath('/departments');
    revalidatePath(`/departments/${data.id}`);
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not create the department. Please try again.');
  }
}

/** Update a department's details, head or active flag. */
export async function updateDepartmentAction(
  departmentId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    await requirePermission('department.manage');

    const parsed = validate(updateDepartmentSchema, input);
    if (!parsed.ok) return parsed.result;
    const values = parsed.value;

    const payload: Record<string, unknown> = {};
    if (values.name !== undefined) payload.name = values.name;
    if (values.code !== undefined) payload.code = values.code;
    if (values.description !== undefined) payload.description = values.description || null;
    if (values.headId !== undefined) payload.head_id = values.headId || null;
    if (values.isActive !== undefined) payload.is_active = values.isActive;

    if (Object.keys(payload).length === 0) return succeed(departmentId);

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('departments')
      .update(payload)
      .eq('id', departmentId)
      .select('id')
      .single();

    if (error) {
      if (error.code === 'PGRST116') return fail('That department no longer exists.');
      if (isUniqueViolation(error)) {
        return fail('That department code is already in use.', {
          code: ['Choose a different code.'],
        });
      }
      return fail(error.message);
    }

    revalidatePath('/departments');
    revalidatePath(`/departments/${departmentId}`);
    revalidatePath('/staff');
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not update the department.');
  }
}

/** Add (or re-activate) a member of a department. */
export async function addMemberAction(
  departmentId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    await requirePermission('department.manage');

    const parsed = validate(addDepartmentMemberSchema, input);
    if (!parsed.ok) return parsed.result;
    const values = parsed.value;

    const supabase = await createClient();

    // `left_at: null` re-activates a membership that was ended previously.
    const { error } = await supabase.from('department_members').upsert(
      {
        department_id: departmentId,
        profile_id: values.profileId,
        title: values.title || null,
        is_primary: values.isPrimary,
        left_at: null,
      },
      { onConflict: 'department_id,profile_id' },
    );
    if (error) return fail(error.message);

    if (values.isPrimary) {
      // Best effort — denied by RLS for managers without staff.update.
      await supabase
        .from('profiles')
        .update({ department_id: departmentId })
        .eq('id', values.profileId);
    }

    revalidatePath('/departments');
    revalidatePath(`/departments/${departmentId}`);
    revalidatePath('/staff');
    return succeed(values.profileId);
  } catch (error) {
    return toFailure(error, 'Could not add the member.');
  }
}

/** Remove a member from a department (membership history is preserved elsewhere). */
export async function removeMemberAction(
  departmentId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    await requirePermission('department.manage');

    const parsed = validate(removeDepartmentMemberSchema, input);
    if (!parsed.ok) return parsed.result;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('department_members')
      .delete()
      .eq('id', parsed.value.memberId)
      .eq('department_id', departmentId)
      .select('profile_id');

    if (error) return fail(error.message);
    const removed = data?.[0];
    if (!removed) return fail('That member is no longer part of this department.');

    // Clear the profile pointer only when it still points at this department.
    await supabase
      .from('profiles')
      .update({ department_id: null })
      .eq('id', removed.profile_id)
      .eq('department_id', departmentId);

    revalidatePath('/departments');
    revalidatePath(`/departments/${departmentId}`);
    revalidatePath('/staff');
    return succeed(parsed.value.memberId);
  } catch (error) {
    return toFailure(error, 'Could not remove the member.');
  }
}

/** Set (or clear with an empty id) the head of a department. */
export async function setDepartmentHeadAction(
  departmentId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    await requirePermission('department.manage');

    const parsed = validate(updateDepartmentSchema, input);
    if (!parsed.ok) return parsed.result;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('departments')
      .update({ head_id: parsed.value.headId || null })
      .eq('id', departmentId)
      .select('id')
      .single();

    if (error) {
      if (error.code === 'PGRST116') return fail('That department no longer exists.');
      return fail(error.message);
    }

    revalidatePath('/departments');
    revalidatePath(`/departments/${departmentId}`);
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not update the department head.');
  }
}
