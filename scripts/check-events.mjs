import { readFile } from 'node:fs/promises'
import { validateEventCatalog } from '../src/data/events.js'

const data = validateEventCatalog(JSON.parse(await readFile(new URL('../public/data/events.json', import.meta.url), 'utf8')))
if (process.argv[2]) {
  const snapshot = JSON.parse(await readFile(process.argv[2], 'utf8'))
  const players = new Map(snapshot.players.map(row => [row.id, row]))
  const history = new Map(snapshot.elo_history.map(row => [row.id, row]))
  for (const link of [...data.ratingLinks, ...(data.exchangeRatings || [])]) {
    const row = history.get(link.historyId)
    if (!players.has(link.playerId) || row?.player_id !== link.playerId || row?.date !== link.date) {
      throw new Error(`关联与快照不符：${link.eventId} / ${link.playerId} / ${link.historyId}`)
    }
  }
  const titles = new Set(snapshot.players.flatMap(row => Object.values(row.achievements || {}).flat()))
  const missing = [...titles].filter(title => !data.byAwardTitle.has(title))
  if (missing.length) throw new Error(`未收录的荣誉赛事：${missing.join('；')}`)
  console.log(`快照核对通过：全部 ${titles.size} 个荣誉赛事名称已收录，关联记录有效。`)
}
console.log(`赛事资料检查通过：${data.events.length} 个条目，${data.ratingLinks.length} 条等级分关联，${data.exchangeRatings?.length || 0} 个交流记分点。`)
