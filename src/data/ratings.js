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

  async function readHistory(db, id, signal) {
    const history = []
    let offset = 0
    while (true) {
      const result = await db.from('elo_history')
        .select('id, new_elo, date', { count: 'exact' }).eq('player_id', id)
        .order('date', { ascending: true }).order('id', { ascending: true })
        .range(offset, offset + 499).abortSignal(signal)
      if (result.error) throw result.error
      if (!result.data?.length) break
      history.push(...result.data)
      offset += result.data.length
      // Count avoids a final empty request, even when the server caps pages
      // below 500. Without a count, continue until the server returns no rows.
      if (result.count !== null && result.count !== undefined && offset >= result.count) break
    }
    return history.map(row => [row.date, row.new_elo, row.id])
  }

  function readDateRange(db, signal) {
    return readCached('history-date-range', signal, async () => {
      const [earliest, latest] = await Promise.all([
        db.from('elo_history').select('date').order('date', { ascending: true }).limit(1).abortSignal(signal),
        db.from('elo_history').select('date').order('date', { ascending: false }).limit(1).abortSignal(signal)
      ])
      if (earliest.error) throw earliest.error
      if (latest.error) throw latest.error
      return earliest.data?.[0] && latest.data?.[0] ? [earliest.data[0].date, latest.data[0].date] : null
    })
  }

  function fetchPlayerProfile(id, signal) {
    return readCached(`profile:${id}`, signal, async () => {
      const db = getClient()
      // These reads are independent: do not make each network round trip wait
      // for player/teams, then history, then the chart's global date range.
      const [player, teams, history, globalDateRange] = await Promise.all([
        db.from('players').select('*').eq('id', id).maybeSingle().abortSignal(signal),
        db.from('player_teams').select('teams (id, name)').eq('player_id', id).abortSignal(signal),
        readHistory(db, id, signal),
        readDateRange(db, signal)
      ])
      if (player.error) throw player.error
      if (!player.data) return null
      if (teams.error) throw teams.error
      return { player: player.data, teams: (teams.data || []).map(row => row.teams).filter(Boolean), history, globalDateRange }
    })
  }

  return { fetchLeaderboardPage, fetchPlayerProfile }
}

export const { fetchLeaderboardPage, fetchPlayerProfile } = createRatingsRepository(getSupabase)
