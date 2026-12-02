import { getSupabase } from '../supabase.js'

export async function fetchLeaderboardPage({ sort, pageIndex, pageSize, signal }) {
  const db = getSupabase()
  const prop = sort.prop === 'activity' ? 'activity' : 'current_elo'
  let query = db.from('players')
    .select('id, name, nick_name, region, current_elo, activity, grade, rank_change')
    .order(prop, { ascending: sort.order === 'ascending', nullsFirst: false })
  if (prop === 'activity') query = query.order('current_elo', { ascending: false, nullsFirst: false })
  const from = pageIndex * pageSize
  const { data, error } = await query.order('id', { ascending: true })
    .range(from, from + pageSize - 1).abortSignal(signal)
  if (error) throw error
  return data || []
}

export async function fetchPlayerProfile(id, signal) {
  const db = getSupabase()
  const [player, teams] = await Promise.all([
    db.from('players').select('*').eq('id', id).maybeSingle().abortSignal(signal),
    db.from('player_teams').select('teams (id, name)').eq('player_id', id).abortSignal(signal)
  ])
  if (player.error) throw player.error
  if (!player.data) return null
  if (teams.error) throw teams.error

  // Do not silently truncate a long career at the API's per-request row limit.
  const history = []
  let offset = 0
  while (true) {
    const result = await db.from('elo_history').select('id, new_elo, date').eq('player_id', id)
      .order('date', { ascending: true }).order('id', { ascending: true })
      .range(offset, offset + 499).abortSignal(signal)
    if (result.error) throw result.error
    if (!result.data?.length) break
    history.push(...result.data)
    offset += result.data.length
  }
  const [earliest, latest] = await Promise.all([
    db.from('elo_history').select('date').order('date', { ascending: true }).limit(1).abortSignal(signal),
    db.from('elo_history').select('date').order('date', { ascending: false }).limit(1).abortSignal(signal)
  ])
  if (earliest.error) throw earliest.error
  if (latest.error) throw latest.error
  return {
    player: player.data,
    teams: (teams.data || []).map(row => row.teams).filter(Boolean),
    history: history.map(row => [row.date, row.new_elo]),
    globalDateRange: earliest.data?.[0] && latest.data?.[0] ? [earliest.data[0].date, latest.data[0].date] : null
  }
}
