import { createRouter, createWebHashHistory } from 'vue-router'
import { startCatalog } from '../data/catalogRequest.js'
import Home from '../views/Home.vue'
import { loadLeaderboard, loadInfo, loadProfile, loadEvents } from './loaders.js'

const routes = [
  { path: '/', component: Home },
  { path: '/rank', component: loadLeaderboard },
  { path: '/info', component: loadInfo },
  { path: '/events', component: loadEvents },
  { path: '/profile/:id', component: loadProfile },
]

const router = createRouter({
  history: createWebHashHistory(),
  routes,
})

// Start the data read only on navigation, not on a speculative link hover.
router.beforeEach(to => {
  if (to.path === '/events' || to.path.startsWith('/profile/')) startCatalog()
})

export default router
