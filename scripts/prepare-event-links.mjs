// Read an existing local snapshot; never writes the database or promotes
// candidates to confirmed links. Dates are candidates, not match evidence.
import { readFile, writeFile } from 'node:fs/promises'
import { validateEventCatalog, AWARD_LABELS } from '../src/data/events.js'

const [snapshotFile, outputFile] = process.argv.slice(2)
if (!snapshotFile || !outputFile || snapshotFile === outputFile) {
  throw new Error('用法：node scripts/prepare-event-links.mjs <本地快照.json> <待核对报告.json>（两个路径必须不同）')
}
const snapshot = JSON.parse(await readFile(snapshotFile, 'utf8'))
if (!Array.isArray(snapshot.players) || !Array.isArray(snapshot.elo_history)) throw new Error('快照需包含 players 和 elo_history')
const catalog = validateEventCatalog(JSON.parse(await readFile(new URL('../public/data/events.json', import.meta.url), 'utf8')))
const unknownTitles = new Set()
const review = []
for (const player of snapshot.players) {
  for (const [kind, label] of Object.entries(AWARD_LABELS)) {
    for (const title of player.achievements?.[kind] || []) {
      const event = catalog.byAwardTitle.get(title)
      if (!event) { unknownTitles.add(title); continue }
      const candidates = snapshot.elo_history.filter(row => row.player_id === player.id && row.date?.startsWith(event.date.slice(0, 4)))
      review.push({ eventId: event.id, title, award: label, playerId: player.id, playerName: player.name,
        candidates: candidates.map(row => ({ historyId: row.id, date: row.date, elo: row.new_elo })),
        confirmedHistoryId: null, source: null })
    }
  }
}
await writeFile(outputFile, JSON.stringify({
  note: '候选日期仅按同年筛选，不证明参赛关系；单一候选也必须核对。跨年结算可在原始历史中另行查找。核实后维护 data-source/event-decisions.json，再运行 npm run data:events 生成发布文件；不要手改 public/data/events.json。',
  unknownTitles: [...unknownTitles], review
}, null, 2) + '\n')
console.log(`已生成待核对报告：${review.length} 项荣誉，${unknownTitles.size} 个未收录名称。未写入数据库或关联文件。`)
