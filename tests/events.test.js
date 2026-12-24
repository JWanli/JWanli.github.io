import test from 'node:test'
import assert from 'node:assert/strict'
import { validateEventCatalog, associateHistory, playerAwards, profileAchievements, historyTooltip, createEventRepository, validDate, safeSourceUrl, groupTimeline, eventAwardGroups, eventLevelBadges } from '../src/data/events.js'

const event = (id = 'cup', title = '2025年·测试赛·木枪') => ({ id, title, date: '2025', awardTitles: [title], sources: [{ label: '赛事记录' }] })
const link = (eventId = 'cup') => ({ eventId, playerId: 1, historyId: 10, date: '2025-05-02', source: { label: '核对过的成绩单' } })
const data = () => ({ version: 1, events: [event()], ratingLinks: [link()] })

test('published tournament corrections override legacy achievements, including removals', () => {
  const raw = data()
  raw.awardSource = 'tournaments'
  const player = { id: 1, achievements: { champion: ['旧冠军记录'] } }
  assert.throws(() => validateEventCatalog(raw))
  const title = raw.events[0].awardTitles[0]
  raw.events[0].awards = [{ playerId: 1, name: '甲', kind: 'runner_up', title }]
  const catalog = validateEventCatalog(raw)
  const awards = profileAchievements(player, catalog)
  assert.deepEqual(awards, { runner_up: [title] })
  const points = associateHistory([['2025-05-02', 500, 10]], 1, awards, catalog)
  assert.match(historyTooltip(points[0]), /亚军/)
  raw.events[0].awards = []
  assert.deepEqual(profileAchievements(player, validateEventCatalog(raw)), {})
  assert.deepEqual(profileAchievements(player, null), player.achievements)
})

test('links require the same player, history ID and date; dates alone never establish participation', () => {
  const catalog = validateEventCatalog(data())
  const history = [['2025-05-02', 500, 10], ['2025-05-02', 600, 11], ['2025-05-03', 700, 10]]
  const awards = { champion: ['2025年·测试赛·木枪'] }
  const points = associateHistory(history, 1, awards, catalog)
  assert.deepEqual(points.map(p => p.events.length), [1, 0, 0])
  assert.equal(points[0].events[0].awards[0].label, '冠军')
  assert.deepEqual(associateHistory(history, 2, awards, catalog).map(p => p.events.length), [0, 0, 0])
})

test('one rating point can cover several events without inventing scores or mixing groups', () => {
  const raw = data()
  raw.events.push(event('carbon', '2025年·测试赛·碳枪'))
  raw.ratingLinks.push(link('carbon'))
  const catalog = validateEventCatalog(raw)
  const points = associateHistory([['2025-05-02', 500, 10]], 1, { champion: ['2025年·测试赛·木枪'] }, catalog)
  assert.equal(points.length, 1)
  assert.equal(points[0].events.length, 2)
  assert.equal(points[0].events[1].awards.length, 0)
  assert.ok(!historyTooltip(points[0]).includes('暂无已收录获奖信息'))
  assert.equal(playerAwards({ top7: ['2025年·测试赛·木枪'] }, catalog)[0].label, '七强')
  assert.equal(playerAwards({ top6: ['尚未整理的新赛事'] }, catalog)[0].event, null)
})

test('confirmed exchange scores stay on the curve while honors independently link to events', () => {
  const raw = { version: 1, events: [event()], ratingLinks: [], exchangeRatings: [
    { playerId: 1, historyId: 20, date: '2021-03-12', source: { label: '维护者确认交流记分' } }
  ] }
  const catalog = validateEventCatalog(raw)
  const history = [['2021-03-12', 408, 20]]
  const achievements = { champion: ['2025年·测试赛·木枪'] }
  const points = associateHistory(history, 1, achievements, catalog)
  assert.equal(points.length, 1)
  assert.equal(points[0].elo, 408)
  assert.equal(points[0].events.length, 0)
  assert.match(historyTooltip(points[0]), /认可的交流记分/)
  assert.doesNotMatch(historyTooltip(points[0]), /关联待补充|测试赛/)
  assert.equal(playerAwards(achievements, catalog)[0].event.id, 'cup')
  assert.equal(associateHistory(history, 2, achievements, catalog)[0].exchange, null)
  assert.equal(associateHistory([['2021-03-13', 408, 20]], 1, achievements, catalog)[0].exchange, null)
})

test('merged divisions retain award labels and old event links', () => {
  const raw = data()
  raw.events[0] = { ...event(), title: '2025年·测试赛', legacyIds: ['old-wood'], awardTitles: ['2025年·测试赛·木枪', '2025年·测试赛·碳枪'] }
  const catalog = validateEventCatalog(raw)
  assert.equal(catalog.byId.get('old-wood').id, 'cup')
  const points = associateHistory([['2025-05-02', 500, 10]], 1, { champion: ['2025年·测试赛·木枪'], third_place: ['2025年·测试赛·碳枪'] }, catalog)
  assert.match(historyTooltip(points[0]), /木枪 · 冠军；碳枪 · 季军/)
})

test('timeline orders editions by latest date within years, leaving uncertain dates last', () => {
  const groups = groupTimeline([
    { title: '未定日期', date: '2024' }, { title: '春季', date: '2024-03-10' },
    { title: '冬季', date: '2024-12-20', endDate: '2024-12-21' }, { title: '新年', date: '2025-01-01' }
  ])
  assert.deepEqual(groups.map(g => g.year), ['2025', '2024'])
  assert.deepEqual(groups[1].events.map(e => e.title), ['冬季', '春季', '未定日期'])
})

test('event awards preserve divisions and tied placings without requiring rating links', () => {
  const wood = '2025年·测试赛·木枪', carbon = '2025年·测试赛·碳枪'
  const raw = { version: 1, ratingLinks: [], events: [{ ...event(), title: '2025年·测试赛', awardTitles: [wood, carbon], awards: [
    { playerId: 1, name: '甲', kind: 'champion', title: wood },
    { playerId: 2, name: '乙', kind: 'champion', title: wood },
    { playerId: 1, name: '甲', kind: 'third_place', title: carbon },
    { playerId: 3, name: '丙', kind: 'champion', title: carbon }
  ] }] }
  const groups = eventAwardGroups(validateEventCatalog(raw).events[0])
  assert.deepEqual(groups.map(g => g.division), ['木枪', '碳枪'])
  assert.equal(groups[0].placements[0].players.length, 2)
  assert.deepEqual(groups[1].placements.map(row => row.label), ['冠军', '季军'])
  assert.equal(groups[1].placements[1].players[0].playerId, 1)
  const invalid = [
    { ...raw.events[0].awards[0], playerId: -1 },
    { ...raw.events[0].awards[0], kind: 'unknown' },
    { ...raw.events[0].awards[0], title: '另一场比赛' },
    raw.events[0].awards[0]
  ]
  for (const award of invalid) {
    const copy = structuredClone(raw); copy.events[0].awards.push(award)
    assert.throws(() => validateEventCatalog(copy))
  }
})

test('catalog rejects ambiguous aliases, duplicate links, unsafe sources and invalid dates', () => {
  for (const mutate of [
    raw => raw.events.push(event('another')),
    raw => raw.ratingLinks.push(link()),
    raw => { raw.ratingLinks[0].eventId = 'missing' },
    raw => { raw.ratingLinks[0].date = '2025-02-30' },
    raw => { raw.events[0].date = '2025-02-30' },
    raw => { raw.events[0].endDate = '2024' },
    raw => { raw.events[0].sources[0].url = 'javascript:alert(1)' },
    raw => { raw.ratingLinks[0].source = null },
    raw => { raw.exchangeRatings = [link()] },
    raw => { raw.exchangeRatings = [{ ...link(), historyId: 20 }, { ...link(), historyId: 20 }] },
    raw => { raw.exchangeRatings = [{ ...link(), historyId: 20, date: '2021-02-30' }] }
  ]) {
    const raw = data(); mutate(raw)
    assert.throws(() => validateEventCatalog(raw))
  }
  assert.equal(validDate('2024-02-29'), true)
  assert.equal(validDate('2025-02-29'), false)
  assert.equal(validDate('2025-13'), false)
  assert.equal(validDate('2025'), true)
  assert.equal(validDate('2025-05'), true)
  assert.equal(safeSourceUrl('https://example.org/article'), 'https://example.org/article')
  assert.equal(safeSourceUrl('https://user:password@example.org/'), null)
})

test('reviewed update labels supplement rosters without creating rating links', () => {
  const raw = data()
  raw.ratingLinks = []
  const cup = raw.events[0]
  cup.updateLabelPlayerIds = [2]
  cup.participants = [{ playerId: 2, name: '乙', status: 'recorded', evidence: ['updateLabel'] }]
  assert.equal(validateEventCatalog(raw).events[0].participants.length, 1)
  for (const ids of [[], [2, 2], [3], ['2']]) {
    cup.updateLabelPlayerIds = ids
    assert.throws(() => validateEventCatalog(raw))
  }
})

test('participant rosters accept unique reviewed date cohorts and reject ambiguous or missing evidence', () => {
  const raw = data(); raw.ratingLinks[0].method = 'cohort'
  raw.events[0].ratingDates = ['2025-05-02']
  raw.events[0].awards = [{ playerId: 2, name: '乙', kind: 'champion', title: raw.events[0].title }]
  raw.events[0].participants = [
    { playerId: 1, name: '甲', status: 'recorded', evidence: ['cohort'] },
    { playerId: 2, name: '乙', status: 'recorded', evidence: ['award'] }
  ]
  assert.equal(validateEventCatalog(raw).events[0].participants.length, 2)
  for (const change of [
    data => { data.events[0].participants[0].status = 'inferred' },
    data => { delete data.events[0].ratingDates },
    data => { data.events.push({ ...event('other', '另一赛'), ratingDates: ['2025-05-02'] }) },
    data => { data.events[0].participants[0].evidence = ['label'] },
    data => { data.events[0].participants.pop() },
    data => { data.events[0].participants.push(data.events[0].participants[0]) },
    data => { data.events[0].participants[1].name = '另一人' },
    data => { data.events[0].participants[1].playerId = 99 }
  ]) {
    const copy = structuredClone(raw); change(copy)
    assert.throws(() => validateEventCatalog(copy))
  }
  raw.events.push({ ...event('other', '另一赛'), ratingDates: ['2025-05-02'] })
  raw.ratingLinks[0].method = 'label'
  raw.events[0].participants[0].evidence = ['label']
  assert.equal(validateEventCatalog(raw).events[0].participants.length, 2)
})

test('edition levels can be overridden or cleared per division without labeling ungraded groups', () => {
  const raw = data(), wood = '2025年·测试赛·木枪', carbon = '2025年·测试赛·碳枪'
  raw.levels = [{ id: 'a', label: 'A级', order: 10, tone: 'blue' }, { id: 'b', label: 'B级', order: 20, tone: 'amber' }]
  Object.assign(raw.events[0], { title: '2025年·测试赛', awardTitles: [wood, carbon], levelId: 'a', divisionLevels: { [carbon]: 'b' } })
  let catalog = validateEventCatalog(raw)
  assert.deepEqual(eventLevelBadges(catalog.events[0], catalog).map(b => b.text), ['木枪 · A级', '碳枪 · B级'])
  raw.events[0].divisionLevels[carbon] = null
  catalog = validateEventCatalog(raw)
  assert.deepEqual(eventLevelBadges(catalog.events[0], catalog).map(b => b.text), ['木枪 · A级'])
  raw.events[0].divisionLevels = {}
  catalog = validateEventCatalog(raw)
  assert.deepEqual(eventLevelBadges(catalog.events[0], catalog).map(b => b.text), ['A级'])
  raw.events[0].levelId = null
  catalog = validateEventCatalog(raw)
  assert.deepEqual(eventLevelBadges(catalog.events[0], catalog), [])
  for (const change of [
    data => { data.events[0].levelId = 'unknown' },
    data => { data.events[0].divisionLevels = { '不存在的组别': 'a' } },
    data => { data.events[0].divisionLevels = { [wood]: 'unknown' } },
    data => { data.levels.push(data.levels[0]) },
    data => { data.levels[0].tone = 'url(example)' }
  ]) {
    const copy = structuredClone(raw); change(copy)
    assert.throws(() => validateEventCatalog(copy))
  }
})

test('tooltip escapes source text and distinguishes unavailable data from missing associations', () => {
  const raw = data(); raw.events[0].title = '<img src=x onerror=alert(1)>'
  const points = associateHistory([['2025-05-02', 500, 10]], 1, {}, validateEventCatalog(raw))
  const html = historyTooltip(points[0])
  assert.ok(!html.includes('<img'))
  assert.ok(html.includes('&lt;img'))
  assert.match(historyTooltip(points[0], 'error'), /暂不可用/)
  assert.match(historyTooltip({ date: '2025-05-02', elo: 500, events: [] }), /关联待补充/)
})

test('catalog retries failed or canceled reads and only caches validated successes', async () => {
  let reads = 0
  const controller = new AbortController()
  const load = createEventRepository(async () => {
    reads++
    if (reads === 1) return new Response('{}', { status: 503 })
    if (reads === 2) controller.abort()
    return new Response(JSON.stringify(data()))
  })
  await assert.rejects(load())
  await assert.rejects(load(controller.signal))
  const catalog = await load()
  assert.equal(await load(), catalog)
  assert.equal(reads, 3)
})

test('catalog date bounds include exchanges and do not require any player reads', () => {
  const raw = data()
  raw.exchangeRatings = [{ playerId: 1, historyId: 8, date: '2019-04-03', source: { label: '交流' } }]
  assert.deepEqual(validateEventCatalog(raw).dateRange, ['2019-04-03', '2025-05-02'])
  assert.equal(validateEventCatalog({ ...raw, ratingLinks: [], exchangeRatings: [] }).dateRange, null)
})

test('switching pages mid-download keeps a single shared catalog request', async () => {
  const controller = new AbortController()
  let resolve, reads = 0
  const load = createEventRepository(() => {
    reads++
    return new Promise(done => { resolve = done })
  })
  const first = load(controller.signal)
  controller.abort()
  const second = load()
  resolve(new Response(JSON.stringify(data())))
  await assert.rejects(first, { name: 'AbortError' })
  const catalog = await second
  assert.equal(catalog.byId.get('cup').id, 'cup')
  assert.equal(await load(), catalog)
  assert.equal(reads, 1)
})
