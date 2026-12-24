<template>
  <div class="leaderboard-container">
    <div class="header page-heading">
      <h1>综合排行榜</h1>
      <p class="subtitle">按已收录赛事更新 · 选手排名与竞技状态</p>
    </div>

    <div class="table-frame">
      <table class="ranking" aria-label="综合排行榜" :aria-busy="loadingMore">
        <colgroup>
          <col class="position-col" />
          <col class="change-col" />
          <col />
          <col class="level-col" />
          <col class="region-col" />
          <col class="score-col" />
          <col class="activity-col" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">排名</th>
            <th scope="col" aria-label="升降"></th>
            <th scope="col" class="player-column">选手</th>
            <th scope="col" aria-label="等级"></th>
            <th scope="col">地区</th>
            <th v-for="column in sortColumns" :key="column.prop" scope="col"
                :aria-sort="sortProp === column.prop ? sortOrder : 'none'">
              <button type="button" class="sort" @click="sortBy(column.prop)">
                {{ column.label }}
                <span class="arrows" aria-hidden="true">
                  <span class="ascending" @click.stop="sortBy(column.prop, 'ascending')"></span>
                  <span class="descending" @click.stop="sortBy(column.prop, 'descending')"></span>
                </span>
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, index) in tableData" :key="row.id" @click="goToProfile(row.id)">
            <td><div class="rank-badge">{{ index + 1 }}</div></td>
            <td>
              <span v-if="row.rank_change === '+' || (showRankChange && row.rank_change)"
                    class="rank-change" :class="rankChangeClasses[row.rank_change]">{{ row.rank_change }}</span>
            </td>
            <td class="player-column">
              <div class="name-info">
                <RouterLink class="main-name" :to="`/profile/${row.id}`" @click.stop>{{ row.name }}</RouterLink>
                <span v-if="row.nick_name && row.nick_name !== row.name" class="sub-name">{{ row.nick_name }}</span>
              </div>
            </td>
            <td><span v-if="row.grade > 0" class="level-box" :class="getLevelClass(row.grade)">{{ row.grade }}</span></td>
            <td><span class="region-text" :title="row.region">{{ row.region || '-' }}</span></td>
            <td><span class="elo-text">{{ row.current_elo }}</span></td>
            <td>
              <div class="activity-cell" :style="activityStyle(row.activity)">
                <span v-if="!isMobile" class="activity-track" aria-hidden="true">
                  <span class="activity-fill" :style="{ width: (row.activity || 0) + '%' }"></span>
                </span>
                <span class="activity-value">{{ row.activity || 0 }}{{ isMobile ? '' : '%' }}</span>
              </div>
            </td>
          </tr>
        </tbody>
      </table>

      <div v-if="loadError" class="load-error" role="alert">
        <p>{{ loadError }}</p>
        <button type="button" :disabled="loadingMore" @click="retryLoad">重试加载</button>
      </div>
      <div class="load-more" role="status">
        <span v-if="loading">正在加载排名…</span>
        <span v-else-if="loadingMore">加载中…</span>
        <span v-else-if="!hasMore">{{ tableData.length ? '已加载全部' : '暂无排名数据' }}</span>
      </div>
      <div ref="sentinel" class="sentinel" aria-hidden="true"></div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, computed, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { fetchLeaderboardPage } from '../data/ratings.js'
import { activityStyle } from '../activity.js'
import { useLeaderboard } from '../composables/useLeaderboard.js'
import { useWindowSize } from '@vueuse/core'

const router = useRouter()
const pager = useLeaderboard(fetchLeaderboardPage)
const { rows: tableData, loading, loadingMore, hasMore, error: loadError } = pager

const sentinel = ref(null)
let observer = null
let sentinelIntersecting = false
let scrollTicking = false

// 服务端排序：避免只在前端对“当前页”排序
const sortProp = ref('current_elo')
const sortOrder = ref('descending')

const { width } = useWindowSize()

const isMobile = computed(() => width.value < 768)
const showRankChange = computed(() => sortProp.value === 'current_elo' && sortOrder.value === 'descending')
const sortColumns = [
  { prop: 'current_elo', label: '分数' },
  { prop: 'activity', label: '活跃' }
]

// Clicking an active arrow or cycling past ascending restores the default.
function sortBy(prop, direction) {
  const active = prop === sortProp.value ? sortOrder.value : null
  if (!direction) direction = active === 'descending' ? 'ascending' : active ? null : 'descending'
  if (!direction || direction === active) {
    prop = 'current_elo'
    direction = 'descending'
  }
  if (prop === sortProp.value && direction === sortOrder.value) return
  sortProp.value = prop
  sortOrder.value = direction
  resetAndFetch()
}

const fetchMore = async (retry = false) => {
  if (await pager.loadMore({ retry })) {
    await nextTick()
    if (sentinelIntersecting) maybePrefetch()
  }
}
const retryLoad = () => fetchMore(true)

// 主动预加载：快接近底部前就把下一批拉回来，避免“到底了才加载”造成卡顿/抖动
const maybePrefetch = () => {
  if (!hasMore.value || loadingMore.value || loading.value || loadError.value) return
  const doc = document.documentElement
  const distanceToBottom = doc.scrollHeight - (window.scrollY + window.innerHeight)
  if (distanceToBottom < 1400) {
    fetchMore()
  }
}

const onScroll = () => {
  if (scrollTicking) return
  scrollTicking = true
  requestAnimationFrame(() => {
    scrollTicking = false
    maybePrefetch()
  })
}

const resetAndFetch = async () => {
  const loaded = await pager.reset({ prop: sortProp.value, order: sortOrder.value })
  if (loaded) {
    await nextTick()
    maybePrefetch()
  }
}

const goToProfile = (id) => {
  router.push(`/profile/${id}`)
}

const rankChangeClasses = { '↑': 'rank-change-up', '↓': 'rank-change-down', '+': 'rank-change-new' }
const getLevelClass = grade => `level-l${Math.min(grade, 5)}`

onMounted(() => {
  resetAndFetch()

  window.addEventListener('scroll', onScroll, { passive: true })

  // 监听底部哨兵进入视口，自动加载下一批
  observer = new IntersectionObserver(
    (entries) => {
      sentinelIntersecting = entries.some(e => e.isIntersecting)
      if (sentinelIntersecting) fetchMore()
    },
    // 作为兜底：提前更远触发
    { root: null, rootMargin: '1200px 0px', threshold: 0 }
  )

  if (sentinel.value) {
    observer.observe(sentinel.value)
  }
})

onBeforeUnmount(() => {
  pager.dispose()
  window.removeEventListener('scroll', onScroll)
  if (observer) {
    observer.disconnect()
    observer = null
  }
})
</script>

<style scoped>
.leaderboard-container {
  max-width: 980px;
  margin: 0 auto;
  padding: 8px 24px 24px;
  overflow-anchor: none;
}
.header { text-align: left; margin-bottom: 24px; }
.subtitle { font-size: 14px; font-weight: 500; color: var(--el-text-color-secondary); }
.table-frame {
  background: var(--el-bg-color);
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 1px 4px rgba(0,0,0,.05);
  border: 1px solid var(--el-border-color-light);
}
.ranking {
  width: 100%;
  table-layout: fixed;
  border-spacing: 0;
  text-align: center;
  color: var(--el-text-color-regular);
  font-size: 14px;
  line-height: 23px;
}
.position-col, .level-col { width: 70px; }
.change-col { width: 30px; }
.region-col, .score-col { width: 100px; }
.activity-col { width: 120px; }
th, td { padding: 8px 12px; border-bottom: 1px solid var(--el-border-color-lighter); }
th { font-size: 16px; font-weight: 600; letter-spacing: .2px; white-space: nowrap; }
th:nth-child(2), td:nth-child(2) { padding-inline: 0; }
.player-column { padding-left: 30px; text-align: left; }
tbody tr { cursor: pointer; }
tbody tr:nth-child(even) { background-color: var(--el-fill-color-lighter); }
tbody tr:is(:hover, :focus-within) { background-color: var(--el-fill-color-light); }

.sort {
  display: inline-flex;
  width: 100%;
  align-items: center;
  justify-content: center;
  vertical-align: middle;
  padding: 0;
  border: 0;
  font: inherit;
  color: inherit;
  background: none;
  cursor: pointer;
}
.arrows { display: grid; width: 14px; margin-left: 3px; }
.arrows span { display: grid; justify-items: center; padding: 1px 0; color: var(--el-text-color-placeholder); }
.arrows span::before { content: ''; border-inline: 5px solid transparent; }
.ascending::before { border-bottom: 5px solid; }
.descending::before { border-top: 5px solid; }
[aria-sort="ascending"] .ascending, [aria-sort="descending"] .descending { color: var(--el-color-primary); }

.rank-badge {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  line-height: 2;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
}
.rank-change { font-size: 18px; font-weight: 900; vertical-align: middle; line-height: 1; }
.rank-change-up { color: #67c23a; }
.rank-change-down { color: #f56c6c; }
.rank-change-new { color: #e6a23c; }
.name-info { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; overflow-wrap: anywhere; }
.main-name { color: var(--el-text-color-primary); text-decoration: none; font-size: 16px; font-weight: 700; }
.sub-name { font-size: 16px; }
.level-box {
  display: inline-block;
  width: 24px;
  font-size: 14px;
  font-weight: 700;
  line-height: 24px;
  border-radius: 2px;
  color: #243345;
}
.level-l5 { background: #dcdfe6; }
.level-l4 { background: #94c5b4; }
.level-l3 { background: #6d9cc1; }
.level-l2 { background: #9b8dca; }
.level-l1 { background: #a46f63; color: #fff; }
html.dark .level-l5 { background: #4c4d4f; color: #b1b3b8; }
.region-text { font-size: 15px; font-weight: 500; }
.elo-text {
  font-family: "Roboto Mono", "Menlo", monospace;
  font-weight: 700;
  color: var(--el-text-color-primary);
  font-size: 17px;
  letter-spacing: -.5px;
}
.activity-cell { display: flex; align-items: center; justify-content: center; gap: 6px; font-size: 12px; }
.activity-track { flex: 1; background: var(--el-border-color-lighter); }
.activity-track, .activity-fill { height: 6px; border-radius: 3px; }
.activity-fill { display: block; background: var(--activity-bright); }
.activity-track + .activity-value { width: 36px; text-align: right; }
.load-more, .load-error { padding: 10px 0 14px; text-align: center; font-size: 13px; color: var(--el-text-color-secondary); min-height: 34px; }
.load-error button { background: var(--el-color-primary-light-9); color: var(--el-color-primary); border: 1px solid var(--el-color-primary-light-5); border-radius: 4px; padding: 8px 15px; cursor: pointer; }
.sentinel { height: 1px; }

@media (max-width: 768px) {
  .leaderboard-container { padding: 0; }
  .header { margin: 8px 0 20px; padding: 0 16px; }
  .table-frame { box-shadow: none; border-inline: none; }
  th, td { padding: 4px 2px; }
  th { line-height: 19px; }
  td { height: 58px; }
  th:last-child, td:last-child { padding-right: 10px; }
  .player-column { padding-left: 14px; }
  .name-info { flex-direction: column; gap: 0; align-items: start; }
  .main-name, .sub-name { width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .main-name { font-size: 13px; line-height: 1.4; }
  .sub-name { font-size: 11px; line-height: 1.2; color: var(--el-text-color-secondary); }
  .region-text { display: block; line-height: 1.35; overflow-wrap: anywhere; }
  .elo-text { font-size: 13px; }
  .rank-change { font-size: 14px; }
  .arrows { width: 11px; margin-left: 0; }
  .arrows span::before { border-width: 4px; }
}
@media (max-width: 767.98px) {
  .position-col { width: 46px; }
  .change-col { width: 20px; }
  .level-col { width: 26px; }
  .region-col { width: 42px; }
  .score-col { width: 48px; }
  .activity-col { width: 56px; }
  .region-text { font-size: 12px; text-wrap: balance; }
}
</style>
