'use server';

/**
 * Vacancy management actions. Vacancies are recruitment records linked to
 * departments — never employee profiles (spec §8).
 */

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { vacancySchema, vacancyStatusEnum, zodErrorDetails } from '@rca/validation';
import { createClient } from '@/lib/supabase/server';
import { requirePermission } from '@/lib/auth';
import type { ActionResult } from '../staff/actions';

const fail = (message: string, details?: Record<string, string[]>): ActionResult => ({
  ok: false,
  error: { message, ...(details ? { details } : {}) },
});

const succeed = (id?: string): ActionResult => ({ ok: true, data: id ? { id } : {} });

function toFailure(error: unknown, fallback: string): ActionResult {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = String((error as { message: unknown }).message);
    if (message) return fail(message);
  }
  return fail(fallback);
}

export async function createVacancyAction(input: unknown): Promise<ActionResult> {
  try {
    const caller = await requirePermission('department.manage');

    const parsed = vacancySchema.safeParse(input);
    if (!parsed.success) {
      return fail('Please correct the highlighted fields.', zodErrorDetails(parsed.error));
    }
    const v = parsed.data;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('vacancies')
      .insert({
        title: v.title,
        department_id: v.departmentId || null,
        description: v.description || null,
        qualifications: v.qualifications || null,
        employment_type: v.employmentType || 'full_time',
        positions_count: v.positionsCount,
        status: v.status ?? 'open',
        posted_date: v.postedDate || new Date().toISOString().slice(0, 10),
        closing_date: v.closingDate || null,
        created_by: caller.id,
      })
      .select('id')
      .single();
    if (error) return fail(error.message);

    revalidatePath('/vacancies');
    return succeed(data.id);
  } catch (error) {
    return toFailure(error, 'Could not create the vacancy.');
  }
}

const statusSchema = z.object({ status: vacancyStatusEnum });

export async function setVacancyStatusAction(id: string, input: unknown): Promise<ActionResult> {
  try {
    await requirePermission('department.manage');

    const parsed = statusSchema.safeParse(input);
    if (!parsed.success) {
      return fail('Please correct the highlighted fields.', zodErrorDetails(parsed.error));
    }

    const supabase = await createClient();
    const { error } = await supabase
      .from('vacancies')
      .update({ status: parsed.data.status })
      .eq('id', id);
    if (error) return fail(error.message);

    revalidatePath('/vacancies');
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not update the vacancy.');
  }
}

export async function deleteVacancyAction(id: string): Promise<ActionResult> {
  try {
    await requirePermission('department.manage');

    const supabase = await createClient();
    const { error } = await supabase.from('vacancies').delete().eq('id', id);
    if (error) return fail(error.message);

    revalidatePath('/vacancies');
    return succeed(id);
  } catch (error) {
    return toFailure(error, 'Could not delete the vacancy.');
  }
}
