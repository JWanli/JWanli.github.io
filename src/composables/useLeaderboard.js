import { computed, ref } from 'vue'

// Each sort owns its request generation; even a transport that ignores abort
// cannot append an old response or clear a newer request's loading state.
export function useLeaderboard(fetchPage, pageSize = 60) {
  const rows = ref([])
  const loadingMore = ref(false)
  const loading = computed(() => loadingMore.value && rows.value.length === 0)
  const hasMore = ref(true)
  const error = ref('')
  let generation = 0
  let pageIndex = 0
  let sort = { prop: 'current_elo', order: 'descending' }
  let controller
  let disposed = false

  async function loadMore({ retry = false } = {}) {
    if (disposed || loadingMore.value || !hasMore.value || (error.value && !retry)) return false
    const requestGeneration = generation
    controller = new AbortController()
    loadingMore.value = true
    error.value = ''
    try {
      const data = await fetchPage({ sort: { ...sort }, pageIndex, pageSize, signal: controller.signal })
      if (disposed || requestGeneration !== generation) return false
      const ids = new Set(rows.value.map(row => row.id))
      rows.value = rows.value.concat(data.filter(row => !ids.has(row.id)))
      pageIndex += 1
      hasMore.value = data.length === pageSize
      return true
    } catch {
      if (!disposed && requestGeneration === generation) {
        error.value = rows.value.length ? '后续排名加载失败，请重试。' : '排名加载失败，请检查网络后重试。'
      }
      return false
    } finally {
      if (!disposed && requestGeneration === generation) loadingMore.value = false
    }
  }

  function reset(nextSort = sort) {
    if (disposed) return Promise.resolve(false)
    generation += 1
    controller?.abort()
    sort = { ...nextSort }
    rows.value = []
    pageIndex = 0
    hasMore.value = true
    loadingMore.value = false
    error.value = ''
    return loadMore()
  }

  function dispose() {
    disposed = true
    generation += 1
    controller?.abort()
    loadingMore.value = false
  }

  return { rows, loading, loadingMore, hasMore, error, loadMore, reset, dispose }
}
