<template>
  <section class="rating-events" aria-label="所选等级分记录">
    <div class="event-heading">
      <h3>赛事与获奖</h3>
      <RouterLink to="/events">查看赛事资料 →</RouterLink>
    </div>
    <label for="rating-point">选择等级分记录</label>
    <select id="rating-point" :value="selectedIndex" @change="$emit('select', Number($event.target.value))">
      <option v-for="(record, index) in points" :key="record.historyId" :value="index">
        {{ record.date }} · {{ record.elo }} 分
      </option>
    </select>
    <p class="hint">悬停或点按曲线，也可在这里选择日期查看。</p>
    <p v-if="status === 'loading'" role="status">正在加载赛事资料…</p>
    <div v-else-if="status === 'error'" role="alert">
      <p>赛事资料暂时加载失败，等级分曲线仍可查看。</p>
      <button class="retry" type="button" @click="$emit('retry')">重试赛事资料</button>
    </div>
    <div v-else-if="point" aria-live="polite">
      <p class="point-summary">{{ point.date }} · 等级分 {{ point.elo }}</p>
      <p v-if="!point.events.length" class="hint">这条等级分记录对应的赛事尚待核对。</p>
      <ul v-else class="event-list">
        <li v-for="entry in point.events" :key="entry.event.id">
          <RouterLink :to="{ path: '/events', query: { event: entry.event.id } }">{{ entry.event.title }}</RouterLink>
          <p>赛事日期：{{ formatEventDate(entry.event) }}</p>
          <p class="award">{{ entry.awards.length ? `获奖：${[...new Set(entry.awards.map(a => a.label))].join('、')}` : '暂无已收录获奖信息' }}</p>
          <p class="hint">关联依据：<a v-if="entry.source.url" :href="safeSourceUrl(entry.source.url)" target="_blank" rel="noopener noreferrer">{{ entry.source.label }}</a><span v-else>{{ entry.source.label }}</span></p>
        </li>
      </ul>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { formatEventDate, safeSourceUrl } from '../data/events.js'
const props = defineProps({ points: { type: Array, required: true }, selectedIndex: Number, status: String })
defineEmits(['select', 'retry'])
const point = computed(() => props.points[props.selectedIndex])
</script>

<style scoped>
.rating-events { margin-top: 16px; border-top: 1px solid var(--el-border-color-lighter); padding-top: 16px; font-size: 14px; line-height: 1.7; overflow-wrap: anywhere; }
.event-heading { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
h3, p { margin: 0 0 8px; }
h3 { font-size: 16px; }
a { color: var(--el-color-primary); text-decoration: none; }
a:hover { text-decoration: underline; }
label { display: block; margin-bottom: 6px; }
select { width: 100%; padding: 9px 10px; color: var(--el-text-color-primary); background: var(--el-bg-color); border: 1px solid var(--el-border-color); border-radius: 8px; font: inherit; }
.hint { color: var(--el-text-color-secondary); font-size: 13px; margin-top: 8px; }
.point-summary { margin-top: 12px; font-weight: 600; }
.event-list { list-style: none; padding: 0; margin: 12px 0 0; }
.event-list li { padding: 12px; margin-top: 8px; border: 1px solid var(--el-border-color-lighter); border-radius: 10px; background: var(--el-fill-color-lighter); }
.award { color: var(--el-color-primary); }
.retry { padding: 8px 12px; background: var(--el-bg-color); border: 1px solid var(--el-border-color); color: var(--el-color-primary); border-radius: 8px; cursor: pointer; }
select:focus-visible, a:focus-visible, button:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 3px; }
</style>
