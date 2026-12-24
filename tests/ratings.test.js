import test from 'node:test'
import assert from 'node:assert/strict'
import { PostgrestClient } from '@supabase/postgrest-js'
import { createRatingsRepository } from '../src/data/ratings.js'

function client(fetch) {
  return new PostgrestClient('https://ratings-test.supabase.co/rest/v1', { fetch })
}
function response(data, headers = {}) {
  return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json', ...headers } })
}
const rankRequest = { sort: { prop: 'current_elo', order: 'descending' }, pageIndex: 0, pageSize: 60 }

test('ranking cache reuses successful reads, isolates sorts, expires and retries failures', async () => {
  let time = 0, reads = 0, fail = false
  const repository = createRatingsRepository(() => client(async () => {
    reads++
    if (fail) return new Response('{"message":"offline"}', { status: 503 })
    return response([{ id: reads }])
  }), { now: () => time, ttlMs: 60_000 })
  assert.deepEqual(await repository.fetchLeaderboardPage(rankRequest), [{ id: 1 }])
  assert.deepEqual(await repository.fetchLeaderboardPage(rankRequest), [{ id: 1 }])
  assert.equal(reads, 1)
  await repository.fetchLeaderboardPage({ ...rankRequest, sort: { prop: 'activity', order: 'descending' } })
  assert.equal(reads, 2)
  time = 60_001
  fail = true
  await assert.rejects(repository.fetchLeaderboardPage(rankRequest))
  fail = false
  assert.deepEqual(await repository.fetchLeaderboardPage(rankRequest), [{ id: 4 }])
})

test('aborted reads never populate the ranking cache', async () => {
  const controller = new AbortController()
  let reads = 0
  const repository = createRatingsRepository(() => client(async () => {
    reads++
    if (reads === 1) controller.abort()
    return response([{ id: reads }])
  }))
  await assert.rejects(repository.fetchLeaderboardPage({ ...rankRequest, signal: controller.signal }))
  assert.deepEqual(await repository.fetchLeaderboardPage(rankRequest), [{ id: 2 }])
})

test('one profile read includes teams and ordered history, then uses the cache', async () => {
  const requests = []
  const repository = createRatingsRepository(() => client(async input => {
    const url = new URL(input)
    requests.push(url)
    assert.equal(url.pathname, '/rest/v1/players')
    assert.equal(url.searchParams.get('id'), 'eq.1')
    assert.match(url.searchParams.get('select'), /player_teams\(teams\(id,name\)\)/)
    assert.match(url.searchParams.get('select'), /history_total:elo_history\(count\)/)
    assert.equal(url.searchParams.get('elo_history.order'), 'date.asc,id.asc')
    assert.equal(url.searchParams.get('elo_history.limit'), '500')
    return response([{ id: 1, name: '选手', player_teams: [{ teams: { id: 1, name: '团体' } }, { teams: null }],
      elo_history: [{ id: 8, date: '2026-01-01', new_elo: 501 }], history_total: [{ count: 1 }] }])
  }))
  const result = await repository.fetchPlayerProfile(1, new AbortController().signal)
  assert.deepEqual(result, { player: { id: 1, name: '选手' }, teams: [{ id: 1, name: '团体' }], history: [['2026-01-01', 501, 8]] })
  assert.equal(await repository.fetchPlayerProfile(1), result)
  assert.equal(requests.length, 1)
})

test('a capped embedded history only fetches missing pages', async () => {
  const offsets = []
  const repository = createRatingsRepository(() => client(async (input, init) => {
    const url = new URL(input)
    if (url.pathname.endsWith('/players')) return response([{ id: 1, player_teams: [],
      elo_history: [{ id: 1, date: '2026-01-01', new_elo: 500 }], history_total: [{ count: 3 }] }])
    assert.equal(url.searchParams.get('player_id'), 'eq.1')
    assert.equal(new Headers(init.headers).get('Prefer'), 'count=exact')
    const offset = Number(url.searchParams.get('offset'))
    offsets.push(offset)
    return response([{ id: offset + 1, date: `2026-01-0${offset + 1}`, new_elo: 500 + offset }],
      { 'content-range': `${offset}-${offset}/3` })
  }))
  assert.deepEqual((await repository.fetchPlayerProfile(1)).history.map(p => p[2]), [1, 2, 3])
  assert.deepEqual(offsets, [1, 2])
})

test('history without a server count continues to an empty page', async () => {
  let historyReads = 0
  const repository = createRatingsRepository(() => client(async input => {
    const url = new URL(input)
    if (url.pathname.endsWith('/players')) return response([{ id: 1, player_teams: [], elo_history: [] }])
    if (url.pathname.endsWith('/elo_history') && url.searchParams.has('player_id')) {
      historyReads++
      return response(historyReads <= 2 ? [{ id: historyReads, date: '2026-01-01', new_elo: 500 }] : [])
    }
    return response([])
  }))
  assert.equal((await repository.fetchPlayerProfile(1)).history.length, 2)
  assert.equal(historyReads, 3)
})

test('a profile with no scores or teams does not need follow-up reads', async () => {
  let calls = 0
  const repo = createRatingsRepository(() => client(async () => {
    calls++
    return response([{ id: 2, player_teams: [], elo_history: [], history_total: [{ count: 0 }] }])
  }))
  assert.deepEqual(await repo.fetchPlayerProfile(2), { player: { id: 2 }, history: [], teams: [] })
  assert.equal(calls, 1)
})
