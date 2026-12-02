import test from 'node:test'
import assert from 'node:assert/strict'
import { useLeaderboard } from '../src/composables/useLeaderboard.js'
import { validatePublicConfig } from '../src/config.js'

function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

test('late old-sort response cannot overwrite rows or clear new request state', async () => {
  const requests = []
  const pager = useLeaderboard(args => {
    const request = { ...deferred(), args }
    requests.push(request)
    return request.promise
  }, 2)
  const first = pager.reset()
  const second = pager.reset({ prop: 'activity', order: 'descending' })
  assert.equal(requests[0].args.signal.aborted, true)
  requests[0].resolve([{ id: 99 }])
  await first
  assert.deepEqual(pager.rows.value, [])
  assert.equal(pager.loading.value, true)
  requests[1].resolve([{ id: 1 }])
  await second
  assert.deepEqual(pager.rows.value, [{ id: 1 }])
  assert.equal(pager.loading.value, false)
})

test('failed next page preserves rows and retries the same offset', async () => {
  const offsets = []
  let fail = true
  const pager = useLeaderboard(async ({ pageIndex }) => {
    offsets.push(pageIndex)
    if (pageIndex === 1 && fail) throw new Error('offline')
    return pageIndex === 0 ? [{ id: 1 }, { id: 2 }] : [{ id: 3 }]
  }, 2)
  await pager.reset()
  await pager.loadMore()
  assert.equal(pager.rows.value.length, 2)
  assert.equal(pager.hasMore.value, true)
  assert.ok(pager.error.value)
  await pager.loadMore()
  assert.deepEqual(offsets, [0, 1]) // No infinite automatic retries.
  fail = false
  await pager.loadMore({ retry: true })
  assert.deepEqual(offsets, [0, 1, 1])
  assert.deepEqual(pager.rows.value.map(x => x.id), [1, 2, 3])
  assert.equal(pager.hasMore.value, false)
  assert.equal(pager.error.value, '')
})

test('concurrent prefetch triggers only one request', async () => {
  const request = deferred()
  let count = 0
  const pager = useLeaderboard(() => { count += 1; return request.promise })
  const pending = pager.reset()
  await pager.loadMore()
  await pager.loadMore()
  assert.equal(count, 1)
  request.resolve([])
  await pending
})

test('unmount cancels requests and ignores their late failure', async () => {
  const request = deferred()
  const pager = useLeaderboard(() => request.promise)
  const pending = pager.reset()
  pager.dispose()
  request.reject(new Error('late failure'))
  await pending
  assert.equal(pager.error.value, '')
  assert.deepEqual(pager.rows.value, [])
})

test('new sort completes before old sort and remains visible', async () => {
  const old = deferred(), latest = deferred()
  let count = 0
  const pager = useLeaderboard(() => (++count === 1 ? old.promise : latest.promise))
  const first = pager.reset()
  const second = pager.reset({ prop: 'activity', order: 'ascending' })
  latest.resolve([{ id: 2 }])
  await second
  old.reject(new Error('old request failed'))
  await first
  assert.deepEqual(pager.rows.value, [{ id: 2 }])
  assert.equal(pager.error.value, '')
})

test('configuration rejects missing values and server keys', () => {
  assert.throws(() => validatePublicConfig({}), /缺少/)
  const env = { VITE_SUPABASE_URL: 'https://example.supabase.co', VITE_SUPABASE_ANON_KEY: 'sb_secret_hidden' }
  assert.throws(() => validatePublicConfig(env), /服务端密钥/)
  env.VITE_SUPABASE_ANON_KEY = 'eyJ.' + btoa(JSON.stringify({ role: 'service_role' })) + '.signature'
  assert.throws(() => validatePublicConfig(env), /服务端密钥/)
  env.VITE_SUPABASE_ANON_KEY = 'sb_publishable_test'
  assert.equal(validatePublicConfig(env).url, env.VITE_SUPABASE_URL)
})
