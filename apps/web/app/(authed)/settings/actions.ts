'use server';

import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export interface ActionResult {
  ok: boolean;
  error?: { message: string };
}

export async function setRolePermissionAction(
  roleId: string,
  permissionId: string,
  granted: boolean,
): Promise<ActionResult> {
  try {
    await requirePermission('user.roles.manage');

    if (!roleId || !permissionId) {
      return { ok: false, error: { message: 'A role and permission are required.' } };
    }

    const supabase = await createClient();

    const mutation = granted
      ? supabase.from('role_permissions').upsert(
          { role_id: roleId, permission_id: permissionId },
          { onConflict: 'role_id,permission_id' },
        )
      : supabase.from('role_permissions').delete()
          .eq('role_id', roleId)
          .eq('permission_id', permissionId);

    const { error } = await mutation;
    if (error) {
      return { ok: false, error: { message: error.message } };
    }

    revalidatePath('/settings');
    revalidatePath('/dashboard');
    revalidatePath('/staff');
    revalidatePath('/tasks');
    revalidatePath('/documents');

    return { ok: true };
  } catch (error) {
    const message = error && typeof error === 'object' && 'message' in error
      ? String((error as { message: unknown }).message)
      : 'Could not update role permissions.';
    return { ok: false, error: { message } };
  }
}
