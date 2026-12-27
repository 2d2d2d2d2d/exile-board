import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { supabaseSecretKey, supabaseUrl } from "./env";

let client: SupabaseClient | null = null;

/**
 * Server-only Supabase client using the secret/service-role key.
 * RLS is enabled with no anon policies, so this key is the only way in —
 * it must never reach the browser. Returns null in demo mode.
 */
export function getSupabase(): SupabaseClient | null {
  const url = supabaseUrl();
  const key = supabaseSecretKey();
  if (!url || !key) return null;
  if (!client) {
    client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}
