import { createClient as createSupabaseClient } from '@supabase/supabase-js';

/**
 * Privileged client for server-only operations that bypass Row Level Security
 * (admin user management, signed URL generation, scheduled jobs).
 *
 * ⚠️  NEVER import this from a Client Component and never expose the key it
 * uses — see security rules in the project documentation (§22).
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error(
      'SUPABASE_SERVICE_ROLE_KEY is required for admin operations. ' +
        'This value must only ever be present in server-side environment files.',
    );
  }

  return createSupabaseClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
