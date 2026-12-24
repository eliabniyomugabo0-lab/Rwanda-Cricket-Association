'use server';

import { revalidatePath } from 'next/cache';
import { requirePermission, hasPermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema, websiteMessageSchema, zodErrorDetails } from '@rca/validation';

export interface CommunicationActionResult {
  ok: boolean;
  id?: string;
  error?: string;
  details?: Record<string, string[]>;
}

export async function sendWebsiteMessageAction(input: unknown): Promise<CommunicationActionResult> {
  try {
    await requirePermission('communication.create');
    const user = await requirePermission('communication.send');
    const parsed = websiteMessageSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: 'Please correct the message details.',
        details: zodErrorDetails(parsed.error),
      };
    }

    if (parsed.data.recipientIds.length > 1 && !hasPermission(user.profile, 'communication.send_bulk')) {
      return { ok: false, error: 'You are not authorised to send to multiple recipients.' };
    }

    const supabase = await createClient();
    const { data, error } = await supabase.rpc('send_website_message', {
      p_subject: parsed.data.subject,
      p_body: parsed.data.body,
      p_recipient_ids: parsed.data.recipientIds,
      p_priority: parsed.data.priority,
      p_idempotency_key: parsed.data.idempotencyKey,
    });

    if (error) return { ok: false, error: error.message };
    if (typeof data !== 'string') {
      return { ok: false, error: 'The message was not confirmed by the server.' };
    }

    revalidatePath('/communications');
    revalidatePath('/notifications');
    return { ok: true, id: data };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Could not send the website message.',
    };
  }
}

export async function markWebsiteMessageReadAction(messageId: string): Promise<CommunicationActionResult> {
  try {
    await requirePermission('communication.view');
    const parsed = uuidSchema.safeParse(messageId);
    if (!parsed.success) return { ok: false, error: 'Invalid message identifier.' };

    const supabase = await createClient();
    const { error } = await supabase.rpc('mark_website_message_read', {
      p_message_id: parsed.data,
    });
    if (error) return { ok: false, error: error.message };

    revalidatePath('/communications');
    revalidatePath(`/communications/${parsed.data}`);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Could not update the message read status.',
    };
  }
}
