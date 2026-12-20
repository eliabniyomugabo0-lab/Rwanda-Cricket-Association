import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Supabase client for the mobile application.
 *
 * Uses the publishable key only — every access-control decision is enforced
 * by Row Level Security on the server, never by the app.
 *
 * Session storage trade-off: Supabase's React Native guidance uses
 * AsyncStorage because SecureStore enforces a 2 KB value limit that JWTs can
 * exceed. AsyncStorage is not hardware-backed; on a rooted/jailbroken device
 * the session could be read. If RCA requires hardware-backed storage, move to
 * a chunked SecureStore adapter (documented in docs/deployment).
 */

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!url || !publishableKey) {
  throw new Error(
    'Missing Supabase configuration. Create apps/mobile/.env from .env.example and set ' +
      'EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY.',
  );
}

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (client) return client;

  client = createClient(url, publishableKey, {
    auth: {
      storage: AsyncStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });

  return client;
}
