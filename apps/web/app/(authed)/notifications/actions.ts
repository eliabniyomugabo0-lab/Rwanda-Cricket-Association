'use server';

/**
 * Notification actions (FR-07).
 *
 * Notifications are strictly private: every statement is additionally
 * scoped to `user.id` (which comes from `supabase.auth.getUser()`), matching
 * the `notifications_*` Row Level Security policies that filter on
 * `auth.uid()`. The explicit scope is defence in depth, not a substitute for
 * RLS — a bug here still cannot touch another member's inbox.
 *
 * These actions are wired straight into plain `<form action={…}>` elements,
 * so they resolve to `void`: React discards any return value, and a failed
 * statement simply leaves the inbox unchanged (the error is logged server-
 * side). `revalidatePath` refreshes the list after every mutation.
 */

import { revalidatePath } from 'next/cache';
import type { ZodType } from 'zod';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { markNotificationsReadSchema, uuidSchema, zodErrorDetails } from '@rca/validation';

/** Validate untrusted input; returns `null` when the payload is invalid. */
function validate<T>(schema: ZodType<T>, input: unknown): T | null {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    console.warn('Rejected invalid notification payload', zodErrorDetails(parsed.error));
    return null;
  }
  return parsed.data;
}

/** Mark specific notifications as read. `all` is always false here — the
 *  "mark everything" case is `markAllReadAction`, which has no ids to send. */
export async function markReadAction(ids: string[]): Promise<void> {
  try {
    const user = await requireUser();

    const value = validate(markNotificationsReadSchema, { ids, all: false });
    if (!value) return;

    const supabase = await createClient();
    const { error } = await supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('user_id', user.id)
      .in('id', value.ids)
      .is('read_at', null);

    if (error) {
      console.error('markReadAction failed:', error.message);
      return;
    }

    revalidatePath('/notifications');
  } catch (error) {
    console.error('markReadAction failed:', error);
  }
}

/** Mark every unread notification of the caller as read. */
export async function markAllReadAction(): Promise<void> {
  try {
    const user = await requireUser();

    const supabase = await createClient();
    const { error } = await supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('user_id', user.id)
      .is('read_at', null);

    if (error) {
      console.error('markAllReadAction failed:', error.message);
      return;
    }

    revalidatePath('/notifications');
  } catch (error) {
    console.error('markAllReadAction failed:', error);
  }
}

/** Remove a single notification belonging to the caller. */
export async function deleteNotificationAction(notificationId: string): Promise<void> {
  try {
    const user = await requireUser();

    const value = validate(uuidSchema, notificationId);
    if (!value) return;

    const supabase = await createClient();
    const { error } = await supabase
      .from('notifications')
      .delete()
      .eq('user_id', user.id)
      .eq('id', notificationId);

    if (error) {
      console.error('deleteNotificationAction failed:', error.message);
      return;
    }

    revalidatePath('/notifications');
  } catch (error) {
    console.error('deleteNotificationAction failed:', error);
  }
}
