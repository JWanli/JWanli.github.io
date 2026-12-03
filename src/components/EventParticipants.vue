<template>
  <div class="participants">
    <div class="roster-summary"><span>已收录 {{ participants.length }} 人</span><span v-if="pendingCount" class="pending-total">{{ pendingCount }} 人待核对</span></div>
    <p class="roster-note">名单按现有记录整理，可能不完整。</p>
    <ul v-if="participants.length" class="roster-list" aria-label="已收录参赛选手">
      <li v-for="person in visiblePeople" :key="person.playerId">
        <RouterLink :to="`/profile/${person.playerId}`">{{ person.name }}<small v-if="duplicateNames.has(person.name)">{{ person.region || `选手 ${person.playerId}` }}</small></RouterLink>
        <span v-if="person.status === 'inferred'" class="pending-badge" title="仅有同日记分关联，参赛情况待核对">待核对</span>
      </li>
    </ul>
    <p v-else class="roster-note">参赛资料待补充</p>
    <nav v-if="pageCount > 1" class="roster-pagination" aria-label="参赛名单分页">
      <button type="button" :disabled="page === 1" @click="page--">上一页</button>
      <span role="status">{{ page }} / {{ pageCount }}</span>
      <button type="button" :disabled="page === pageCount" @click="page++">下一页</button>
    </nav>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
const props = defineProps({ participants: { type: Array, default: () => [] } })
const PAGE_SIZE = 12
const page = ref(1)
const pendingCount = computed(() => props.participants.filter(person => person.status === 'inferred').length)
const duplicateNames = computed(() => {
  const seen = new Set(), duplicates = new Set()
  for (const person of props.participants) { if (seen.has(person.name)) duplicates.add(person.name); seen.add(person.name) }
  return duplicates
})
const sortedPeople = computed(() => [...props.participants].sort((a, b) =>
  Number(a.status === 'inferred') - Number(b.status === 'inferred') || a.name.localeCompare(b.name, 'zh-CN') || a.playerId - b.playerId))
const pageCount = computed(() => Math.max(1, Math.ceil(sortedPeople.value.length / PAGE_SIZE)))
const visiblePeople = computed(() => sortedPeople.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE))
watch(() => props.participants, () => { page.value = 1 })
</script>

<style scoped>
.roster-summary { display: flex; justify-content: space-between; gap: 8px; font-size: 11px; color: var(--el-text-color-regular); }
.pending-total { color: var(--el-text-color-secondary); }
.roster-note { margin: 6px 0 12px; color: var(--el-text-color-secondary); font-size: 11px; line-height: 1.6; }
.roster-list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.roster-list li { display: flex; gap: 4px; align-items: center; justify-content: space-between; min-width: 0; padding: 6px 9px; border-radius: 6px; background: var(--el-fill-color-light); }
.roster-list a { min-width: 0; color: var(--el-color-primary); font-size: 12px; line-height: 1.6; text-decoration: none; overflow-wrap: anywhere; }
.roster-list a:hover { text-decoration: underline; text-underline-offset: 3px; }
.roster-list a small { display: block; color: var(--el-text-color-secondary); font-size: 9px; }
.pending-badge { flex: 0 0 auto; font-size: 9px; color: var(--el-text-color-secondary); border: 1px solid var(--el-border-color); border-radius: 3px; padding: 1px 3px; white-space: nowrap; }
.roster-pagination { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 12px; }
.roster-pagination span { color: var(--el-text-color-secondary); font-size: 11px; font-variant-numeric: tabular-nums; }
.roster-pagination button { font: inherit; font-size: 11px; padding: 6px 10px; color: var(--el-text-color-regular); background: var(--el-bg-color); border: 1px solid var(--el-border-color); border-radius: 6px; cursor: pointer; }
.roster-pagination button:disabled { cursor: default; opacity: .4; }
a:focus-visible, button:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
@media (max-width: 600px) {
  .roster-list { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .roster-list li { padding: 6px; }
  .roster-list a { font-size: 11px; }
}
</style>
