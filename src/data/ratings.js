import { getSupabase } from '../supabase.js'

// Keep successful reads briefly in memory. Returning from a profile can reuse
// the ranking; reloads and expired entries always read the published data again.
export function createRatingsRepository(getClient, { now = Date.now, ttlMs = 60_000 } = {}) {
  const cache = new Map()
  async function readCached(key, signal, read) {
    signal?.throwIfAborted()
    const cached = cache.get(key)
    if (cached && cached.expires > now()) return cached.value
    cache.delete(key)
    const value = await read()
    signal?.throwIfAborted()
    if (cache.size >= 40) cache.delete(cache.keys().next().value)
    cache.set(key, { value, expires: now() + ttlMs })
    return value
  }

  function fetchLeaderboardPage({ sort, pageIndex, pageSize, signal }) {
    const prop = sort.prop === 'activity' ? 'activity' : 'current_elo'
    const ascending = sort.order === 'ascending'
    return readCached(`rank:${prop}:${ascending}:${pageIndex}:${pageSize}`, signal, async () => {
      const db = getClient()
      let query = db.from('players')
        .select('id, name, nick_name, region, current_elo, activity, grade, rank_change')
        .order(prop, { ascending, nullsFirst: false })
      if (prop === 'activity') query = query.order('current_elo', { ascending: false, nullsFirst: false })
      const from = pageIndex * pageSize
      const { data, error } = await query.order('id', { ascending: true })
        .range(from, from + pageSize - 1).abortSignal(signal)
      if (error) throw error
      return data || []
    })
  }

  // PostgREST can cap embedded rows below our requested limit. The count comes
  // from the same snapshot as the first page, so short pages are unambiguous.
  async function completeHistory(db, id, signal, history, total) {
    let offset = history.length
    while (total == null || offset < total) {
      const result = await db.from('elo_history')
        .select('id, new_elo, date', { count: 'exact' }).eq('player_id', id)
        .order('date', { ascending: true }).order('id', { ascending: true })
        .range(offset, offset + 499).abortSignal(signal)
      if (result.error) throw result.error
      if (!result.data?.length) break
      history.push(...result.data)
      offset += result.data.length
      total = result.count ?? total
    }
    return history.map(row => [row.date, row.new_elo, row.id])
  }

  function fetchPlayerProfile(id, signal) {
    return readCached(`profile:${id}`, signal, async () => {
      const db = getClient()
      const { data, error } = await db.from('players')
        .select(`
          id, name, nick_name, region, current_elo, max_elo, activity, grade, bio, achievements,
          player_teams(teams(id, name)), elo_history(id, date, new_elo), history_total:elo_history(count)
        `)
        .eq('id', id)
        .order('date', { referencedTable: 'elo_history' })
        .order('id', { referencedTable: 'elo_history' })
        .limit(500, { referencedTable: 'elo_history' })
        .maybeSingle().abortSignal(signal)
      if (error) throw error
      if (!data) return null
      const { player_teams, elo_history, history_total, ...player } = data
      const teams = player_teams.map(link => link.teams).filter(Boolean)
      const history = await completeHistory(db, id, signal, elo_history, history_total?.[0]?.count)
      return { player, teams, history }
    })
  }

  return { fetchLeaderboardPage, fetchPlayerProfile }
}

export const { fetchLeaderboardPage, fetchPlayerProfile } = createRatingsRepository(getSupabase)
