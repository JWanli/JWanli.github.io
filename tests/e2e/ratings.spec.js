import { test, expect } from '@playwright/test'

const players = Array.from({ length: 125 }, (_, i) => ({
  id: i + 1, name: '选手' + (i + 1), nick_name: null, region: '杭州',
  current_elo: 900 - i, max_elo: 900, activity: i % 100, grade: 1, rank_change: '↑',
  bio: '测试简介', achievements: { champion: ['测试赛冠军'] }
}))

const profile = player => ({
  ...player,
  player_teams: [{ teams: { id: 1, name: '测试团体' } }],
  history_total: [{ count: 3 }],
  elo_history: [
    { id: 1, date: '2024-01-01', new_elo: 500 },
    { id: 2, date: '2025-01-01', new_elo: 700 },
    { id: 3, date: '2026-01-01', new_elo: 900 }
  ]
})

async function fixture(page, handler) {
  // Keep these synthetic player profiles independent of the production roster.
  await page.route('**/data/events.json*', route => route.fulfill({ json: {
    version: 1, awardSource: 'tournaments', ratingLinks: [],
    events: [{ id: 'test-cup', title: '测试赛', date: '2025', sources: [{ label: '测试' }],
      awardTitles: ['测试赛冠军'], awards: [{ playerId: 1, name: '选手1', title: '测试赛冠军', kind: 'champion' }] }]
  } }))
  await page.route('**/rest/v1/**', async route => {
    const url = new URL(route.request().url())
    if (handler && await handler(route, url)) return
    let body = []
    if (url.pathname.endsWith('/players')) {
      if (url.searchParams.has('id')) {
        const id = Number(url.searchParams.get('id').replace('eq.', ''))
        body = players.filter(row => row.id === id).map(profile)
      } else {
        const activitySort = url.searchParams.get('order')?.startsWith('activity')
        const ascending = url.searchParams.get('order')?.startsWith('activity.asc')
        const sorted = [...players].sort(activitySort
          ? (a, b) => (ascending ? a.activity - b.activity : b.activity - a.activity) || b.current_elo - a.current_elo || a.id - b.id
          : (a, b) => b.current_elo - a.current_elo)
        const offset = Number(url.searchParams.get('offset') || 0)
        body = sorted.slice(offset, offset + Number(url.searchParams.get('limit') || 60))
      }
    }
    await route.fulfill({ json: body })
  })
}

test('home stays lightweight and exposes accurate footer links and theme controls', async ({ page }) => {
  const requests = []
  page.on('request', request => requests.push(request.url()))
  await fixture(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /大枪等级分/, level: 1 })).toBeVisible()
  await expect(page.getByRole('contentinfo')).toContainText('数据随已收录赛事更新')
  await expect(page.getByRole('link', { name: '项目源码', exact: true })).toHaveAttribute('href', 'https://github.com/JWanli/JWanli.github.io')
  await expect(page.getByRole('contentinfo')).not.toContainText('Powered by')
  expect(requests.some(url => /rest\/v1|vendor-echarts|events\.json|\/assets\/Profile-|\/assets\/Leaderboard-/.test(url))).toBe(false)
  await page.getByRole('button', { name: '切换到深色模式' }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.getByRole('button', { name: '切换到浅色模式' }).click()
  await expect(page.locator('html')).not.toHaveClass(/dark/)
  await page.screenshot({ path: 'test-results/home-desktop.png', fullPage: true })
  await page.getByRole('link', { name: '数据与评级说明', exact: true }).click()
  await expect(page).toHaveURL(/#\/info$/)
})

test('activity colors interpolate to 60% and match across layouts and profiles', async ({ page }) => {
  const values = [0, 10, 20, 30, 40, 50, 60, 100]
  const sample = values.map((activity, i) => ({ ...players[i], activity }))
  await fixture(page, async (route, url) => {
    if (!url.pathname.endsWith('/players')) return false
    const id = url.searchParams.get('id')
    await route.fulfill({ json: id ? sample.filter(p => id === 'eq.' + p.id).map(profile) : sample })
    return true
  })
  await page.goto('/#/rank')
  const bars = page.locator('.activity-cell .activity-fill')
  const labels = page.locator('.activity-value')
  await expect(bars).toHaveCount(values.length)
  const colors = (locator, prop) => locator.evaluateAll((nodes, key) =>
    nodes.map(node => getComputedStyle(node)[key]), prop)
  const bright = await colors(bars, 'backgroundColor')
  expect(bright).toEqual([
    'rgb(251, 102, 102)', 'rgb(253, 124, 75)', 'rgb(255, 145, 48)', 'rgb(250, 175, 36)',
    'rgb(245, 204, 23)', 'rgb(143, 194, 63)', 'rgb(41, 184, 102)', 'rgb(41, 184, 102)'
  ])
  const light = await colors(labels, 'color')
  expect(light[0]).toBe('rgb(199, 45, 53)')
  expect(light[6]).toBe(light[7])
  await page.setViewportSize({ width: 375, height: 812 })
  await expect(bars).toHaveCount(0)
  expect(await colors(labels, 'color')).toEqual(light)
  await page.getByRole('button', { name: '切换到深色模式' }).click()
  await expect.poll(() => colors(labels, 'color')).toEqual(bright)
  await page.locator('.main-name').nth(4).click()
  await expect(page.locator('.meta-item .activity-value')).toHaveText('40%')
  await expect(page.locator('.meta-item .activity-value')).toHaveCSS('color', bright[4])
})

test('returning from a profile reuses the recent leaderboard', async ({ page }) => {
  let rankingReads = 0
  await fixture(page, async (route, url) => {
    if (url.pathname.endsWith('/players') && !url.searchParams.has('id')) rankingReads++
  })
  await page.goto('/#/rank')
  await expect(page.locator('.main-name').first()).toHaveText('选手1')
  const before = rankingReads
  await page.locator('.main-name').first().click()
  await expect(page.getByRole('heading', { name: '选手1', exact: true })).toBeVisible()
  await expect(page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '排行榜' })).toHaveAttribute('aria-current', 'page')
  await page.getByRole('button', { name: '返回排行榜' }).click()
  await expect(page.locator('.main-name').first()).toHaveText('选手1')
  expect(rankingReads).toBe(before)
})

test('ranking load failure can retry and scrolling loads each player once', async ({ page }) => {
  let fail = true
  await fixture(page, async (route, url) => {
    if (fail && url.pathname.endsWith('/players')) {
      fail = false
      await route.fulfill({ status: 503, json: { message: 'Temporary error' } })
      return true
    }
  })
  await page.goto('/#/rank')
  await expect(page.getByRole('alert')).toContainText('排名加载失败')
  await page.getByRole('button', { name: '重试加载' }).click()
  await expect(page.locator('.main-name').first()).toHaveText('选手1')
  for (let i = 0; i < 8; i++) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    if (await page.locator('.main-name').count() === 125) break
    await page.waitForTimeout(100)
  }
  await expect(page.locator('.main-name')).toHaveCount(125)
  const names = await page.locator('.main-name').allTextContents()
  expect(new Set(names).size).toBe(125)
  await expect(page.getByText('已加载全部')).toBeVisible()
})

test('three-digit mobile ranks stay on one line with enlarged text', async ({ page }) => {
  const rows = Array.from({ length: 210 }, (_, i) => ({
    ...players[0], id: i + 1, name: '选手' + (i + 1), rank_change: '+'
  }))
  await fixture(page, async (route, url) => {
    if (!url.pathname.endsWith('/players')) return false
    const offset = Number(url.searchParams.get('offset'))
    const limit = Number(url.searchParams.get('limit'))
    await route.fulfill({ json: rows.slice(offset, offset + limit) })
    return true
  })
  await page.setViewportSize({ width: 430, height: 820 })
  await page.goto('/#/rank')
  const ranks = page.locator('.rank-badge')
  for (let loaded = 0; loaded < rows.length; loaded += 60) {
    if (loaded) await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await expect(ranks.nth(loaded)).toBeAttached()
  }
  await expect(ranks.nth(199)).toHaveText('200')
  await expect(ranks.nth(204)).toHaveText('205')
  // The DOM still says 200 when the final digit wraps below the clipped cell.
  await page.addStyleTag({ content: '.rank-badge { font-size: 18px !important; letter-spacing: 0.5px }' })
  for (const width of [430, 320]) {
    await page.setViewportSize({ width, height: 820 })
    await expect.poll(() => ranks.evaluateAll(nodes => nodes.flatMap(node => {
      const range = document.createRange()
      range.selectNodeContents(node)
      const rect = range.getBoundingClientRect()
      const cell = node.closest('td').getBoundingClientRect()
      return range.getClientRects().length === 1 && rect.left >= cell.left && rect.right <= cell.right &&
        rect.top >= cell.top && rect.bottom <= cell.bottom ? [] : [node.textContent]
    }))).toEqual([])
    await expect.poll(() => page.getByRole('table').evaluate(table => table.offsetWidth)).toBeLessThanOrEqual(width)
  }
})

test('rapid sorting never displays an earlier sort response', async ({ page }) => {
  await fixture(page, async (route, url) => {
    if (url.pathname.endsWith('/players') && url.searchParams.get('order')?.startsWith('current_elo')) {
      await new Promise(resolve => setTimeout(resolve, 300))
      // Fixture continues even if the old request was canceled.
    }
  })
  await page.goto('/#/rank')
  await expect(page.locator('.main-name').first()).toHaveText('选手1')
  await page.locator('th').filter({ hasText: '活跃' }).locator('.descending').click()
  await expect(page.locator('.main-name').first()).toHaveText('选手100')
  await page.locator('th').filter({ hasText: '分数' }).locator('.descending').click()
  await page.locator('th').filter({ hasText: '活跃' }).locator('.ascending').click()
  await expect(page.locator('.main-name').first()).toHaveText('选手1')
  await page.waitForTimeout(450)
  await expect(page.locator('.main-name').nth(1)).toHaveText('选手101')
  await page.locator('th').filter({ hasText: '活跃' }).locator('.ascending').click()
  await expect(page.locator('.main-name').nth(1)).toHaveText('选手2')
  await expect(page.locator('th').filter({ hasText: '分数' })).toHaveAttribute('aria-sort', 'descending')
})

test('profile failure retries, direct ID changes reload, and missing players are explicit', async ({ page }) => {
  let fail = true
  await fixture(page, async (route, url) => {
    if (fail && url.pathname.endsWith('/players') && url.searchParams.has('id')) {
      fail = false
      await route.fulfill({ status: 503, json: { message: 'Temporary error' } })
      return true
    }
  })
  await page.goto('/#/profile/1')
  await expect(page.getByRole('alert')).toContainText('选手资料加载失败')
  await page.getByRole('button', { name: '重试加载' }).click()
  await expect(page.getByRole('heading', { name: '选手1', exact: true })).toBeVisible()
  await page.evaluate(() => { location.hash = '/profile/2' })
  await expect(page.getByRole('heading', { name: '选手2', exact: true })).toBeVisible()
  await page.evaluate(() => { location.hash = '/profile/99999' })
  await expect(page.getByText('未找到这位选手')).toBeVisible()
  await page.getByRole('button', { name: '返回排行榜' }).click()
  await expect(page).toHaveURL(/#\/rank$/)
})

test('mobile chart renders and survives zoom; layout stays within viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await fixture(page)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/#/profile/1')
  const canvas = page.locator('.chart canvas')
  await expect(canvas).toBeVisible()
  await canvas.scrollIntoViewIfNeeded()
  const bluePixels = () => canvas.evaluate(node => {
    const { data } = node.getContext('2d').getImageData(0, 0, node.width, node.height)
    let count = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 2] > data[i] + 30 && data[i + 2] > data[i + 1] + 20 && data[i + 3] > 0) count++
    }
    return count
  })
  await expect.poll(bluePixels).toBeGreaterThan(20)
  // Let the entrance animation finish before checking the zoomed curve.
  await page.waitForTimeout(1200)
  const box = await canvas.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, -150)
  await expect(canvas).toBeVisible()
  await expect.poll(bluePixels).toBeGreaterThan(20)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(errors).toEqual([])
  await page.screenshot({ path: 'test-results/profile-mobile.png', fullPage: true })
})

test('player details and honors remain usable while the chart is downloading', async ({ page }) => {
  await fixture(page)
  let releaseChart
  const chartGate = new Promise(resolve => { releaseChart = resolve })
  await page.route('**/assets/vendor-echarts-*.js', async route => {
    await chartGate
    await route.continue()
  })
  try {
    await page.goto('/#/profile/1', { waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('heading', { name: '选手1', exact: true })).toBeVisible()
    await expect(page.locator('.achievements-card')).toContainText('测试赛冠军')
    await expect(page.getByText('正在加载走势图…')).toBeVisible()
    await expect(page.locator('.chart canvas')).toHaveCount(0)
    await page.evaluate(() => { location.hash = '/profile/2' })
    await expect(page.getByRole('heading', { name: '选手2', exact: true })).toBeVisible()
    releaseChart()
    await expect(page.locator('.chart canvas')).toBeVisible()
  } finally { releaseChart() }
})

test('chart download failure does not hide player details and offers a retry', async ({ page }) => {
  await fixture(page)
  let fail = true
  await page.route('**/assets/vendor-echarts-*.js', route => fail ? route.abort() : route.continue())
  await page.goto('/#/profile/1', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: '选手1', exact: true })).toBeVisible()
  await expect(page.getByText('图表加载失败，请重试。')).toBeVisible()
  fail = false
  await page.getByRole('button', { name: '重试图表' }).click()
  await expect(page.locator('.chart canvas')).toBeVisible()
})

test('navigation intent prefetches code without fetching player data', async ({ page }) => {
  await fixture(page)
  const requests = []
  page.on('request', request => requests.push(request.url()))
  await page.goto('/')
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '排行榜' }).focus()
  await expect.poll(() => requests.some(url => /\/assets\/Leaderboard-.*\.js/.test(url))).toBe(true)
  expect(requests.some(url => /rest\/v1|vendor-echarts/.test(url))).toBe(false)
  await expect(page).not.toHaveURL(/#\/rank/)
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '排行榜' }).click()
  await expect(page.locator('.main-name').first()).toBeVisible()
  await page.locator('.main-name').first().hover()
  await expect.poll(() => requests.some(url => /vendor-echarts/.test(url))).toBe(true)
  expect(requests.some(url => /rest\/v1\/players\?.*\bid=/.test(url))).toBe(false)
  await page.locator('.main-name').first().click()
  await expect(page.getByRole('heading', { name: '选手1', exact: true })).toBeVisible()
})

test('save-data mode skips speculative route downloads', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }))
  const requests = []
  page.on('request', request => requests.push(request.url()))
  await page.goto('/')
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '排行榜' }).hover()
  await page.waitForTimeout(250)
  expect(requests.some(url => /\/assets\/Leaderboard-/.test(url))).toBe(false)
})

test('fixed formulas render without external scripts or fonts, including mobile dark mode', async ({ page }) => {
  const external = []
  await page.route('**/*', route => {
    if (new URL(route.request().url()).hostname !== '127.0.0.1') {
      external.push(route.request().url())
      return route.abort()
    }
    return route.continue()
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/info')
  await expect(page.locator('.math-formula svg')).toHaveCount(4)
  for (const svg of await page.locator('.math-formula svg').all()) {
    await expect(svg).toHaveAttribute('aria-label', /[ERS]_A/)
    await expect(svg).toBeVisible()
  }
  await page.getByRole('button', { name: '切换到深色模式' }).click()
  await page.locator('#formula-card').scrollIntoViewIfNeeded()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(external).toEqual([])
  await page.screenshot({ path: 'test-results/formulas-mobile-dark.png', fullPage: true })
})

test('a direct event visit preloads one catalog and shares it with profiles', async ({ page }) => {
  const requests = []
  page.on('request', request => requests.push(new URL(request.url())))
  await fixture(page)
  await page.goto('/#/events')
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.locator('.event-detail')).toHaveCount(0)
  const catalogs = () => requests.filter(url => url.pathname.endsWith('/data/events.json'))
  const queries = () => requests.filter(url => url.pathname.includes('/rest/v1/'))
  expect(queries()).toHaveLength(0)
  expect(catalogs()).toHaveLength(1)
  expect(catalogs()[0].searchParams.get('v')).toMatch(/^[a-f0-9]{12}$/)
  await page.getByRole('article').getByRole('button').click()
  await page.getByRole('link', { name: '选手1', exact: true }).click()
  await expect(page.locator('.name')).toHaveText('选手1')
  await expect(page.locator('.team-tag')).toHaveText('测试团体')
  await expect(page.locator('.chart canvas')).toBeVisible()
  expect(catalogs()).toHaveLength(1)
  expect(queries().map(url => url.pathname)).toEqual(['/rest/v1/players'])
})

test('in-app navigation starts the catalog before the view and never on hover', async ({ page }) => {
  const calls = []
  page.on('request', request => {
    if (request.url().includes('data/events.json')) calls.push(request.url())
  })
  await fixture(page)
  let release
  const hold = new Promise(done => { release = done })
  await page.route('**/assets/Events-*.js', async route => {
    await hold
    await route.continue()
  })
  await page.goto('/')
  const link = page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '赛事' })
  await link.hover()
  await page.waitForTimeout(160)
  expect(calls).toHaveLength(0)
  try {
    await link.click()
    await expect.poll(() => calls.length).toBe(1)
    await expect(page.locator('.event-title')).toHaveCount(0)
  } finally {
    release()
  }
  await expect(page.locator('.event-title')).toHaveCount(1)
  expect(calls).toHaveLength(1)
})
