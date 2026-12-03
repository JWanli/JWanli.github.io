import { readFile } from 'node:fs/promises'
import { validateEventCatalog } from '../src/data/events.js'

const data = validateEventCatalog(JSON.parse(await readFile(new URL('../public/data/events.json', import.meta.url), 'utf8')))
if (process.argv[2]) {
  const snapshot = JSON.parse(await readFile(process.argv[2], 'utf8'))
  const players = new Map(snapshot.players.map(row => [row.id, row]))
  const history = new Map(snapshot.elo_history.map(row => [row.id, row]))
  const awardKeys = new Set()
  for (const event of data.events) {
    for (const person of event.participants || []) {
      if (players.get(person.playerId)?.name !== person.name) throw new Error(`参赛名单与快照不符：${event.id} / ${person.playerId}`)
      if (person.region !== undefined && person.region !== (players.get(person.playerId)?.region || '')) throw new Error(`参赛选手地区与快照不符：${event.id} / ${person.playerId}`)
    }
    for (const award of event.awards || []) {
      const player = players.get(award.playerId)
      if (player?.name !== award.name || !player?.achievements?.[award.kind]?.includes(award.title)) {
        throw new Error(`获奖名单与快照不符：${event.id} / ${award.playerId} / ${award.kind}`)
      }
      awardKeys.add(JSON.stringify([award.playerId, award.kind, award.title]))
    }
  }
  for (const player of snapshot.players) {
    for (const [kind, titles] of Object.entries(player.achievements || {})) {
      for (const title of titles) {
        if (!awardKeys.has(JSON.stringify([player.id, kind, title]))) throw new Error(`赛事获奖名单遗漏：${player.id} / ${kind} / ${title}`)
      }
    }
  }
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
console.log(`赛事资料检查通过：${data.events.length} 个条目，${data.events.reduce((n, e) => n + (e.awards?.length || 0), 0)} 项荣誉，${data.events.reduce((n, e) => n + (e.participants?.length || 0), 0)} 个参赛人次，${data.ratingLinks.length} 条等级分关联，${data.exchangeRatings?.length || 0} 个交流记分点。`)
