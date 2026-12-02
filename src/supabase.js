import { PostgrestClient } from '@supabase/postgrest-js'
import { validatePublicConfig } from './config.js'

let client
export function getSupabase() {
  if (!client) {
    const { url, key } = validatePublicConfig(import.meta.env)
    // This public site only queries tables; auth, storage and realtime clients
    // do not need to be downloaded. Legacy anon JWTs also need the bearer header.
    const headers = { apikey: key }
    if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`
    client = new PostgrestClient(`${url.replace(/\/$/, '')}/rest/v1`, { headers })
  }
  return client
}
