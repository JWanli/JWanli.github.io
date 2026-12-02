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

test('profile starts independent reads together and counts history across capped pages', { timeout: 5000 }, async () => {
  const pending = [], requests = []
  let release
  const ready = new Promise(resolve => { release = resolve })
  const repository = createRatingsRepository(() => client(async (input, init) => {
    const url = new URL(input)
    requests.push(url)
    if (requests.length <= 5) {
      pending.push(url)
      if (pending.length === 5) release()
      await ready
    }
    if (url.pathname.endsWith('/players')) return response([{ id: 1, name: '选手' }])
    if (url.pathname.endsWith('/player_teams')) return response([{ teams: { id: 1, name: '团体' } }])
    if (url.searchParams.has('player_id')) {
      assert.equal(new Headers(init.headers).get('Prefer'), 'count=exact')
      const offset = Number(url.searchParams.get('offset') || 0)
      return response([{ id: offset + 1, date: `2026-01-0${offset + 1}`, new_elo: 500 + offset }], { 'content-range': `${offset}-${offset}/3` })
    }
    return response([{ date: url.searchParams.get('order').includes('desc') ? '2026-01-03' : '2026-01-01' }])
  }))
  const result = await repository.fetchPlayerProfile(1, new AbortController().signal)
  assert.equal(pending.length, 5)
  assert.equal(result.history.length, 3)
  assert.deepEqual(result.globalDateRange, ['2026-01-01', '2026-01-03'])
  assert.equal(requests.filter(url => url.pathname.endsWith('/elo_history') && url.searchParams.has('player_id')).length, 3)
  assert.equal((await repository.fetchPlayerProfile(1)).history.length, 3)
  assert.equal(requests.length, 7)
})

test('history without a server count continues to an empty page', async () => {
  let historyReads = 0
  const repository = createRatingsRepository(() => client(async input => {
    const url = new URL(input)
    if (url.pathname.endsWith('/players')) return response([{ id: 1 }])
    if (url.pathname.endsWith('/elo_history') && url.searchParams.has('player_id')) {
      historyReads++
      return response(historyReads <= 2 ? [{ id: historyReads, date: '2026-01-01', new_elo: 500 }] : [])
    }
    return response([])
  }))
  assert.equal((await repository.fetchPlayerProfile(1)).history.length, 2)
  assert.equal(historyReads, 3)
})
