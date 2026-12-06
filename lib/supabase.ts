import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

let client: SupabaseClient | null = null

/** Sign-in is required whenever Supabase is configured. */
export const authEnabled = Boolean(url && anon)

export function supabase(): SupabaseClient {
  if (!url || !anon) throw new Error('Supabase is not configured')
  if (!client) {
    client = createClient(url, anon, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
    })
  }
  return client
}
