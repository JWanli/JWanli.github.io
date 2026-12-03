<template>
  <div class="events-page">
    <header class="events-heading">
      <h1>赛事时间轴</h1>
      <p>历届赛事与获奖记录</p>
    </header>
    <p v-if="loading" class="status" role="status">正在加载赛事资料…</p>
    <div v-else-if="error" class="status" role="alert">
      <p>赛事资料加载失败，请稍后重试。</p>
      <button type="button" @click="load">重试加载</button>
    </div>
    <template v-else>
      <div v-if="selectedEventId" class="selection-bar">
        <RouterLink to="/events">← 返回赛事时间轴</RouterLink>
      </div>
      <template v-else>
        <form class="filters" :class="{ 'with-levels': levelOptions.length }" role="search" @submit.prevent>
          <label>搜索赛事<input v-model="search" type="search" placeholder="赛事名称、组别" @input="year = ''; expandedEventId = ''" /></label>
          <div class="series-field"><label for="events-series">赛事系列</label><select id="events-series" v-model="series"><option value="">全部系列</option><option v-for="item in seriesNames" :key="item" :value="item">{{ item }}</option></select></div>
          <div v-if="levelOptions.length" class="series-field"><label for="events-level">赛事级别</label><select id="events-level" v-model="level" @change="year = ''; expandedEventId = ''"><option value="">全部级别</option><option v-for="item in levelOptions" :key="item.id" :value="item.id">{{ item.label }}</option></select></div>
        </form>
        <nav class="year-tabs" aria-label="赛事年份">
          <button v-for="item in years" :key="item" type="button" :aria-label="`${item}年`" :aria-pressed="year === item" :class="{ active: year === item }" @click="selectYear(item)">{{ item }}</button>
          <button type="button" aria-label="全部年份" :aria-pressed="!year" :class="{ active: !year }" @click="selectYear('')">全部</button>
        </nav>
      </template>
      <div class="timeline-summary"><span role="status">{{ visibleEvents.length }} 届赛事</span><span>点击赛事查看详情</span></div>
      <div v-if="!visibleEvents.length" class="status">
        <p>{{ selectedEventId ? '未找到这项赛事资料。' : '没有符合条件的赛事。' }}</p>
        <button v-if="!selectedEventId" type="button" @click="search = ''; year = ''; level = ''; series = ''">清除筛选</button>
      </div>
      <div v-else class="timeline">
        <section v-for="group in groups" :key="group.year" class="year-section" :aria-labelledby="`year-${group.year}`">
          <header class="year-heading"><h2 :id="`year-${group.year}`">{{ group.year }}</h2><span>{{ group.events.length }} 届</span></header>
          <ol class="timeline-list">
            <li v-for="event in group.events" :key="event.id" class="timeline-item">
              <div class="date-column"><time :datetime="event.date">{{ shortDate(event) }}</time></div>
              <article class="event-card" :class="{ expanded: expandedEventId === event.id }">
                <h3>
                  <button type="button" class="event-toggle" :aria-expanded="expandedEventId === event.id" :aria-controls="`details-${event.id}`" :aria-label="`${expandedEventId === event.id ? '收起' : '展开'}${event.title}的详情`" @click="toggleEvent(event.id)">
                    <span class="event-label">
                      <span class="event-title">{{ event.title.replace(/^\d{4}年·/, '') }}<span v-for="badge in eventLevelBadges(event, catalog)" :key="badge.key" class="level-badge" :class="`tone-${badge.tone}`">{{ badge.text }}</span></span>
                      <span class="event-meta"><span>{{ awardeeCount(event) ? `${awardeeCount(event)} 位获奖选手` : '获奖资料待补充' }}</span><span v-if="divisions(event).length" class="division-label">{{ divisions(event).join(' / ') }}</span></span>
                    </span>
                    <svg class="chevron" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m6 8 4 4 4-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
                  </button>
                </h3>
                <div v-show="expandedEventId === event.id" :id="`details-${event.id}`" class="event-detail">
                  <div class="detail-heading">
                    <div class="detail-tabs" role="tablist" aria-label="赛事详情" @keydown="onDetailTabKey($event, event.id)">
                      <button :id="`awards-tab-${event.id}`" type="button" role="tab" :aria-selected="detailTab === 'awards'" :aria-controls="`awards-panel-${event.id}`" :tabindex="detailTab === 'awards' ? 0 : -1" @click="detailTab = 'awards'">获奖记录</button>
                      <button :id="`participants-tab-${event.id}`" type="button" role="tab" :aria-selected="detailTab === 'participants'" :aria-controls="`participants-panel-${event.id}`" :tabindex="detailTab === 'participants' ? 0 : -1" @click="detailTab = 'participants'">参赛名单<span>{{ event.participants?.length || 0 }}</span></button>
                    </div>
                    <RouterLink v-if="event.series" :to="{ path: '/events', query: { series: event.series } }" class="series-link">查看系列 →</RouterLink>
                  </div>
                  <p v-if="event.summary" class="event-description">{{ event.summary }}</p>
                  <div v-show="detailTab === 'awards'" :id="`awards-panel-${event.id}`" role="tabpanel" :aria-labelledby="`awards-tab-${event.id}`">
                  <p v-if="event.awards?.length" class="award-count">{{ event.awards.length }} 项已收录荣誉</p>
                  <div v-if="event.awards?.length" class="award-groups">
                    <section v-for="awardGroup in eventAwardGroups(event)" :key="awardGroup.title" class="award-division" :aria-label="awardGroup.division ? `${awardGroup.division}获奖` : '赛事获奖'">
                      <h5 v-if="awardGroup.division">{{ awardGroup.division }}</h5>
                      <dl>
                        <div v-for="row in awardGroup.placements" :key="row.kind" class="award-row">
                          <dt :class="row.kind">{{ row.label }}</dt>
                          <dd><RouterLink v-for="player in row.players" :key="player.playerId" :to="`/profile/${player.playerId}`">{{ player.name }}</RouterLink></dd>
                        </div>
                      </dl>
                    </section>
                  </div>
                  <p v-else class="awards-empty">获奖资料待补充</p>
                  </div>
                  <div v-show="detailTab === 'participants'" :id="`participants-panel-${event.id}`" role="tabpanel" :aria-labelledby="`participants-tab-${event.id}`">
                    <EventParticipants v-if="expandedEventId === event.id && detailTab === 'participants'" :participants="event.participants || []" />
                  </div>
                </div>
              </article>
            </li>
          </ol>
        </section>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, shallowRef, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { loadEventCatalog, groupTimeline, eventAwardGroups, eventLevelBadges } from '../data/events.js'
import EventParticipants from '../components/EventParticipants.vue'
const route = useRoute()
const router = useRouter()
const catalog = shallowRef(null)
const loading = ref(true), error = ref(false), search = ref(''), year = ref(''), expandedEventId = ref('')
const level = ref(''), detailTab = ref('awards')
let controller
let initialized = false
const selectedEventId = computed(() => typeof route.query.event === 'string' ? route.query.event : '')
const series = computed({ get: () => typeof route.query.series === 'string' ? route.query.series : '', set: value => router.replace({ path: '/events', query: value ? { series: value } : {} }) })
const seriesNames = computed(() => [...new Set((catalog.value?.events || []).map(event => event.series).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN')))
const levelOptions = computed(() => {
  const used = new Set((catalog.value?.events || []).flatMap(event => eventLevelBadges(event, catalog.value).map(badge => badge.id)))
  return (catalog.value?.levels || []).filter(item => used.has(item.id)).sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'zh-CN'))
})
const matchingEvents = computed(() => (catalog.value?.events || []).filter(event =>
  (!series.value || event.series === series.value) && (!level.value || eventLevelBadges(event, catalog.value).some(badge => badge.id === level.value)) && [event.title, ...event.awardTitles].join(' ').toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase())))
const years = computed(() => [...new Set(matchingEvents.value.map(event => event.date.slice(0, 4)))].sort().reverse())
const visibleEvents = computed(() => selectedEventId.value
  ? (catalog.value?.events || []).filter(event => catalog.value.byId.get(selectedEventId.value)?.id === event.id)
  : matchingEvents.value.filter(event => !year.value || event.date.startsWith(year.value)))
const groups = computed(() => groupTimeline(visibleEvents.value))
watch(() => route.query.series, () => { year.value = ''; level.value = ''; search.value = ''; expandedEventId.value = '' })
watch(expandedEventId, () => { detailTab.value = 'awards' })
watch(selectedEventId, id => {
  expandedEventId.value = catalog.value?.byId.get(id)?.id || ''
  if (!id) { search.value = ''; level.value = ''; year.value = series.value ? '' : years.value[0] || '' }
})
async function onDetailTabKey(keyEvent, eventId) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(keyEvent.key)) return
  keyEvent.preventDefault()
  detailTab.value = keyEvent.key === 'Home' ? 'awards' : keyEvent.key === 'End' ? 'participants' : detailTab.value === 'awards' ? 'participants' : 'awards'
  await nextTick()
  document.getElementById(`${detailTab.value}-tab-${eventId}`)?.focus()
}
const selectYear = value => { year.value = value; expandedEventId.value = '' }
const toggleEvent = id => { expandedEventId.value = expandedEventId.value === id ? '' : id }
const awardeeCount = event => new Set((event.awards || []).map(award => award.playerId)).size
const divisions = event => event.awardTitles.filter(title => title.startsWith(`${event.title}·`)).map(title => title.slice(event.title.length + 1))
const shortDate = event => {
  if (event.date.length < 10) return event.date.length === 7 ? `${event.date.slice(5)}月` : '日期待补'
  const start = event.date.slice(5).replace('-', '.')
  if (!event.endDate || event.endDate === event.date) return start
  const end = event.endDate.slice(0, 7) === event.date.slice(0, 7) ? event.endDate.slice(8) : event.endDate.slice(5).replace('-', '.')
  return `${start}–${end}`
}
async function load() {
  controller?.abort()
  const current = new AbortController(); controller = current
  loading.value = true; error.value = false
  try {
    catalog.value = await loadEventCatalog(current.signal)
    if (!initialized) {
      year.value = series.value || selectedEventId.value ? '' : years.value[0] || ''
      initialized = true
    }
    expandedEventId.value = catalog.value.byId.get(selectedEventId.value)?.id || ''
  } catch { if (!current.signal.aborted) error.value = true }
  finally { if (!current.signal.aborted) loading.value = false }
}
onMounted(() => { window.scrollTo({ top: 0, behavior: 'instant' }); load() })
onBeforeUnmount(() => controller?.abort())
</script>

<style scoped>
.events-page { max-width: 980px; margin: 0 auto; padding: 8px 24px 24px; }
.events-heading { display: flex; align-items: baseline; gap: 16px; flex-wrap: wrap; margin-bottom: 22px; }
h1 { font-size: 30px; letter-spacing: -.7px; line-height: 1.3; margin: 0; }
.events-heading p { margin: 0; font-size: 13px; color: var(--el-text-color-secondary); }
.filters { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 240px); gap: 16px; padding: 12px 14px; border: 1px solid var(--el-border-color-lighter); background: var(--el-bg-color); border-radius: 12px; }
.filters.with-levels { grid-template-columns: minmax(0, 1fr) minmax(0, 220px) 140px; }
.filters > label, .series-field { display: grid; gap: 6px; font-size: 11px; color: var(--el-text-color-secondary); }
input, select, button { min-width: 0; font: inherit; border: 1px solid var(--el-border-color); border-radius: 7px; color: var(--el-text-color-primary); background: var(--el-bg-color); }
input, select { width: 100%; box-sizing: border-box; padding: 8px 10px; font-size: 13px; }
button { padding: 8px 12px; cursor: pointer; }
input:focus-visible, select:focus-visible, button:focus-visible, a:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 3px; }
.year-tabs { display: flex; flex-wrap: wrap; gap: 6px; padding: 16px 0 0; }
.year-tabs button { font-size: 12px; padding: 6px 12px; border-color: transparent; background: transparent; color: var(--el-text-color-secondary); font-variant-numeric: tabular-nums; }
.year-tabs button:hover { background: var(--el-fill-color); color: var(--el-text-color-primary); }
.year-tabs button.active { background: var(--el-color-primary-light-9); color: var(--el-color-primary); font-weight: 600; }
.timeline-summary { display: flex; justify-content: space-between; gap: 12px; margin: 16px 0 20px; font-size: 11px; color: var(--el-text-color-secondary); }
.year-section { margin-bottom: 24px; }
.year-heading { display: flex; gap: 10px; align-items: baseline; margin-bottom: 12px; }
.year-heading h2 { margin: 0; font-size: 22px; letter-spacing: -.5px; font-variant-numeric: tabular-nums; }
.year-heading > span { color: var(--el-text-color-secondary); font-size: 11px; }
.timeline-list { position: relative; list-style: none; padding: 0; margin: 0; }
.timeline-list::before { content: ''; position: absolute; top: 28px; bottom: 28px; left: 94px; width: 1px; background: var(--el-border-color); }
.timeline-item { display: grid; grid-template-columns: 78px minmax(0, 1fr); column-gap: 34px; position: relative; margin-bottom: 8px; }
.timeline-item::before { content: ''; position: absolute; left: 91px; top: 28px; width: 7px; height: 7px; border-radius: 50%; background: var(--el-color-primary); box-shadow: 0 0 0 4px var(--el-bg-color-page); }
.date-column { padding-top: 24px; text-align: right; font-size: 12px; color: var(--el-text-color-secondary); font-variant-numeric: tabular-nums; }
.event-card { min-width: 0; border: 1px solid var(--el-border-color-lighter); border-radius: 10px; background: var(--el-bg-color); overflow-wrap: anywhere; transition: border-color .15s; }
.event-card:hover, .event-card.expanded { border-color: var(--el-color-primary-light-7); }
h3 { margin: 0; font-size: 15px; font-weight: 600; }
.event-toggle { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 66px; padding: 11px 16px; text-align: left; border: 0; border-radius: 10px; background: transparent; }
.event-label { display: grid; gap: 4px; flex: 1; min-width: 0; }
.event-title { line-height: 1.5; }
.level-badge { display: inline-block; margin-left: 7px; padding: 1px 6px; border-radius: 4px; font-size: 10px; font-weight: 500; vertical-align: 1px; }
.tone-blue { color: var(--el-color-primary); background: var(--el-color-primary-light-9); }
.tone-gray { color: var(--el-text-color-secondary); background: var(--el-fill-color); }
.tone-violet { color: #7c5bc0; background: #7c5bc015; }
.tone-amber { color: #a57a20; background: #a57a2015; }
.tone-teal { color: #258178; background: #25817815; }
:global(html.dark) .tone-violet { color: #b49be8; }
:global(html.dark) .tone-amber { color: #dfbc6e; }
:global(html.dark) .tone-teal { color: #7bc8bf; }
.event-meta { display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: 11px; line-height: 1.4; font-weight: 400; color: var(--el-text-color-secondary); }
.division-label { border-left: 1px solid var(--el-border-color); padding-left: 10px; }
.chevron { width: 18px; height: 18px; flex: 0 0 auto; color: var(--el-text-color-placeholder); transition: transform .15s; }
.expanded .chevron { transform: rotate(180deg); color: var(--el-color-primary); }
.event-detail { padding: 12px 16px 14px; border-top: 1px solid var(--el-border-color-lighter); }
.detail-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; font-size: 11px; }
.detail-tabs { display: flex; gap: 4px; }
.detail-tabs button { border: 0; padding: 6px 8px; font-size: 12px; color: var(--el-text-color-secondary); background: transparent; }
.detail-tabs button[aria-selected='true'] { color: var(--el-color-primary); background: var(--el-color-primary-light-9); }
.detail-tabs button span { font-size: 10px; margin-left: 4px; }
.series-link { white-space: nowrap; }
.award-count { font-size: 11px; color: var(--el-text-color-secondary); margin: 0 0 10px; }
.award-groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: 16px; }
.award-division { min-width: 0; }
.award-division h5 { font-size: 11px; font-weight: 600; margin: 0 0 6px; color: var(--el-color-primary); }
.award-division dl { margin: 0; }
.award-row { display: grid; grid-template-columns: 38px minmax(0, 1fr); column-gap: 10px; align-items: baseline; padding: 3px 0; font-size: 13px; line-height: 1.7; }
.award-row dt { color: var(--el-text-color-secondary); font-size: 11px; }
.award-row dt.champion, .award-row dt.runner_up, .award-row dt.third_place { color: var(--el-text-color-regular); font-weight: 600; }
.award-row dt::before { content: ''; display: inline-block; width: 3px; height: 10px; border-radius: 2px; margin-right: 6px; background: var(--el-border-color); vertical-align: -1px; }
.award-row dt.champion::before { background: #c9a248; }
.award-row dt.runner_up::before { background: #9daec0; }
.award-row dt.third_place::before { background: #ba8462; }
.award-row dd { display: flex; flex-wrap: wrap; gap: 3px 12px; margin: 0; min-width: 0; }
.award-row dd a { text-underline-offset: 3px; }
.awards-empty, .event-description { font-size: 12px; color: var(--el-text-color-secondary); line-height: 1.7; margin: 8px 0 0; }
a { color: var(--el-color-primary); text-decoration: none; }
a:hover { text-decoration: underline; }
.status { padding: 32px 16px; text-align: center; color: var(--el-text-color-secondary); }
.selection-bar { margin: 4px 0 18px; font-size: 12px; }
@media (max-width: 600px) {
  .events-page { padding: 4px 16px 16px; }
  .events-heading { gap: 6px; margin-bottom: 16px; }
  h1 { width: 100%; font-size: 26px; }
  .events-heading p { font-size: 12px; }
  .filters { grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 10px; padding: 10px; }
  .filters.with-levels { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .filters.with-levels > label { grid-column: 1 / -1; }
  .year-tabs { gap: 4px; padding-top: 12px; }
  .year-tabs button { padding: 6px 10px; }
  .timeline-summary { margin: 12px 0 16px; font-size: 10px; }
  .timeline-item { grid-template-columns: 55px minmax(0, 1fr); column-gap: 20px; margin-bottom: 7px; }
  .timeline-list::before { left: 64px; }
  .timeline-item::before { left: 61px; }
  .date-column { font-size: 10px; padding-top: 25px; }
  h3 { font-size: 13px; }
  .event-toggle { gap: 6px; padding: 10px 12px; min-height: 66px; }
  .event-meta { font-size: 10px; gap: 4px 6px; }
  .division-label { padding-left: 6px; }
  .chevron { width: 16px; height: 16px; }
  .event-detail { padding: 10px 12px 12px; }
  .detail-heading { gap: 6px; }
  .detail-tabs button { font-size: 11px; padding: 5px 6px; }
  .series-link { font-size: 10px; }
  .award-groups { gap: 12px; }
  .award-row { font-size: 12px; grid-template-columns: 36px minmax(0, 1fr); gap: 5px; }
}
@media (prefers-reduced-motion: reduce) {
  .event-card, .chevron { transition: none; }
}
</style>
