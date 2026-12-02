<template>
  <div class="events-page">
    <header class="events-heading">
      <p class="eyebrow">赛事资料</p>
      <h1>每一份荣誉，都有来处</h1>
      <p>整理已收录选手荣誉中的赛事与组别，逐步补充比赛日期和资料来源。</p>
    </header>
    <p v-if="loading" class="status" role="status">正在加载赛事资料…</p>
    <div v-else-if="error" class="status" role="alert">
      <p>赛事资料加载失败，请稍后重试。</p>
      <button type="button" @click="load">重试加载</button>
    </div>
    <template v-else>
      <div v-if="selectedEventId" class="selection-bar">
        <span>当前查看指定赛事</span>
        <RouterLink to="/events">查看全部赛事 →</RouterLink>
      </div>
      <form v-else class="filters" role="search" @submit.prevent>
        <label>搜索赛事<input v-model="search" type="search" placeholder="赛事名称、组别" /></label>
        <div class="year-filter"><label for="events-year">年份</label><select id="events-year" v-model="year"><option value="">全部年份</option><option v-for="item in years" :key="item" :value="item">{{ item }} 年</option></select></div>
      </form>
      <p class="catalog-note">日期精确到年或月的条目会保留原有精度。等级分记录仅在对应关系核实后关联赛事。</p>
      <p role="status" class="result-count">共 {{ visibleEvents.length }} 个赛事与组别条目</p>
      <div v-if="!visibleEvents.length" class="status">
        <p>{{ selectedEventId ? '未找到这项赛事资料。' : '没有符合条件的赛事。' }}</p>
        <button v-if="!selectedEventId" type="button" @click="search = ''; year = ''">清除筛选</button>
      </div>
      <div v-else class="event-grid">
        <article v-for="event in visibleEvents" :key="event.id" class="event-card">
          <div class="event-date"><span>{{ formatEventDate(event) }}</span><span v-if="event.date.length < 10" class="pending">日期待补充</span></div>
          <h2>{{ event.title }}</h2>
          <p v-if="event.summary">{{ event.summary }}</p>
          <p v-if="event.location">地点：{{ event.location }}</p>
          <ul class="sources" aria-label="资料来源">
            <li v-for="(source, index) in event.sources" :key="index">来源：<a v-if="source.url" :href="safeSourceUrl(source.url)" target="_blank" rel="noopener noreferrer">{{ source.label }}</a><span v-else>{{ source.label }}</span></li>
          </ul>
        </article>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, shallowRef, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import { loadEventCatalog, formatEventDate, safeSourceUrl } from '../data/events.js'

const route = useRoute()
const catalog = shallowRef(null)
const loading = ref(true), error = ref(false), search = ref(''), year = ref('')
let controller
const selectedEventId = computed(() => typeof route.query.event === 'string' ? route.query.event : '')
const years = computed(() => [...new Set((catalog.value?.events || []).map(event => event.date.slice(0, 4)))].sort().reverse())
const visibleEvents = computed(() => (catalog.value?.events || [])
  .filter(event => selectedEventId.value ? event.id === selectedEventId.value
    : (!year.value || event.date.startsWith(year.value)) && event.title.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase()))
  .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, 'zh-CN')))
async function load() {
  controller?.abort()
  const current = new AbortController()
  controller = current
  loading.value = true
  error.value = false
  try { catalog.value = await loadEventCatalog(current.signal) }
  catch { if (!current.signal.aborted) error.value = true }
  finally { if (!current.signal.aborted) loading.value = false }
}
onMounted(load)
onBeforeUnmount(() => controller?.abort())
</script>

<style scoped>
.events-page { max-width: 1040px; margin: 0 auto; padding: 20px; }
.events-heading { max-width: 720px; margin-bottom: 32px; }
.eyebrow { color: var(--el-color-primary); font-size: 14px; font-weight: 600; }
h1 { font-size: clamp(25px, 4vw, 36px); line-height: 1.4; margin: 8px 0 12px; }
.events-heading > p:last-child { color: var(--el-text-color-secondary); line-height: 1.8; }
.filters { display: grid; grid-template-columns: 1fr 170px; gap: 16px; }
label { display: grid; gap: 8px; font-size: 14px; color: var(--el-text-color-regular); }
.year-filter { display: grid; gap: 8px; }
input, select, button { min-width: 0; font: inherit; padding: 11px 12px; border: 1px solid var(--el-border-color); border-radius: 9px; color: var(--el-text-color-primary); background: var(--el-bg-color); }
button { cursor: pointer; }
input:focus-visible, select:focus-visible, button:focus-visible, a:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 3px; }
.catalog-note, .result-count { color: var(--el-text-color-secondary); font-size: 13px; line-height: 1.8; }
.catalog-note { margin: 20px 0 8px; }
.result-count { margin: 8px 0 20px; }
.event-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.event-card { padding: 22px; background: var(--el-bg-color); border: 1px solid var(--el-border-color-lighter); border-radius: 14px; overflow-wrap: anywhere; }
.event-date { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; color: var(--el-text-color-secondary); font-size: 12px; }
.pending { background: var(--el-fill-color); padding: 3px 8px; border-radius: 6px; }
h2 { font-size: 17px; line-height: 1.7; margin: 14px 0; }
.event-card > p { font-size: 14px; line-height: 1.7; }
.sources { list-style: none; padding: 0; margin: 0; color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.8; }
a { color: var(--el-color-primary); text-decoration: none; }
a:hover { text-decoration: underline; }
.status { padding: 40px 16px; text-align: center; color: var(--el-text-color-secondary); }
.selection-bar { display: flex; gap: 16px; flex-wrap: wrap; font-size: 14px; }
@media (max-width: 600px) { .event-grid { grid-template-columns: 1fr; } .filters { grid-template-columns: 1fr 110px; gap: 10px; } .events-page { padding: 12px; } }
</style>
