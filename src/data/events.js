export const AWARD_LABELS = Object.freeze({
  champion: '冠军', runner_up: '亚军', third_place: '季军', top4: '四强', top6: '六强', top8: '八强'
})

const DAY = /^\d{4}-\d{2}-\d{2}$/
export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(value)) return false
  const full = value.length === 4 ? `${value}-01-01` : value.length === 7 ? `${value}-01` : value
  const parsed = new Date(`${full}T00:00:00Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === full
}

export function safeSourceUrl(url) {
  try {
    const parsed = new URL(url)
    return ['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password ? parsed.href : null
  } catch { return null }
}

const text = value => typeof value === 'string' && value.trim().length > 0
const positiveId = value => Number.isSafeInteger(value) && value > 0
const validSource = source => source && text(source.label) && (!source.url || safeSourceUrl(source.url))

// Both the build and browser validate this branch-owned file. There is no
// date/name guessing: every rating link names a player and an existing point.
export function validateEventCatalog(data) {
  const fail = message => { throw new Error(`赛事资料：${message}`) }
  if (data?.version !== 1 || !Array.isArray(data.events) || !Array.isArray(data.ratingLinks)) fail('格式不正确')
  const byId = new Map(), byAwardTitle = new Map(), linksByPlayer = new Map()
  for (const event of data.events) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(event.id || '') || byId.has(event.id)) fail('赛事 ID 缺失或重复')
    if (!text(event.title) || !validDate(event.date)) fail(`${event.id} 的名称或日期无效`)
    if (event.endDate && (!validDate(event.endDate) || event.endDate.length !== event.date.length || event.endDate < event.date)) fail(`${event.id} 的结束日期无效`)
    if (!Array.isArray(event.awardTitles) || !event.awardTitles.length) fail(`${event.id} 缺少原始荣誉名称`)
    if (!Array.isArray(event.sources) || !event.sources.length || !event.sources.every(validSource)) fail(`${event.id} 缺少有效来源`)
    for (const title of event.awardTitles) {
      if (!text(title) || byAwardTitle.has(title)) fail('原始荣誉名称缺失或重复归属')
      byAwardTitle.set(title, event)
    }
    byId.set(event.id, event)
  }
  const seen = new Set()
  for (const link of data.ratingLinks) {
    if (!byId.has(link.eventId) || !positiveId(link.playerId) || !positiveId(link.historyId) || !DAY.test(link.date) || !validDate(link.date) || !validSource(link.source)) fail('等级分关联缺少有效的赛事、选手、记录、日期或来源')
    const key = `${link.playerId}:${link.historyId}:${link.eventId}`
    if (seen.has(key)) fail('等级分关联重复')
    seen.add(key)
    if (!linksByPlayer.has(link.playerId)) linksByPlayer.set(link.playerId, [])
    linksByPlayer.get(link.playerId).push(link)
  }
  return { ...data, byId, byAwardTitle, linksByPlayer }
}

export function formatEventDate(event) {
  const format = date => date.length === 4 ? `${date}年（具体日期待补充）`
    : date.length === 7 ? `${date.replace('-', '年')}月（具体日期待补充）` : date
  return event.endDate && event.endDate !== event.date
    ? `${format(event.date)} 至 ${format(event.endDate)}` : format(event.date)
}

export function playerAwards(achievements = {}, catalog) {
  return Object.entries(AWARD_LABELS).flatMap(([kind, label]) =>
    (Array.isArray(achievements[kind]) ? achievements[kind] : []).map(title => ({
      kind, label, title, event: catalog?.byAwardTitle.get(title) || null
    })))
}

export function associateHistory(history, playerId, achievements, catalog) {
  const awards = playerAwards(achievements, catalog)
  const links = catalog?.linksByPlayer.get(Number(playerId)) || []
  return history.map(([date, elo, historyId]) => ({
    date, elo, historyId,
    events: links.filter(link => link.historyId === historyId && link.date === date).map(link => ({
      event: catalog.byId.get(link.eventId), source: link.source,
      awards: awards.filter(award => award.event?.id === link.eventId)
    }))
  }))
}

const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
export function historyTooltip(point, status = 'ready') {
  if (!point) return ''
  const lines = [point.date, `等级分：${point.elo}`]
  if (status !== 'ready') lines.push(status === 'loading' ? '赛事资料加载中…' : '赛事资料暂不可用')
  else if (!point.events.length) lines.push('赛事关联待补充')
  else for (const { event, awards } of point.events) {
    lines.push(event.title, `赛事日期：${formatEventDate(event)}`,
      awards.length ? `获奖：${[...new Set(awards.map(a => a.label))].join('、')}` : '暂无已收录获奖信息')
  }
  return lines.map(escapeHtml).join('<br/>')
}

export function createEventRepository(fetcher = globalThis.fetch) {
  let cached
  return async function load(signal) {
    signal?.throwIfAborted()
    if (cached) return cached
    const response = await fetcher(`${import.meta.env?.BASE_URL || '/'}data/events.json`, { signal })
    if (!response.ok) throw new Error('赛事资料加载失败')
    const data = validateEventCatalog(await response.json())
    signal?.throwIfAborted()
    cached = data
    return data
  }
}

export const loadEventCatalog = createEventRepository()
