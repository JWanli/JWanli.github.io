import { createRouter, createWebHashHistory } from 'vue-router'
import { loadHome, loadLeaderboard, loadInfo, loadProfile, loadEvents } from './loaders.js'

const routes = [
  { path: '/', component: loadHome },
  { path: '/rank', component: loadLeaderboard },
  { path: '/info', component: loadInfo },
  { path: '/events', component: loadEvents },
  { path: '/profile/:id', component: loadProfile },
]

const router = createRouter({
  history: createWebHashHistory(),
  routes,
})

export default router
