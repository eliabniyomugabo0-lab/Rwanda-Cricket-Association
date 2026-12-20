import type { SupabaseClient } from '@supabase/supabase-js';

export interface VerifiedClaims {
  sub: string;
  email?: string;
}

/**
 * Verify the caller's JWT and return its identity claims.
 *
 * Fast path: `auth.getClaims()` verifies the signature **locally** against
 * the project's JWKS (ES256 signing keys) — after a one-time key fetch this
 * is ~single-digit ms, versus a full auth-server round trip per request
 * via `getUser()`. Measured on this project: getClaims 3–5ms warm vs
 * getUser 300ms+.
 *
 * Fallback: any local-verification failure (expired token awaiting refresh,
 * JWKS unreachable on a cold start, legacy symmetric keys) falls through
 * to `getUser()`, which validates against the auth server and rotates the
 * session cookie through the caller's normal `setAll` handling. Identity
 * is never trusted from an unverified source either way.
 */
export async function getVerifiedClaims(supabase: {
  auth: SupabaseClient['auth'];
}): Promise<VerifiedClaims | null> {
  const { data, error } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  if (!error && typeof sub === 'string' && sub) {
    const email = (data.claims as { email?: unknown }).email;
    return { sub, email: typeof email === 'string' ? email : undefined };
  }

  const { data: userData } = await supabase.auth.getUser();
  const user = userData?.user;
  return user ? { sub: user.id, email: user.email ?? undefined } : null;
}
