import { createClient } from '@supabase/supabase-js'
import { validatePublicConfig } from './config.js'

let client
export function getSupabase() {
  if (!client) {
    const { url, key } = validatePublicConfig(import.meta.env)
    client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  }
  return client
}
