import { test, expect } from '@playwright/test'

const catalog = {
  version: 1,
  events: [
    { id: 'spring-cup', title: '春季测试赛', date: '2025-03-01', awardTitles: ['2025年·春季测试赛'], sources: [{ label: '测试成绩单', url: 'https://example.org/results' }] },
    { id: 'summer-cup', title: '夏季测试赛', date: '2025', awardTitles: ['2025年·夏季测试赛'], sources: [{ label: '已收录荣誉' }] }
  ],
  ratingLinks: [
    { eventId: 'spring-cup', playerId: 1, historyId: 12, date: '2025-03-05', source: { label: '核对后的结算记录' } },
    { eventId: 'summer-cup', playerId: 1, historyId: 12, date: '2025-03-05', source: { label: '测试多赛事关联' } }
  ]
}

async function profileFixture(page) {
  await page.route('**/rest/v1/**', async route => {
    const url = new URL(route.request().url())
    let body = []
    if (url.pathname.endsWith('/players')) body = [{ id: Number(url.searchParams.get('id')?.slice(3)), name: '关联测试选手', current_elo: 700, max_elo: 700, achievements: { champion: ['2025年·春季测试赛'] } }]
    if (url.pathname.endsWith('/elo_history')) body = url.searchParams.has('player_id')
      ? Number(url.searchParams.get('offset') || 0) ? [] : [{ id: 11, date: '2025-01-01', new_elo: 500 }, { id: 12, date: '2025-03-05', new_elo: 700 }]
      : [{ date: url.searchParams.get('order')?.includes('desc') ? '2025-03-05' : '2025-01-01' }]
    await route.fulfill({ json: body })
  })
}

test('profile shows linked competitions and awards, separates event and rating dates, and follows catalog links', async ({ page }) => {
  await profileFixture(page)
  await page.route('**/data/events.json', route => route.fulfill({ json: catalog }))
  await page.goto('/#/profile/1')
  const details = page.getByRole('region', { name: '所选等级分记录' })
  await expect(details).toContainText('2025-03-05 · 等级分 700')
  await expect(details).toContainText('赛事日期：2025-03-01')
  await expect(details).toContainText('获奖：冠军')
  await expect(details).toContainText('暂无已收录获奖信息')
  const canvas = page.locator('.chart canvas')
  await canvas.scrollIntoViewIfNeeded()
  const box = await canvas.boundingBox()
  await page.mouse.move(box.x + box.width * 0.12, box.y + box.height * 0.5)
  await expect(details.getByLabel('选择等级分记录')).toHaveValue('0')
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.5)
  await expect(details.getByLabel('选择等级分记录')).toHaveValue('1')
  await details.getByLabel('选择等级分记录').selectOption('0')
  await expect(details).toContainText('对应的赛事尚待核对')
  await details.getByLabel('选择等级分记录').selectOption('1')
  // ECharts' showTip also exercises the real HTML tooltip renderer.
  await expect(page.locator('.chart')).toContainText('获奖：冠军')
  await details.getByRole('link', { name: '春季测试赛', exact: true }).click()
  await expect(page).toHaveURL(/#\/events\?event=spring-cup$/)
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('article')).toContainText('测试成绩单')
})

test('catalog failure leaves rating history available and can retry without leaking links to another player', async ({ page }) => {
  await profileFixture(page)
  let fail = true
  await page.route('**/data/events.json', route => route.fulfill(fail ? { status: 503, body: '{}' } : { json: catalog }))
  await page.goto('/#/profile/1')
  await expect(page.locator('.chart canvas')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('赛事资料暂时加载失败')
  fail = false
  await page.getByRole('button', { name: '重试赛事资料' }).click()
  const details = page.getByRole('region', { name: '所选等级分记录' })
  await expect(details).toContainText('获奖：冠军')
  await page.evaluate(() => { location.hash = '/profile/2' })
  await expect(details).toContainText('对应的赛事尚待核对')
  await expect(details).not.toContainText('获奖：冠军')
})

test('real catalog searches all collected awards, keeps partial dates and handles missing event links', async ({ page }) => {
  await page.goto('/#/events')
  await expect(page.getByRole('article').first()).toBeVisible()
  await page.getByLabel('搜索赛事').fill('上海大枪赛')
  await page.getByLabel('年份', { exact: true }).selectOption('2020')
  await expect(page.getByRole('article')).toHaveCount(2)
  await expect(page.getByRole('article').first()).toContainText('具体日期待补充')
  await page.getByLabel('搜索赛事').fill('不存在的赛事')
  await expect(page.getByText('没有符合条件的赛事。')).toBeVisible()
  await page.getByRole('button', { name: '清除筛选' }).click()
  await expect(page.getByRole('article').first()).toBeVisible()
  await page.evaluate(() => { location.hash = '/events?event=missing' })
  await expect(page.getByText('未找到这项赛事资料。')).toBeVisible()
})

test('mobile record selection and event navigation fit the screen in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await profileFixture(page)
  await page.route('**/data/events.json', route => route.fulfill({ json: catalog }))
  await page.goto('/#/profile/1')
  const details = page.getByRole('region', { name: '所选等级分记录' })
  await expect(details).toContainText('获奖：冠军')
  await page.getByRole('button', { name: '切换到深色模式' }).click()
  await details.getByLabel('选择等级分记录').selectOption('0')
  await expect(details).toContainText('对应的赛事尚待核对')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.waitForTimeout(1200) // Finish the existing ECharts entrance animation for the screenshot.
  await page.screenshot({ path: 'test-results/events-profile-mobile.png', fullPage: true })
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '赛事', exact: true }).click()
  await expect(page.getByRole('article')).toHaveCount(2)
  await expect(page.locator('.events-page')).toHaveCSS('opacity', '1')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: 'test-results/events-catalog-mobile.png', fullPage: true })
})
