<template>
  <svg class="app-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <path v-for="(path, index) in paths[name]" :key="index" :d="path" />
  </svg>
</template>

<script setup>
defineProps({ name: { type: String, required: true } })
const paths = {
  trophy: ['M8 3h8v6a4 4 0 0 1-8 0V3Z', 'M8 5H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4', 'M12 13v5m-4 3v-3h8v3H8Z'],
  chart: ['M4 4v16h16', 'm7 14 4-4 4 2 5-7'],
  ranking: ['M4 20V10h5v10m1 0V4h5v16m1 0v-7h4v7', 'M3 20h18'],
  book: ['M12 5v15', 'M12 5C9 3 6 3 3 4v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1Z'],
  formula: ['M19 4H7l7 8-7 8h12'],
  calendar: ['M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z', 'M7 3v4m10-4v4M3 11h18M7 15h2m6 0h2m-10 3h2'],
  location: ['M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z', 'M14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0'],
  activity: ['M3 12h4l3-7 4 14 3-7h4'],
  medal: ['M17 9a5 5 0 1 1-10 0 5 5 0 0 1 10 0', 'm8 13-1 8 5-3 5 3-1-8'],
  document: ['M14 3H5v18h14V8l-5-5Z', 'M14 3v5h5M8 12h8m-8 4h5'],
  sun: ['M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0', 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5'],
  moon: ['M20 14A8.5 8.5 0 0 1 10 4a8.5 8.5 0 1 0 10 10Z'],
  chevron: ['m9 5 7 7-7 7']
}
</script>

<style scoped>
.app-icon { width: 1.25em; height: 1.25em; flex: 0 0 auto; vertical-align: -.2em; }
</style>
