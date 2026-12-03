// Navigation and intentional prefetching share the same import promises.
// Failed loads are retried on the next navigation/attempt.
function lazy(loader) {
  let pending
  return () => pending ||= loader().catch(error => { pending = undefined; throw error })
}

export const loadHome = lazy(() => import('../views/Home.vue'))
export const loadLeaderboard = lazy(() => import('../views/Leaderboard.vue'))
export const loadInfo = lazy(() => import('../views/Info.vue'))
export const loadProfile = lazy(() => import('../views/Profile.vue'))
export const loadEvents = lazy(() => import('../views/Events.vue'))
export const loadRatingChart = lazy(() => import('../components/RatingChart.vue'))

export function prefetchRoute(path) {
  const loaders = path.startsWith('/profile/') ? [loadProfile, loadRatingChart]
    : { '/': [loadHome], '/rank': [loadLeaderboard], '/info': [loadInfo], '/events': [loadEvents] }[path]
  // Speculative code loads never fetch records or surface errors to the user.
  for (const load of loaders || []) void load().catch(() => {})
}
