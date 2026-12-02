<template>
  <div class="events-page">
    <header class="events-heading">
      <p class="eyebrow">DA QIANG · COMPETITIONS</p>
      <h1>赛事时间轴</h1>
      <p class="intro">沿着时间，回看每一次交锋。</p>
      <p class="description">汇集已收录赛事与选手荣誉，按记录日期从近到远排列。</p>
    </header>
    <p v-if="loading" class="status" role="status">正在加载赛事资料…</p>
    <div v-else-if="error" class="status" role="alert">
      <p>赛事资料加载失败，请稍后重试。</p>
      <button type="button" @click="load">重试加载</button>
    </div>
    <template v-else>
      <div v-if="selectedEventId" class="selection-bar">
        <span>当前查看指定赛事</span><RouterLink to="/events">返回完整时间轴 →</RouterLink>
      </div>
      <form v-else class="filters" role="search" @submit.prevent>
        <label class="search-field">搜索赛事<input v-model="search" type="search" placeholder="赛事名称、组别" /></label>
        <div class="year-filter"><label for="events-series">赛事系列</label><select id="events-series" v-model="series"><option value="">全部系列</option><option v-for="item in seriesNames" :key="item" :value="item">{{ item }}</option></select></div>
        <div class="year-filter"><label for="events-year">年份</label><select id="events-year" v-model="year"><option value="">全部年份</option><option v-for="item in years" :key="item" :value="item">{{ item }} 年</option></select></div>
      </form>
      <div class="timeline-summary"><span role="status">{{ visibleEvents.length }} 届赛事</span><span>最新在上 · 按年归档</span></div>
      <div v-if="!visibleEvents.length" class="status">
        <p>{{ selectedEventId ? '未找到这项赛事资料。' : '没有符合条件的赛事。' }}</p>
        <button v-if="!selectedEventId" type="button" @click="search = ''; year = ''; series = ''">清除筛选</button>
      </div>
      <div v-else class="timeline">
        <section v-for="group in groups" :key="group.year" class="year-section" :aria-labelledby="`year-${group.year}`">
          <header class="year-heading"><h2 :id="`year-${group.year}`">{{ group.year }}</h2><span>{{ group.events.length }} 届赛事</span></header>
          <ol class="timeline-list">
            <li v-for="event in group.events" :key="event.id" class="timeline-item">
              <div class="date-column"><time :datetime="event.date">{{ shortDate(event) }}</time><span v-if="event.date.length < 10">日期待核对</span></div>
              <article class="event-card">
                <div class="event-topline"><RouterLink v-if="event.series" :to="{ path: '/events', query: { series: event.series } }">{{ event.series }}</RouterLink><span v-else>赛事记录</span><span v-if="event.playerCount">{{ event.playerCount }} 位选手有历史记录</span></div>
                <h3>{{ event.title.replace(/^\d{4}年·/, '') }}</h3>
                <p v-if="event.summary">{{ event.summary }}</p>
                <div v-if="event.awards?.length" class="event-awards">
                  <div class="awards-heading"><h4>获奖记录</h4><span>{{ event.awards.length }} 项已收录</span></div>
                  <div class="award-groups">
                    <section v-for="group in eventAwardGroups(event)" :key="group.title" class="award-division" :aria-label="group.division ? `${group.division}获奖` : '赛事获奖'">
                      <h5 v-if="group.division">{{ group.division }}</h5>
                      <dl>
                        <div v-for="row in group.placements" :key="row.kind" class="award-row">
                          <dt :class="row.kind">{{ row.label }}</dt>
                          <dd><RouterLink v-for="player in row.players" :key="player.playerId" :to="`/profile/${player.playerId}`">{{ player.name }}</RouterLink></dd>
                        </div>
                      </dl>
                    </section>
                  </div>
                </div>
                <p v-else class="awards-empty">获奖资料待补充</p>
                <details class="event-sources"><summary>日期与资料来源</summary>
                  <p>{{ event.dateBasis === 'record' ? '等级分记录日期' : '日期' }}：{{ formatEventDate(event) }}</p>
                  <ul><li v-for="(source, index) in event.sources" :key="index"><a v-if="source.url" :href="safeSourceUrl(source.url)" target="_blank" rel="noopener noreferrer">{{ source.label }}</a><span v-else>{{ source.label }}</span></li></ul>
                </details>
              </article>
            </li>
          </ol>
        </section>
      </div>
      <p class="catalog-note">日期依据赛事资料及等级分历史记录核对。跨日赛事合并展示，尚不能确定日期的条目保留在对应年份。</p>
    </template>
  </div>
</template>

<script setup>
import { ref, shallowRef, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { loadEventCatalog, formatEventDate, safeSourceUrl, groupTimeline, eventAwardGroups } from '../data/events.js'
const route = useRoute()
const router = useRouter()
const catalog = shallowRef(null)
const loading = ref(true), error = ref(false), search = ref(''), year = ref('')
let controller
const selectedEventId = computed(() => typeof route.query.event === 'string' ? route.query.event : '')
const series = computed({ get: () => typeof route.query.series === 'string' ? route.query.series : '', set: value => router.replace({ path: '/events', query: value ? { series: value } : {} }) })
watch(() => route.query.series, () => { year.value = ''; search.value = '' })
const seriesNames = computed(() => [...new Set((catalog.value?.events || []).map(event => event.series).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN')))
const years = computed(() => [...new Set((catalog.value?.events || []).map(event => event.date.slice(0, 4)))].sort().reverse())
const visibleEvents = computed(() => (catalog.value?.events || []).filter(event => selectedEventId.value
  ? catalog.value.byId.get(selectedEventId.value)?.id === event.id
  : (!year.value || event.date.startsWith(year.value)) && (!series.value || event.series === series.value) && [event.title, ...event.awardTitles].join(' ').toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase())))
const groups = computed(() => groupTimeline(visibleEvents.value))
const shortDate = event => {
  if (event.date.length < 10) return event.date.length === 7 ? `${event.date.slice(5)}月` : '日期待补'
  const start = event.date.slice(5).replace('-', '.')
  return event.endDate && event.endDate !== event.date ? `${start}—${event.endDate.slice(5).replace('-', '.')}` : start
}
async function load() {
  controller?.abort()
  const current = new AbortController(); controller = current
  loading.value = true; error.value = false
  try { catalog.value = await loadEventCatalog(current.signal) }
  catch { if (!current.signal.aborted) error.value = true }
  finally { if (!current.signal.aborted) loading.value = false }
}
onMounted(() => { window.scrollTo({ top: 0, behavior: 'instant' }); load() })
onBeforeUnmount(() => controller?.abort())
</script>

<style scoped>
.events-page { max-width: 980px; margin: 0 auto; padding: 20px 24px 40px; }
.events-heading { margin-bottom: 32px; }
.eyebrow { color: var(--el-color-primary); font-size: 11px; font-weight: 700; letter-spacing: 2px; }
h1 { font-size: clamp(30px, 4vw, 42px); letter-spacing: -1px; margin: 12px 0 16px; }
.intro { font-size: 19px; margin: 0 0 10px; color: var(--el-text-color-regular); }
.description { color: var(--el-text-color-secondary); font-size: 14px; line-height: 1.8; }
.filters { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 230px) 120px; gap: 16px; padding: 20px; border: 1px solid var(--el-border-color-lighter); background: var(--el-bg-color); border-radius: 14px; }
label, .year-filter { display: grid; gap: 8px; font-size: 13px; color: var(--el-text-color-regular); }
input, select, button { min-width: 0; font: inherit; padding: 10px 12px; border: 1px solid var(--el-border-color); border-radius: 8px; color: var(--el-text-color-primary); background: var(--el-bg-color); }
button, summary { cursor: pointer; }
input:focus-visible, select:focus-visible, button:focus-visible, a:focus-visible, summary:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 3px; }
.timeline-summary { display: flex; justify-content: space-between; gap: 12px; margin: 24px 0 32px; font-size: 12px; color: var(--el-text-color-secondary); }
.year-section { margin-bottom: 38px; }
.year-heading { display: flex; gap: 16px; align-items: baseline; margin-bottom: 22px; }
.year-heading h2 { margin: 0; font-size: 30px; letter-spacing: -1px; font-variant-numeric: tabular-nums; }
.year-heading > span { color: var(--el-text-color-secondary); font-size: 12px; }
.timeline-list { position: relative; list-style: none; padding: 0; margin: 0; }
.timeline-list::before { content: ''; position: absolute; top: 28px; bottom: 28px; left: 125px; width: 1px; background: var(--el-border-color); }
.timeline-item { display: grid; grid-template-columns: 104px minmax(0, 1fr); column-gap: 44px; position: relative; margin-bottom: 16px; }
.timeline-item::before { content: ''; position: absolute; left: 120px; top: 27px; width: 9px; height: 9px; border-radius: 50%; background: var(--el-color-primary); box-shadow: 0 0 0 5px var(--el-bg-color-page); }
.date-column { padding-top: 23px; text-align: right; font-size: 13px; color: var(--el-text-color-primary); font-variant-numeric: tabular-nums; }
.date-column > span { display: block; color: var(--el-text-color-secondary); margin-top: 6px; font-size: 11px; }
.event-card { padding: 21px 24px; border: 1px solid var(--el-border-color-lighter); border-radius: 14px; background: var(--el-bg-color); overflow-wrap: anywhere; box-shadow: 0 3px 12px rgb(0 0 0 / 2%); }
.event-topline { display: flex; gap: 12px; justify-content: space-between; flex-wrap: wrap; font-size: 11px; color: var(--el-text-color-secondary); }
.event-topline > span:first-child { color: var(--el-color-primary); }
h3 { font-size: 18px; line-height: 1.6; margin: 10px 0 12px; }
.event-awards { margin: 18px 0; }
.awards-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
.awards-heading h4 { margin: 0; font-size: 12px; font-weight: 600; color: var(--el-text-color-regular); }
.awards-heading > span, .awards-empty { font-size: 11px; color: var(--el-text-color-secondary); }
.award-groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: 12px; }
.award-division { min-width: 0; padding: 12px 14px; background: var(--el-fill-color-light); border-radius: 8px; }
.award-division h5 { font-size: 12px; font-weight: 600; margin: 0 0 9px; padding-bottom: 8px; border-bottom: 1px solid var(--el-border-color-lighter); }
.award-division dl { margin: 0; }
.award-row { display: grid; grid-template-columns: 38px minmax(0, 1fr); column-gap: 10px; align-items: baseline; padding: 4px 0; font-size: 13px; line-height: 1.7; }
.award-row dt { position: relative; color: var(--el-text-color-secondary); font-size: 11px; }
.award-row dt.champion, .award-row dt.runner_up, .award-row dt.third_place { color: var(--el-text-color-regular); font-weight: 600; }
.award-row dt::before { content: ''; display: inline-block; width: 3px; height: 10px; border-radius: 2px; margin-right: 6px; background: var(--el-border-color); vertical-align: -1px; }
.award-row dt.champion::before { background: #c9a248; }
.award-row dt.runner_up::before { background: #9daec0; }
.award-row dt.third_place::before { background: #ba8462; }
.award-row dd { display: flex; flex-wrap: wrap; gap: 3px 12px; margin: 0; min-width: 0; }
.award-row dd a { color: var(--el-text-color-primary); text-underline-offset: 3px; }
.award-row dd a:hover { color: var(--el-color-primary); }
.awards-empty { margin: 16px 0; }
.event-sources { font-size: 12px; color: var(--el-text-color-secondary); line-height: 1.8; }
.event-sources summary { width: fit-content; }
.event-sources p { margin-bottom: 4px; }
.event-sources ul { margin: 0; padding-left: 16px; }
a { color: var(--el-color-primary); text-decoration: none; }
a:hover { text-decoration: underline; }
.status { padding: 40px 16px; text-align: center; color: var(--el-text-color-secondary); }
.selection-bar { display: flex; gap: 16px; flex-wrap: wrap; font-size: 14px; }
.catalog-note { font-size: 12px; color: var(--el-text-color-secondary); line-height: 1.8; padding-top: 16px; border-top: 1px solid var(--el-border-color-lighter); }
@media (max-width: 600px) {
  .events-page { padding: 12px 16px 24px; }
  .filters { grid-template-columns: minmax(0, 1fr) 100px; gap: 10px; padding: 14px; }
  .search-field { grid-column: 1 / -1; }
  .timeline-item { grid-template-columns: minmax(0, 1fr); padding-left: 23px; gap: 10px; }
  .timeline-list::before { left: 4px; top: 10px; bottom: 20px; }
  .timeline-item::before { left: 0; top: 8px; width: 9px; height: 9px; }
  .date-column { padding: 0; text-align: left; display: flex; align-items: baseline; gap: 8px; }
  .date-column > span { margin: 0; }
  .event-card { padding: 17px; }
  h3 { font-size: 16px; }
  .event-topline { font-size: 10px; gap: 8px; }
  .timeline-summary { font-size: 11px; }
}
</style>
