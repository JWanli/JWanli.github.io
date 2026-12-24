<template>
  <div class="page-container" v-loading="loading">
    <div class="nav-header">
      <el-button @click="$router.push('/rank')" plain size="small">返回排行榜</el-button>
    </div>

    <div v-if="loadError" class="profile-status" role="alert">
      <p>{{ loadError }}</p>
      <el-button type="primary" plain @click="fetchPlayerDetail">重试加载</el-button>
    </div>
    <div v-else-if="notFound" class="empty-state" role="status"><AppIcon name="document" /><p>未找到这位选手</p></div>
    <div v-if="player" class="profile-content">
      
      <el-card class="header-card" shadow="never">
        <div class="header-inner">
          <div class="header-info">
            <div class="name-row">
              <h1 class="name">{{ player.name }}</h1>
              <!-- 替换原有的 el-tag -->
              <div 
                v-if="player.grade > 0" 
                class="level-box" 
                :class="getLevelClass(player.grade)"
              >
                {{ player.grade }}
              </div>
            </div>
            
            <p v-if="player.nick_name && player.nick_name !== player.name" class="nickname">@{{ player.nick_name }}</p>
            
            <div class="meta-row">
              <span class="meta-item"><AppIcon name="location" /> {{ player.region || '未知地区' }}</span>
              <span class="meta-item">
                <AppIcon name="activity" /> 活跃度
                <span class="activity-value" :style="activityStyle(player.activity)">{{ player.activity || 0 }}%</span>
              </span>
            </div>

            <div class="teams-row" v-if="teams.length > 0">
              <span class="label">所属团体：</span>
              <el-tag 
                v-for="team in teams" 
                :key="team.id" 
                size="small" 
                effect="plain"
                class="team-tag"
              >
                {{ team.name }}
              </el-tag>
            </div>
          </div>

          <div class="elo-box">
            <div class="elo-label">当前等级分</div>
            <div class="elo-number">{{ player.current_elo }}</div>
            <div class="elo-max">历史最高: {{ player.max_elo || player.current_elo }}</div>
          </div>
        </div>
      </el-card>

      <div class="main-layout">
        <div class="left-col">
          <el-card class="box-card chart-card">
            <template #header>
              <div class="card-header">
                <span class="section-label"><AppIcon name="chart" />战力走势</span>
              </div>
            </template>
            <div v-if="!historyCount" class="empty-state" role="status"><AppIcon name="chart" /><p>暂无等级分历史</p></div>
            <div v-else class="chart-container">
              <component v-if="chartComponent" :is="chartComponent" :option="chartOption" />
              <div v-else-if="chartLoadError" class="chart-status" role="alert">
                <p>图表加载失败，请重试。</p>
                <el-button plain size="small" @click="loadChart">重试图表</el-button>
              </div>
              <div v-else class="chart-status" role="status"><AppIcon name="chart" /><p>正在加载走势图…</p></div>
            </div>
            <p v-if="eventStatus === 'error' && historyCount" class="event-load-error" role="alert">
              赛事资料暂不可用，曲线可正常查看。
              <button type="button" @click="reloadEvents">重试</button>
            </p>
          </el-card>
        </div>

        <div class="right-col">
          <el-card class="box-card achievements-card">
            <template #header>
              <div class="card-header">
                <span class="section-label"><AppIcon name="trophy" />赛事荣誉</span>
              </div>
            </template>
            
            <div v-if="hasAchievements" class="achievements-scroll-container">
              <div v-for="group in awardGroups" :key="group.kind" class="achieve-group">
                <div class="achieve-title" :class="group.appearance"><AppIcon name="medal" />{{ group.label }}</div>
                <div v-for="award in group.items" :key="award.title" class="achieve-item">
                  <RouterLink v-if="award.event" :to="{ path: '/events', query: { event: award.event.id } }">{{ award.title }}</RouterLink>
                  <span v-else>{{ award.title }}</span>
                </div>
              </div>
            </div>

            <div v-else class="empty-state"><AppIcon name="medal" /><p>暂无主要赛事记录</p></div>
          </el-card>
          
          <el-card class="box-card bio-card" style="margin-top: 20px;">
             <template #header><span class="section-label"><AppIcon name="document" />简介</span></template>
             <p class="bio-text">
               {{ player.bio || '这位选手专注于修炼，尚未填写简介。' }}
             </p>
          </el-card>
        </div>
      </div>

    </div>
  </div>
</template>

<script setup>
import { ref, shallowRef, watch, onBeforeUnmount, computed } from 'vue'
import { useRoute } from 'vue-router'
import { fetchPlayerProfile } from '../data/ratings.js'
import { activityStyle } from '../activity.js'
import { AWARD_LABELS, loadEventCatalog, associateHistory, playerAwards, historyTooltip, profileAchievements } from '../data/events.js'
import AppIcon from '../components/AppIcon.vue'
import { loadRatingChart } from '../router/loaders.js'
import { useWindowSize, useDark } from '@vueuse/core'
const isDark = useDark()

// Chart downloads and data reads start independently. A slow chart must not
// block the player's details, honors, or the navigation controls.
const chartComponent = shallowRef(null)
const chartLoadError = ref(false)
async function loadChart() {
  if (chartComponent.value) return
  chartLoadError.value = false
  try { chartComponent.value = (await loadRatingChart()).default }
  catch { chartLoadError.value = true }
}

const route = useRoute()
const loading = ref(true)
const player = ref(null)
const loadError = ref('')
const notFound = ref(false)
const historyCount = ref(0)
let requestVersion = 0
let requestController
const teams = ref([]) // 存储团体列表
const chartOption = ref({})
const rawHistory = ref([])
const eventCatalog = shallowRef(null)
const achievements = computed(() => profileAchievements(player.value, eventCatalog.value))
const eventStatus = ref('loading')
const ratingPoints = computed(() => associateHistory(rawHistory.value, player.value?.id, achievements.value, eventCatalog.value))
const awardGroups = computed(() => {
  const awards = playerAwards(achievements.value, eventCatalog.value)
  const appearance = { champion: 'gold', runner_up: 'silver', third_place: 'bronze', top4: 'semi', top6: 'semi', top7: 'normal', top8: 'normal' }
  return Object.entries(AWARD_LABELS).map(([kind, label]) => ({ kind, label, appearance: appearance[kind], items: awards.filter(a => a.kind === kind) })).filter(group => group.items.length)
})
const reloadEvents = async () => {
  const version = requestVersion
  const signal = requestController?.signal
  eventStatus.value = 'loading'
  try {
    const catalog = await loadEventCatalog(signal)
    if (version === requestVersion) {
      eventCatalog.value = catalog
      eventStatus.value = 'ready'
      // Details and the chart do not wait for the static catalog.
      if (catalog.dateRange && rawHistory.value.length) {
        const range = getChartViewRange(rawHistory.value, catalog.dateRange)
        if (range) chartOption.value = {
          ...chartOption.value,
          xAxis: { ...chartOption.value.xAxis, min: range.xMin, max: range.xMax }
        }
      }
    }
  } catch {
    if (version === requestVersion && !signal?.aborted) eventStatus.value = 'error'
  }
}
const { width } = useWindowSize()

const isNarrowScreen = computed(() => width.value < 768)

const CHART_FULL_ELO_RANGE = { min: 0, max: 1000 }
const CHART_ELO_AXIS_INTERVAL = 100
const CHART_VIEW_RATIOS = {
  left: 0.1,
  right: 0.3,
  top: 0.5,
  bottom: 0.5
}

// 判断是否有荣誉数据
const hasAchievements = computed(() => awardGroups.value.length > 0)

// === 新增：等级颜色逻辑 ===
const getLevelClass = (grade) => {
  if (grade === 1) return 'level-l1'    
  if (grade === 2) return 'level-l2'  
  if (grade === 3) return 'level-l3'    
  if (grade === 4) return 'level-l4'    
  if (grade === 5) return 'level-l5'
  return 'level-l5'
}

const fetchPlayerDetail = async () => {
  const version = ++requestVersion
  requestController?.abort()
  requestController = new AbortController()
  loading.value = true
  player.value = null
  teams.value = []
  chartOption.value = {}
  rawHistory.value = []
  eventCatalog.value = null
  void reloadEvents()
  historyCount.value = 0
  loadError.value = ''
  notFound.value = false
  try {
    const profile = fetchPlayerProfile(route.params.id, requestController.signal)
    void loadChart()
    const result = await profile
    if (version !== requestVersion) return
    if (!result) {
      notFound.value = true
      return
    }
    player.value = result.player
    teams.value = result.teams
    historyCount.value = result.history.length
    rawHistory.value = result.history
    setupChart(result.history, eventCatalog.value?.dateRange)
    applyChartTheme()
  } catch {
    if (version === requestVersion) loadError.value = '选手资料加载失败，请检查网络后重试。'
  } finally {
    if (version === requestVersion) loading.value = false
  }
}

const formatChartDate = (value) => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)

  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const getChartViewRange = (historyPoints, globalDateRange) => {
  if (!historyPoints.length) return null

  const timestamps = historyPoints
    .map(([dateValue]) => new Date(dateValue).getTime())
    .filter(Number.isFinite)
  const eloValues = historyPoints
    .map(([, eloValue]) => Number(eloValue))
    .filter(Number.isFinite)

  if (!timestamps.length || !eloValues.length) return null

  const dataMinTime = Math.min(...timestamps)
  const dataMaxTime = Math.max(...timestamps)
  const globalMinTime = globalDateRange
    ? new Date(globalDateRange[0]).getTime()
    : dataMinTime
  const globalMaxTime = globalDateRange
    ? new Date(globalDateRange[1]).getTime()
    : dataMaxTime
  const fullMinTime = Math.min(globalMinTime, dataMinTime)
  const fullMaxTime = Math.max(globalMaxTime, dataMaxTime)

  const dataMinElo = Math.min(...eloValues)
  const dataMaxElo = Math.max(...eloValues)
  const paddedMinElo = dataMinElo - (dataMinElo - CHART_FULL_ELO_RANGE.min) * CHART_VIEW_RATIOS.bottom
  const paddedMaxElo = dataMaxElo + (CHART_FULL_ELO_RANGE.max - dataMaxElo) * CHART_VIEW_RATIOS.top

  return {
    xMin: dataMinTime - (dataMinTime - fullMinTime) * CHART_VIEW_RATIOS.left,
    xMax: dataMaxTime + (fullMaxTime - dataMaxTime) * CHART_VIEW_RATIOS.right,
    yMin: Math.max(
      CHART_FULL_ELO_RANGE.min,
      Math.floor(paddedMinElo / CHART_ELO_AXIS_INTERVAL) * CHART_ELO_AXIS_INTERVAL
    ),
    yMax: Math.min(
      CHART_FULL_ELO_RANGE.max,
      Math.ceil(paddedMaxElo / CHART_ELO_AXIS_INTERVAL) * CHART_ELO_AXIS_INTERVAL
    )
  }
}

const setupChart = (historyPoints, globalDateRange) => {
  const viewRange = getChartViewRange(historyPoints, globalDateRange)
  const dataZoom = historyPoints.length >= 3
    ? [{
        type: 'inside',
        xAxisIndex: 0,
        filterMode: 'none'
      }]
    : []

  chartOption.value = {
    tooltip: {
      trigger: 'axis',
      triggerOn: 'mousemove|click',
      confine: true,
      extraCssText: 'max-width: min(320px, 80vw); white-space: normal; overflow-wrap: anywhere;',
      axisPointer: { type: 'line' },
      formatter: (params) => {
        const point = Array.isArray(params) ? params[0] : params
        if (!point) return ''

        return historyTooltip(ratingPoints.value[point.dataIndex], eventStatus.value)
      }
    },
    grid: { top: '10%', left: '3%', right: '4%', bottom: '3%', containLabel: true },
    xAxis: {
      type: 'time',
      min: viewRange?.xMin,
      max: viewRange?.xMax,
      boundaryGap: false,
      axisTick: { alignWithLabel: true },
      axisLabel: {
        hideOverlap: true,
        interval: 'auto',
        rotate: isNarrowScreen.value ? 35 : 0,
        margin: isNarrowScreen.value ? 12 : 8,
        formatter: (value) => formatChartDate(value)
      }
    },
    yAxis: {
      type: 'value',
      min: viewRange?.yMin,
      max: viewRange?.yMax,
      interval: CHART_ELO_AXIS_INTERVAL,
      scale: true
    },
    dataZoom,
    series: [{
      data: historyPoints,
      type: 'line',
      smooth: true,
      symbol: 'circle',
      symbolSize: 6,
      itemStyle: { color: '#409EFF' },
      areaStyle: {
        color: {
          type: 'linear',
          x: 0, y: 0, x2: 0, y2: 1,
          colorStops: [
            { offset: 0, color: 'rgba(64,158,255,0.4)' },
            { offset: 1, color: 'rgba(64,158,255,0)' }
          ]
        }
      }
    }]
  }
}

function applyChartTheme() {
  if (!chartOption.value.xAxis) return
  const styles = getComputedStyle(document.documentElement)
  const color = key => styles.getPropertyValue(key).trim()
  const text = color('--el-text-color-secondary'), border = color('--el-border-color-light')
  chartOption.value = {
    ...chartOption.value,
    xAxis: { ...chartOption.value.xAxis, axisLabel: { ...chartOption.value.xAxis.axisLabel, color: text }, axisLine: { lineStyle: { color: border } } },
    yAxis: { ...chartOption.value.yAxis, axisLabel: { color: text }, splitLine: { lineStyle: { color: border } } },
    tooltip: { ...chartOption.value.tooltip, backgroundColor: color('--el-bg-color'), borderColor: border, textStyle: { color: color('--el-text-color-primary') } }
  }
}
watch(isDark, applyChartTheme, { flush: 'post' })
watch(() => route.params.id, fetchPlayerDetail, { immediate: true })
onBeforeUnmount(() => {
  requestVersion += 1
  requestController?.abort()
})
</script>

<style scoped>
.page-container { max-width: 1050px; margin: 0 auto; padding: 8px 20px 20px; }
.nav-header { margin-bottom: 18px; }
.profile-status { text-align: center; padding: 24px; color: var(--el-color-danger); }
.header-card { background: var(--el-bg-color); border: 1px solid var(--el-border-color-light); }
.header-card :deep(.el-card__body) { padding: 28px; }
.header-inner { display: flex; align-items: center; gap: 24px; justify-content: space-between; }
.header-info { flex: 1; min-width: 0; }
.name-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.name { margin: 0; font-size: 30px; font-weight: 650; color: var(--el-text-color-primary); }
.nickname { color: var(--el-text-color-secondary); margin: 6px 0 10px; font-size: 14px; }
.meta-row { display: flex; gap: 16px; margin: 12px 0; color: var(--el-text-color-regular); font-size: 14px; flex-wrap: wrap; }
.meta-item { display: inline-flex; align-items: center; gap: 5px; }
.meta-item .app-icon { color: var(--el-text-color-secondary); width: 16px; height: 16px; }
.teams-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.label { font-size: 13px; color: var(--el-text-color-secondary); }
.team-tag { border-radius: 4px; }
.level-box { width: 24px; height: 24px; line-height: 24px; font-size: 14px; font-weight: 600; border-radius: 3px; text-align: center; color: #243345; }
.level-l5 { background: #dcdfe6; }
.level-l4 { background: #94c5b4; }
.level-l3 { background: #6d9cc1; }
.level-l2 { background: #9b8dca; }
.level-l1 { background: #a46f63; color: #fff; }
.elo-box { text-align: right; padding-left: 32px; border-left: 1px solid var(--el-border-color-light); }
.elo-label { font-size: 13px; color: var(--el-text-color-secondary); }
.elo-number { font-size: 46px; font-weight: 600; color: var(--el-color-primary); font-variant-numeric: tabular-nums; line-height: 1.3; letter-spacing: -1.5px; }
.elo-max { font-size: 13px; color: var(--el-text-color-secondary); }
.main-layout { display: flex; gap: 20px; margin-top: 20px; }
.left-col { flex: 2; min-width: 0; }
.right-col { flex: 1; min-width: 0; }
.box-card { border: 1px solid var(--el-border-color-light); box-shadow: none; }
.box-card :deep(.el-card__header) { padding: 16px 20px; font-weight: 600; font-size: 15px; }
.chart-container { height: 350px; width: 100%; }
.chart-status { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; color: var(--el-text-color-secondary); font-size: 14px; }
.chart-status .app-icon { width: 28px; height: 28px; opacity: .6; }
.achievements-scroll-container { max-height: 400px; overflow-y: auto; padding-right: 6px; scrollbar-width: thin; scrollbar-color: var(--el-border-color) transparent; }
.achieve-group { margin-bottom: 18px; }
.achieve-group:last-child { margin-bottom: 0; }
.achieve-title { display: flex; align-items: center; gap: 6px; font-weight: 600; font-size: 14px; margin-bottom: 7px; padding: 4px 0 8px; border-bottom: 1px solid var(--el-border-color-lighter); position: sticky; top: 0; background: var(--el-bg-color); z-index: 1; }
.achieve-title .app-icon { width: 18px; height: 18px; }
.gold { color: #9b7528; }
.silver { color: #75849a; }
.bronze { color: #a16c4d; }
.semi, .normal { color: var(--el-text-color-regular); }
html.dark .gold { color: #d9b56b; }
html.dark .silver { color: #b6c2d1; }
html.dark .bronze { color: #d5a185; }
.achieve-item { font-size: 13px; color: var(--el-text-color-regular); line-height: 1.8; padding: 4px 6px; border-radius: 4px; }
.achieve-item:hover { background: var(--el-fill-color-light); }
.achieve-item a { color: inherit; text-decoration: none; }
.achieve-item a:hover { color: var(--el-color-primary); text-decoration: underline; }
.bio-text { color: var(--el-text-color-regular); font-size: 14px; line-height: 1.8; margin: 0; }
.event-load-error { color: var(--el-text-color-secondary); font-size: 12px; }
.event-load-error button { border: 0; background: none; color: var(--el-color-primary); cursor: pointer; }
@media (max-width: 768px) {
  .page-container { padding: 8px 16px 16px; }
  .header-card :deep(.el-card__body) { padding: 20px; }
  .header-inner { flex-direction: column; align-items: stretch; gap: 18px; }
  .name { font-size: 28px; }
  .elo-box { padding: 16px 0 0; border-left: none; border-top: 1px solid var(--el-border-color-light); text-align: left; }
  .elo-number { font-size: 40px; }
  .main-layout { flex-direction: column; gap: 16px; margin-top: 16px; }
  .box-card :deep(.el-card__body) { padding: 16px; }
  .chart-container { height: 300px; }
}
</style>
