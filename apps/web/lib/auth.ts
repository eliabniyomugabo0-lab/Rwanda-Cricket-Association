import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getVerifiedClaims } from '@/lib/supabase/claims';
import { forbidden, ROLE_PERMISSIONS, type PermissionCode } from '@rca/shared';
import type { Profile, SystemRole } from '@rca/types';

/** Authenticated user with their application profile attached. */
export interface SessionUser {
  id: string;
  email: string;
  profile: Profile;
}

/**
 * Resolve the current session user and profile.
 * Returns `null` when unauthenticated or when the profile is missing.
 *
 * Memoized per request (`cache`): the (authed) layout and the page beneath
 * it share one auth + profile round-trip instead of repeating both queries.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createClient();

  // Locally verified JWT claims (JWKS) with a getUser() fallback — see
  // lib/supabase/claims.ts. Avoids an auth-server round trip per request.
  const claims = await getVerifiedClaims(supabase);

  if (!claims) return null;

  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', claims.sub)
    .maybeSingle();

  if (!profile) return null;

  return { id: claims.sub, email: claims.email ?? profile.email, profile: profile as Profile };
});

/**
 * Require an authenticated, active user.
 *
 * Unauthenticated access redirects to `/login` (the same outcome as the
 * `(authed)` layout gate) instead of throwing, so a stale session cookie
 * cannot race the layout's redirect and log a spurious error.
 * Throws `AppError('forbidden')` for deactivated accounts — callers in
 * server actions surface that to the form.
 */
export async function requireUser(): Promise<SessionUser> {
  const sessionUser = await getSessionUser();
  if (!sessionUser) redirect('/login');
  if (sessionUser.profile.status !== 'active') {
    throw forbidden('This account has been deactivated. Contact an administrator.');
  }
  return sessionUser;
}

/**
 * Require an authenticated user holding `permission`.
 *
 * This is a fast-fail convenience — the database Row Level Security policies
 * remain the authoritative enforcement point and will deny the query even if
 * this check were removed.
 */
export async function requirePermission(permission: PermissionCode): Promise<SessionUser> {
  const user = await requireUser();
  const granted = ROLE_PERMISSIONS[user.profile.role as SystemRole] ?? [];
  if (!granted.includes(permission)) {
    throw forbidden('You do not have permission to perform this action.');
  }
  return user;
}

/** Non-throwing permission probe for rendering conditional UI. */
export function hasPermission(profile: Profile, permission: PermissionCode): boolean {
  const granted = ROLE_PERMISSIONS[profile.role as SystemRole] ?? [];
  return granted.includes(permission);
}
