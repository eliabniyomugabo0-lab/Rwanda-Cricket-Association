import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

/**
 * OAuth callback for social sign-in (Google / Microsoft(Azure) / Apple).
 *
 * Success: Supabase redirects here with `?code=` after the provider
 * handshake — exchange it for a session cookie, record the sign-in in the
 * audit trail (best effort), then continue to `next` (validated to be a
 * local path) or the dashboard.
 *
 * Failure: when a provider is disabled, the redirect URL is not allow-
 * listed, or the user cancels, Supabase redirects here with `?error=`
 * parameters instead of a code. Each case maps to a specific `reason` so
 * /login can show an accurate, actionable message rather than a generic
 * "session expired".
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const nextParam = searchParams.get('next') ?? '/dashboard';
  const next =
    nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : '/dashboard';

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // Record the sign-in attempt in the audit trail (best effort).
      void supabase.rpc('record_auth_event', { p_action: 'login' });
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  // Map Supabase OAuth error codes to honest, actionable reasons.
  const errorCode = searchParams.get('error_code') ?? searchParams.get('error');
  const reason = mapOAuthError(errorCode);
  const params = new URLSearchParams({ reason });
  if (next !== '/dashboard') params.set('next', next);

  return NextResponse.redirect(`${origin}/login?${params.toString()}`);
}

function mapOAuthError(errorCode: string | null): string {
  switch (errorCode) {
    case 'provider_not_enabled':
    case 'provider_disabled':
      return 'oauth_not_configured';
    case 'redirect_url_not_allowed':
      return 'oauth_redirect_not_allowed';
    case 'access_denied':
      return 'oauth_cancelled';
    default:
      return 'oauth_failed';
  }
}
