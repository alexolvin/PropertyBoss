// Last modified: 2026-12-13
// PB-42 — контейнер поля поиска := Valuo. Probe 12.13 (4 комбинации
// valuo/pb × desktop 1440×900 / mobile 375×667):
//   Valuo: поле — видимая белая pill: bg #fff, inset-ring 1px #e5ebf2,
//     тень 0 1px 2px rgba(0,0,0,0.05), radius 30px (desktop, h56) /
//     20px (mobile, h36), placeholder #9bb9c4 14px.
//   PB (до правки): borderless — bg-transparent, без ring/тени,
//     placeholder muted-foreground 16px. Claim PB task1 §1
//     «borderless-поле как у Valuo» опровергнут probe-ом.
// Правка PB-42: .map-search — rounded-full + bg-card + shadow
//   [inset 0 0 0 1px var(--border), 0 1px 2px rgba(0,0,0,0.05)];
//   ring — var(--border) (Valuo grey-light #e5ebf2 ≈ #dcdee3 в light,
//   адаптивен в dark). Placeholder — токен --pb-search-placeholder:
//   light #647980 (4.58:1 на белом card; Valuo #9bb9c4 = 2.07:1 —
//   не проходит AA, прецедент затемнения --pb-claim-fg PB-8), dark —
//   Valuo-токен #9bb9c4 (8.50:1). Верстка ряда 2 (PB task1 §1 —
//   решение владельца) не меняется; геометрия инвариантна (bg/radius/
//   shadow — визуальные слои, box-model не тронут) — CLS-safe (U15).
// Приёмка: контейнер виден на 1440 и 375 (bg/radius/shadow-ring/тень),
//   placeholder — тема-зависимая Valuo-гамма, ring адаптивен в dark,
//   input жив (автодополнение — регрессия PB1/PB4/PB6/PB7).
import { test, expect, type Page } from '@playwright/test'

if (!process.cwd().includes('web')) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

function pinRu(page: Page) {
  page.addInitScript(() => localStorage.setItem('pb.locale', 'ru'))
}

const META = {
  currencies: [{ code: 'CZK', exponent: 2 }],
  countries: ['CZ'],
  market_currencies: { CZ: 'CZK' },
  deal_types: ['sale', 'rent'],
  fx_last_rate_date: null,
  map: {
    style_url: 'https://tiles.openfreemap.org/styles/positron',
    points_max: 500,
    default_lng: 14.4,
    default_lat: 50.05,
    default_zoom: 11,
    zone_color_min_n: 30,
  },
}

const PPSM = {
  n: 120,
  avg_minor: 152000,
  median_minor: 140000,
  min_minor: 95000,
  max_minor: 260000,
  ppsm_p02_minor: 105000,
  ppsm_p98_minor: 240000,
  currency: 'CZK',
}

const MAP = {
  mode: 'points',
  total: 1,
  points: [
    {
      id: 1,
      lat: 50.051,
      lng: 14.441,
      dev_class: 'below',
      has_valuation: true,
      price_minor: 850000000,
      currency: 'CZK',
      area_sqm: 54,
      ppsm_minor: 15740741,
    },
  ],
  cells: [],
  areas: [],
  ppsm_stats: PPSM,
}

const GEO = {
  results: [
    { display_name: 'Václavské náměstí, Praha', lat: 50.081, lng: 14.427, type: 'square' },
    { display_name: 'Pařížská 15, Praha', lat: 50.09, lng: 14.42, type: 'street' },
  ],
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

function mockPB42(page: Page) {
  void page.route('**/tiles.openfreemap.org/**', (route) => {
    if (route.request().url().includes('/styles/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MIN_STYLE) })
    }
    return route.fulfill({ status: 204, body: '' })
  })
  void page.route('**/api/**', (route) => {
    const u = new URL(route.request().url())
    const p = u.pathname.replace(/\/+$/, '')
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    if (p.endsWith('/api/meta')) return json(META)
    if (p.endsWith('/api/geocode')) return json(GEO)
    if (p.endsWith('/api/objects/map')) return json(MAP)
    if (p.endsWith('/api/objects/map/stats')) {
      const st = MAP.ppsm_stats
      return json({ n: st.n, p02_minor: st.ppsm_p02_minor, p98_minor: st.ppsm_p98_minor, currency: st.currency })
    }
    if (p.endsWith('/api/objects')) return json({ total: 1, page: 1, per_page: 50, objects: [] })
    if (p.includes('/api/zones/geojson')) return json({ type: 'FeatureCollection', features: [] })
    return route.fulfill({ status: 404, body: 'no' })
  })
}

// Проекты матрицы: <width>-<scheme>-<locale> (прецедент ui.spec.ts) —
// цветовые утверждения тема-зависимы.
function projectScheme(testInfo: { project: { name: string } }): 'light' | 'dark' {
  return testInfo.project.name.split('-')[1] as 'light' | 'dark'
}

const CARD_BG = { light: 'rgb(255, 255, 255)', dark: 'rgb(22, 25, 30)' } as const
const PLACEHOLDER = { light: 'rgb(100, 121, 128)', dark: 'rgb(155, 185, 196)' } as const

// Контейнер: bg-card + pill-radius + inset-ring + тень (Valuo probe).
async function expectSearchContainer(page: Page, scheme: 'light' | 'dark') {
  const st = await page.locator('.map-search').evaluate((el) => {
    const s = getComputedStyle(el)
    return { bg: s.backgroundColor, radius: parseFloat(s.borderRadius), shadow: s.boxShadow }
  })
  expect(st.bg, 'фон контейнера поиска = card').toBe(CARD_BG[scheme])
  expect(st.radius, 'radius — pill (rounded-full ≥ 20px)').toBeGreaterThanOrEqual(20)
  expect(st.shadow, 'inset-ring 1px (Valuo ring)').toContain('inset')
  expect(st.shadow, 'ring — 1px').toContain('1px')
  expect(st.shadow, 'тень 0 1px 2px (Valuo drop)').toContain('0px 1px 2px')
}

test.describe('desktop 1440×900', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('PB42-1: контейнер поиска — bg-card + pill + inset-ring + тень', async ({ page }, testInfo) => {
    pinRu(page)
    mockPB42(page)
    await page.goto('/')
    await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
    await expectSearchContainer(page, projectScheme(testInfo))
  })

  test('PB42-2: placeholder — Valuo-гамма (light: затемнённый #647980)', async ({ page }, testInfo) => {
    pinRu(page)
    mockPB42(page)
    await page.goto('/')
    await page.waitForSelector('.map-search input', { timeout: 20_000 })
    const color = await page
      .locator('.map-search input')
      .evaluate((el) => getComputedStyle(el, '::placeholder').color)
    // light: #647980 = 4.58:1 на белом card (Valuo #9bb9c4 = 2.07:1 —
    // AA-fail, затемнение по прецеденту --pb-claim-fg PB-8);
    // dark: Valuo-токен #9bb9c4 = 8.50:1 на #16191e.
    expect(color).toBe(PLACEHOLDER[projectScheme(testInfo)])
  })
})

test.describe('mobile 375×667', () => {
  test.use({ viewport: { width: 375, height: 667 } })

  test('PB42-3: контейнер поиска виден и на 375 (mobile truth: Valuo pill)', async ({ page }, testInfo) => {
    pinRu(page)
    mockPB42(page)
    await page.goto('/')
    await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
    await expectSearchContainer(page, projectScheme(testInfo))
  })
})

test.describe('dark theme', () => {
  test.use({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' })

  test('PB42-4: dark — placeholder Valuo-токен #9bb9c4, ring адаптивен', async ({ page }) => {
    pinRu(page)
    mockPB42(page)
    await page.goto('/')
    await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
    const ph = await page
      .locator('.map-search input')
      .evaluate((el) => getComputedStyle(el, '::placeholder').color)
    // #9bb9c4 = 8.50:1 на тёмном card #16191e (Valuo-токен без затемнения).
    expect(ph).toBe('rgb(155, 185, 196)')
    const shadow = await page.locator('.map-search').evaluate((el) => getComputedStyle(el).boxShadow)
    // --border dark #2d3644 — ring адаптивен (не фиксированный Valuo grey-light).
    expect(shadow).toContain('rgb(45, 54, 68)')
  })
})

test('PB42-5: input жив — ввод + автодополнение (регрессия PB1/PB4/PB6/PB7)', async ({ page }) => {
  pinRu(page)
  mockPB42(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  const input = page.locator('.map-search input')
  await expect(input).toHaveAttribute('role', 'combobox')
  await input.fill('Praha')
  await expect(page.locator('#pb-ac-list [role="option"]')).toHaveCount(2)
})