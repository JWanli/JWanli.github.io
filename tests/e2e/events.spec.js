import { test, expect } from '@playwright/test'

const catalog = {
  version: 1,
  events: [
    { id: 'spring-cup', title: '2025年·测试赛', series: '测试赛', date: '2025-03-01', awardTitles: ['2025年·测试赛·木枪'], sources: [{ label: '测试成绩单', url: 'https://example.org/results' }] },
    { id: 'summer-cup', title: '2024年·测试赛', series: '测试赛', date: '2024-08-01', awardTitles: ['2024年·测试赛'], sources: [{ label: '已收录荣誉' }] }
  ],
  ratingLinks: [{ eventId: 'spring-cup', playerId: 1, historyId: 12, date: '2025-03-05', source: { label: '核对后的结算记录' } }],
  exchangeRatings: [{ playerId: 1, historyId: 11, date: '2025-01-01', source: { label: '测试交流记分' } }]
}
async function profileFixture(page) {
  await page.route('**/rest/v1/**', async route => {
    const url = new URL(route.request().url())
    let body = []
    if (url.pathname.endsWith('/players')) body = [{ id: Number(url.searchParams.get('id')?.slice(3)), name: '关联测试选手', current_elo: 700, max_elo: 700, achievements: { champion: ['2025年·测试赛·木枪'] } }]
    if (url.pathname.endsWith('/elo_history')) body = url.searchParams.has('player_id')
      ? Number(url.searchParams.get('offset') || 0) ? [] : [{ id: 11, date: '2025-01-01', new_elo: 500 }, { id: 12, date: '2025-03-05', new_elo: 700 }]
      : [{ date: url.searchParams.get('order')?.includes('desc') ? '2025-03-05' : '2025-01-01' }]
    await route.fulfill({ json: body })
  })
}
async function hoverPoint(page, right = true, tap = false) {
  const canvas = page.locator('.chart canvas')
  await expect(canvas).toBeVisible()
  await canvas.scrollIntoViewIfNeeded()
  // The canvas exists before vue-echarts has applied and painted its options.
  // Wait for the blue curve, then let locator actions wait for a stable layout.
  await expect.poll(() => canvas.evaluate(node => {
    const { data } = node.getContext('2d').getImageData(0, 0, node.width, node.height)
    let count = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 2] > data[i] + 30 && data[i + 2] > data[i + 1] + 20 && data[i + 3] > 0) count++
    }
    return count
  })).toBeGreaterThan(20)
  const size = await canvas.boundingBox()
  const position = { x: size.width * (right ? 0.8 : 0.25), y: size.height * 0.5 }
  if (tap) await canvas.tap({ position })
  else {
    await page.mouse.move(0, 0)
    await canvas.hover({ position })
  }
}

test('only the chart tooltip shows the competition and division award; original honor links still work', async ({ page }) => {
  await profileFixture(page)
  await page.route('**/data/events.json', route => route.fulfill({ json: catalog }))
  await page.goto('/#/profile/1')
  await expect(page.locator('.achieve-item a')).toBeVisible()
  await expect(page.getByLabel('选择等级分记录')).toHaveCount(0)
  await expect(page.getByRole('region', { name: '所选等级分记录' })).toHaveCount(0)
  await hoverPoint(page)
  await expect(page.locator('.chart')).toContainText('2025年·测试赛')
  await expect(page.locator('.chart')).toContainText('木枪 · 冠军')
  await hoverPoint(page, false)
  await expect(page.locator('.chart')).toContainText('认可的交流记分')
  await expect(page.locator('.chart')).not.toContainText('测试赛')
  await page.locator('.achieve-item a').click()
  await expect(page).toHaveURL(/#\/events\?event=spring-cup$/)
  await expect(page.getByRole('article')).toHaveCount(1)
  await page.getByText('日期与资料来源', { exact: true }).click()
  await expect(page.getByRole('article')).toContainText('测试成绩单')
})

test('catalog failure leaves the curve available and retries without leaking another player’s links', async ({ page }) => {
  await profileFixture(page)
  let fail = true
  await page.route('**/data/events.json', route => route.fulfill(fail ? { status: 503, body: '{}' } : { json: catalog }))
  await page.goto('/#/profile/1')
  await expect(page.locator('.chart canvas')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('赛事资料暂不可用')
  fail = false
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await hoverPoint(page)
  await expect(page.locator('.chart')).toContainText('木枪 · 冠军')
  await page.evaluate(() => { location.hash = '/profile/2' })
  await expect(page.locator('.chart canvas')).toBeVisible()
  // Move off the old canvas first, so the new view receives a fresh pointer event.
  await page.mouse.move(0, 0)
  await hoverPoint(page)
  await expect(page.locator('.chart')).toContainText('赛事关联待补充')
  await expect(page.locator('.chart')).not.toContainText('木枪 · 冠军')
})

test('real timeline merges divisions, sorts dates and filters multiple editions of a series', async ({ page }) => {
  await page.goto('/#/events')
  await expect(page.getByRole('article').first()).toBeVisible()
  const dates = await page.locator('time').evaluateAll(nodes => nodes.map(node => node.dateTime))
  expect(dates).toEqual([...dates].sort().reverse())
  await page.getByLabel('赛事系列', { exact: true }).selectOption('上海大枪交流会')
  await expect(page.getByRole('article')).toHaveCount(5)
  await page.getByLabel('年份', { exact: true }).selectOption('2024')
  await expect(page.getByRole('article')).toHaveCount(2)
  await expect(page.getByRole('article').first()).toContainText('冬季赛')
  await page.getByLabel('赛事系列', { exact: true }).selectOption('上海大枪赛')
  await expect(page.getByRole('article')).toHaveCount(6)
  await page.getByLabel('年份', { exact: true }).selectOption('2020')
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('article')).toContainText('木枪')
  await expect(page.getByRole('article')).toContainText('碳枪')
  await expect(page.getByRole('region', { name: '木枪获奖', exact: true }).getByRole('link', { name: '宓小斐', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: '碳枪获奖', exact: true }).getByRole('link', { name: '雷朋', exact: true })).toBeVisible()
  await expect(page.locator('time')).toHaveAttribute('datetime', '2020-10-04')
  await page.getByLabel('搜索赛事').fill('不存在的赛事')
  await expect(page.getByText('没有符合条件的赛事。')).toBeVisible()
  await page.getByRole('button', { name: '清除筛选' }).click()
  await expect(page.getByRole('article').first()).toBeVisible()
  await page.evaluate(() => { location.hash = '/events?event=missing' })
  await expect(page.getByText('未找到这项赛事资料。')).toBeVisible()
})

test('event cards include honors without same-day scores and link back to each player', async ({ page }) => {
  await profileFixture(page)
  const dataRequests = []
  page.on('request', request => { if (request.url().includes('/rest/v1/')) dataRequests.push(request.url()) })
  await page.goto('/#/events')
  await page.getByLabel('搜索赛事').fill('南京')
  const card = page.getByRole('article')
  await expect(card).toHaveCount(1)
  await expect(card).toContainText('6 项已收录')
  await expect(card.locator('.award-row dd a')).toHaveCount(6)
  for (const name of ['刘昌裕', '潘思维', '张杰', '周雨芃', '孙坤阳', '王跃东']) {
    await expect(card.getByRole('link', { name, exact: true })).toBeVisible()
  }
  await expect(card.getByRole('link', { name: '潘思维', exact: true })).toHaveAttribute('href', '#/profile/340')
  await expect(page.locator('.events-page')).toHaveCSS('opacity', '1')
  await page.screenshot({ path: 'test-results/event-awards-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 360, height: 800 })
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.getByRole('button', { name: '切换到深色模式' }).click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: `test-results/event-awards-mobile-${theme}.png`, fullPage: true })
  }
  expect(dataRequests).toEqual([])
  await page.getByLabel('搜索赛事').fill('香港')
  await expect(card).toContainText('获奖资料待补充')
  await expect(card.locator('.award-row dd a')).toHaveCount(0)
  await page.getByLabel('搜索赛事').fill('南京')
  await card.getByRole('link', { name: '潘思维', exact: true }).click()
  await expect(page).toHaveURL(/#\/profile\/340$/)
  await expect(page.getByRole('heading', { name: /关联测试选手/ })).toBeVisible()
})

test('mobile taps display the tooltip and the vertical timeline fits both themes', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 360, height: 800 }, hasTouch: true })
  const page = await context.newPage()
  try {
    await profileFixture(page)
    await page.route('**/data/events.json', route => route.fulfill({ json: catalog }))
    await page.goto('/#/profile/1')
    await expect(page.locator('.achieve-item a')).toBeVisible()
    await page.getByRole('button', { name: '切换到深色模式' }).click()
    await hoverPoint(page, true, true)
    await expect(page.locator('.chart')).toContainText('木枪 · 冠军')
    await expect(page.getByLabel('选择等级分记录')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.waitForTimeout(1200)
    await page.screenshot({ path: 'test-results/events-profile-mobile.png', fullPage: true })
    await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '赛事', exact: true }).click()
    await expect(page.getByRole('article')).toHaveCount(2)
    await expect(page.locator('.events-page')).toHaveCSS('opacity', '1')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: 'test-results/events-timeline-mobile.png', fullPage: true })
  } finally { await context.close() }
})
