import { catalogUrl, requestCatalog } from './catalogRequest.js'

export const AWARD_LABELS = Object.freeze({
  champion: '冠军', runner_up: '亚军', third_place: '季军', top4: '四强', top6: '六强', top7: '七强', top8: '八强'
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
const LEVEL_TONES = ['blue', 'violet', 'amber', 'teal', 'gray']

// Both the build and browser validate the published database export. There is no
// date/name guessing: every rating link names a player and an existing point.
export function validateEventCatalog(data) {
  const fail = message => { throw new Error(`赛事资料：${message}`) }
  if (data?.version !== 1 || !Array.isArray(data.events) || !Array.isArray(data.ratingLinks)) fail('格式不正确')
  const byId = new Map(), byAwardTitle = new Map(), linksByPlayer = new Map(), exchangesByPlayer = new Map(), levelById = new Map()
  const eventsByRatingDate = new Map()
  const awardsByPlayer = new Map()
  if (data.awardSource !== undefined && data.awardSource !== 'tournaments') fail('未知的荣誉来源')
  if (data.levels !== undefined && !Array.isArray(data.levels)) fail('赛事级别格式不正确')
  for (const level of data.levels || []) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(level.id || '') || levelById.has(level.id) || !text(level.label) || !Number.isFinite(level.order) || !LEVEL_TONES.includes(level.tone)) fail('赛事级别定义无效或重复')
    levelById.set(level.id, level)
  }
  for (const event of data.events) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(event.id || '') || byId.has(event.id)) fail('赛事 ID 缺失或重复')
    if (!text(event.title) || !validDate(event.date)) fail(`${event.id} 的名称或日期无效`)
    if (event.series !== undefined && !text(event.series)) fail('赛事系列名称无效')
    if (event.endDate && (!validDate(event.endDate) || event.endDate.length !== event.date.length || event.endDate < event.date)) fail(`${event.id} 的结束日期无效`)
    if (!Array.isArray(event.awardTitles) || !event.awardTitles.length) fail(`${event.id} 缺少原始荣誉名称`)
    if (event.levelId != null && !levelById.has(event.levelId)) fail('赛事引用了未定义的级别')
    if (event.divisionLevels !== undefined && (!event.divisionLevels || typeof event.divisionLevels !== 'object' || Array.isArray(event.divisionLevels))) fail('组别级别格式不正确')
    for (const [title, id] of Object.entries(event.divisionLevels || {})) {
      if (!event.awardTitles.includes(title) || (id !== null && !levelById.has(id))) fail('组别引用了无效的名称或级别')
    }
    if (!Array.isArray(event.sources) || !event.sources.length || !event.sources.every(validSource)) fail(`${event.id} 缺少有效来源`)
    for (const title of event.awardTitles) {
      if (!text(title) || byAwardTitle.has(title)) fail('原始荣誉名称缺失或重复归属')
      byAwardTitle.set(title, event)
    }
    if ((data.awardSource === 'tournaments' || event.awards !== undefined) && !Array.isArray(event.awards)) fail('赛事获奖记录格式不正确')
    const awardKeys = new Set()
    for (const award of event.awards || []) {
      if (!positiveId(award.playerId) || !text(award.name) || !Object.hasOwn(AWARD_LABELS, award.kind) || !event.awardTitles.includes(award.title)) fail('赛事获奖记录缺少有效的选手、名次或组别')
      const key = `${award.playerId}:${award.kind}:${award.title}`
      if (awardKeys.has(key)) fail('赛事获奖记录重复')
      awardKeys.add(key)
      if (!awardsByPlayer.has(award.playerId)) awardsByPlayer.set(award.playerId, {})
      const byKind = awardsByPlayer.get(award.playerId)
      const titles = byKind[award.kind] ||= []
      titles.push(award.title)
    }
    if (event.ratingDates && (!Array.isArray(event.ratingDates) || event.ratingDates.some(date => !DAY.test(date) || !validDate(date)) || new Set(event.ratingDates).size !== event.ratingDates.length)) fail('赛事记录日期无效或重复')
    for (const date of event.ratingDates || []) {
      if (!eventsByRatingDate.has(date)) eventsByRatingDate.set(date, new Set())
      eventsByRatingDate.get(date).add(event.id)
    }
    for (const id of [event.id, ...(event.legacyIds || [])]) {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(id) || byId.has(id)) fail('赛事 ID 或旧链接重复')
      byId.set(id, event)
    }
  }
  const seen = new Set(), linksByEvent = new Map()
  let firstDate, lastDate
  const includeDate = date => {
    if (!firstDate || date < firstDate) firstDate = date
    if (!lastDate || date > lastDate) lastDate = date
  }
  for (const link of data.ratingLinks) {
    if (!byId.has(link.eventId) || !positiveId(link.playerId) || !positiveId(link.historyId) || !DAY.test(link.date) || !validDate(link.date) || !validSource(link.source)) fail('等级分关联缺少有效的赛事、选手、记录、日期或来源')
    if (byId.get(link.eventId).ratingDates && !byId.get(link.eventId).ratingDates.includes(link.date)) fail('关联日期不属于赛事记录日期')
    const key = `${link.playerId}:${link.historyId}:${link.eventId}`
    if (seen.has(key)) fail('等级分关联重复')
    seen.add(key)
    if (!linksByPlayer.has(link.playerId)) linksByPlayer.set(link.playerId, [])
    linksByPlayer.get(link.playerId).push(link)
    const eventId = byId.get(link.eventId).id
    if (!linksByEvent.has(eventId)) linksByEvent.set(eventId, [])
    linksByEvent.get(eventId).push(link)
    includeDate(link.date)
  }
  if (data.exchangeRatings !== undefined && !Array.isArray(data.exchangeRatings)) fail('交流记分格式不正确')
  const exchangeIds = new Set(), competitionIds = new Set(data.ratingLinks.map(link => link.historyId))
  for (const row of data.exchangeRatings || []) {
    if (!positiveId(row.playerId) || !positiveId(row.historyId) || !DAY.test(row.date) || !validDate(row.date) || !validSource(row.source)) fail('交流记分缺少有效的选手、记录、日期或来源')
    if (exchangeIds.has(row.historyId) || competitionIds.has(row.historyId)) fail('交流记分重复或与赛事关联冲突')
    exchangeIds.add(row.historyId)
    if (!exchangesByPlayer.has(row.playerId)) exchangesByPlayer.set(row.playerId, [])
    exchangesByPlayer.get(row.playerId).push(row)
    includeDate(row.date)
  }
  for (const event of data.events) {
    if (event.participants === undefined) continue
    if (!Array.isArray(event.participants)) fail('参赛名单格式不正确')
    const expected = new Map(), names = new Map(), participantIds = new Set()
    const add = (id, evidence) => { if (!expected.has(id)) expected.set(id, new Set()); expected.get(id).add(evidence) }
    for (const link of linksByEvent.get(event.id) || []) {
      if (!['label', 'award', 'cohort'].includes(link.method)) fail('参赛名单对应的历史关联缺少依据')
      if (link.method === 'cohort' && (!event.ratingDates?.includes(link.date) || eventsByRatingDate.get(link.date)?.size !== 1)) fail('同日批次只能确认日期已核对且唯一对应的赛事')
      add(link.playerId, link.method)
    }
    for (const award of event.awards || []) { add(award.playerId, 'award'); names.set(award.playerId, award.name) }
    const extraIds = event.updateLabelPlayerIds ?? []
    if (!Array.isArray(extraIds)) fail('更新时间补录名单格式不正确')
    for (const id of extraIds) {
      if (!positiveId(id) || expected.has(id)) fail('更新时间补录选手无效或重复')
      add(id, 'updateLabel')
    }
    for (const person of event.participants) {
      const evidence = expected.get(person.playerId)
      if (!positiveId(person.playerId) || !text(person.name) || !evidence || participantIds.has(person.playerId)) fail('参赛名单中的选手无效、重复或缺少依据')
      if (person.region !== undefined && typeof person.region !== 'string') fail('参赛选手地区格式不正确')
      if (names.has(person.playerId) && names.get(person.playerId) !== person.name) fail('参赛名单与获奖选手姓名不一致')
      if (!Array.isArray(person.evidence) || new Set(person.evidence).size !== person.evidence.length || person.evidence.length !== evidence.size || person.evidence.some(item => !evidence.has(item))) fail('参赛名单依据与已有记录不一致')
      if (person.status !== 'recorded') fail('有有效赛事依据的参赛记录应标为已记录')
      participantIds.add(person.playerId)
    }
    if (participantIds.size !== expected.size) fail('参赛名单遗漏已有记录中的选手')
  }
  const dateRange = firstDate ? [firstDate, lastDate] : null
  return { ...data, dateRange, byId, byAwardTitle, linksByPlayer, exchangesByPlayer, levelById, awardsByPlayer }
}

export function profileAchievements(player, catalog) {
  // An empty award list is meaningful after a correction in the dashboard.
  if (catalog?.awardSource === 'tournaments') return catalog.awardsByPlayer.get(player?.id) || {}
  return player?.achievements || {}
}

export function eventLevelBadges(event, catalog) {
  const assignments = event.awardTitles.map(title => ({ title,
    id: Object.hasOwn(event.divisionLevels || {}, title) ? event.divisionLevels[title] : event.levelId || null }))
  if (new Set(assignments.map(item => item.id)).size === 1) {
    const level = catalog?.levelById.get(assignments[0]?.id)
    return level ? [{ ...level, key: level.id, text: level.label }] : []
  }
  return assignments.flatMap(({ title, id }) => {
    const level = catalog?.levelById.get(id)
    const division = title.startsWith(`${event.title}·`) ? title.slice(event.title.length + 1) : title
    return level ? [{ ...level, key: title, text: `${division} · ${level.label}` }] : []
  })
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
  const exchanges = catalog?.exchangesByPlayer.get(Number(playerId)) || []
  return history.map(([date, elo, historyId]) => ({
    date, elo, historyId,
    exchange: exchanges.find(row => row.historyId === historyId && row.date === date) || null,
    events: links.filter(link => link.historyId === historyId && link.date === date).map(link => ({
      event: catalog.byId.get(link.eventId), source: link.source,
      awards: awards.filter(award => award.event?.id === catalog.byId.get(link.eventId).id)
    }))
  }))
}

export function awardCaption(award) {
  const prefix = `${award.event?.title}·`
  return award.title.startsWith(prefix) ? `${award.title.slice(prefix.length)} · ${award.label}` : award.label
}

export function eventAwardGroups(event) {
  return event.awardTitles.map(title => ({
    title,
    division: title.startsWith(`${event.title}·`) ? title.slice(event.title.length + 1) : '',
    placements: Object.entries(AWARD_LABELS).map(([kind, label]) => ({
      kind, label,
      players: (event.awards || []).filter(award => award.title === title && award.kind === kind)
        .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN') || a.playerId - b.playerId)
    })).filter(row => row.players.length)
  })).filter(group => group.placements.length)
}

export function groupTimeline(events) {
  const years = new Map()
  for (const event of [...events].sort((a, b) => (b.endDate || b.date).localeCompare(a.endDate || a.date) || a.title.localeCompare(b.title, 'zh-CN'))) {
    const year = event.date.slice(0, 4)
    if (!years.has(year)) years.set(year, [])
    years.get(year).push(event)
  }
  return [...years].sort(([a], [b]) => b.localeCompare(a)).map(([year, events]) => ({ year, events }))
}

const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
export function historyTooltip(point, status = 'ready') {
  if (!point) return ''
  const lines = [point.date, `等级分：${point.elo}`]
  if (status !== 'ready') lines.push(status === 'loading' ? '赛事资料加载中…' : '赛事资料暂不可用')
  else if (point.exchange) lines.push('认可的交流记分')
  else if (!point.events.length) lines.push('赛事关联待补充')
  else for (const { event, awards } of point.events) {
    lines.push(event.title)
    if (awards.length) lines.push(`获奖：${[...new Set(awards.map(awardCaption))].join('；')}`)
  }
  return lines.map(escapeHtml).join('<br/>')
}

export function createEventRepository(fetcher = globalThis.fetch) {
  let cached, pending
  async function read() {
    const response = await fetcher(catalogUrl)
    if (!response.ok) throw new Error('赛事资料加载失败')
    return validateEventCatalog(await response.json())
  }
  return async function load(signal) {
    signal?.throwIfAborted()
    if (cached) return cached
    // Switching profiles cancels the consumer, not the shared download.
    pending ??= read().finally(() => { pending = undefined })
    const data = await pending
    signal?.throwIfAborted()
    cached = data
    return data
  }
}

export const loadEventCatalog = createEventRepository(requestCatalog)
