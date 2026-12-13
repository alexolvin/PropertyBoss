// PB-47 — wide-колонка трёх слоёв (решение владельца 13.12): слои
// список/модели/настройки на ≥xl получают широкую колонку как экран
// объекта (main.object-main, 60rem — прецедент PB-46/AppShell wideMode);
// строки списка — одна колонка; tabbar и mobile не трогаются.
// Экран децилей (#/models/calibration/…) в scope не входит — остаётся
// узкой колонкой (30rem) на всех вьюпортах.
// Приёмка:
// 1. desktop 1440×900: main 960px по центру (x=240) на #/list, #/models,
//    #/settings; tabbar 1440×44; строки списка одной колонкой (одинаковый
//    x), ширина строки 928;
// 2. desktop: #/models/calibration/CZ/sale — main 480px (scope-lock);
// 3. mobile 390×844: main = вьюпорт (max-width 480 не действует), tabbar
//    на месте, горизонтального скролла нет (doc scrollWidth = вьюпорт).
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

if (!fs.existsSync(path.join(process.cwd(), 'playwright.config.ts'))) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

const isRu = (testInfo: TestInfo) => testInfo.project.name.endsWith('-ru')
function pinLocale(page: Page, testInfo: TestInfo) {
  page.addInitScript((l) => localStorage.setItem('pb.locale', l), isRu(testInfo) ? 'ru' : 'en')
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
    default_lng: 14.43,
    default_lat: 50.08,
    default_zoom: 16,
    zone_color_min_n: 30,
  },
}

const OBJ_ITEM = {
  id: 201,
  country: 'CZ',
  deal_type: 'sale',
  zone_id: 11,
  zone_name: 'Praha 7',
  zone_level: 'municipality',
  zone_source: 'test',
  title: null,
  address: 'Výstaviště 391, Praha 7 - Bubeneč',
  attributes: {},
  attributes_unmapped: null,
  area_sqm: 62,
  rooms: 3,
  property_type: 'flat',
  seller_type: 'agency',
  seller_name: 'Test Reality',
  price_minor: 750000000,
  currency: 'CZK',
  price_display: null,
  valuation: {
    price_deviation: 0.289,
    interval_low_minor: 600000000,
    interval_high_minor: 900000000,
    model_version: 'hedonic-ridge-v5',
    sample_size: 5170,
    r_squared: 0.466,
    zone_fallback: false,
    null_reason: null,
  },
  not_modeled: false,
  hazard: null,
  status: 'active',
  delisted_reason: null,
  first_seen_at: '2026-12-01T00:00:00Z',
  last_seen_at: '2026-12-08T00:00:00Z',
  delisted_at: null,
  price_trend: null,
  price_history: [],
  listings: [],
  description_original: null,
  cover_photo: null,
  photos: [],
  lat: 50.081,
  lng: 14.43,
  geo_confidence: 'street',
  geom_kind: 'point',
}

const MODELS = {
  pairs: [
    {
      country: 'CZ',
      deal_type: 'sale',
      object_count: 221,
      deviation: {
        n_with_deviation: 200,
        n_valued: 221,
        r_squared: 0.466,
        sample_size: 5170,
        dominant_reason: null,
      },
      liquidity: {
        status: 'uncalibrated',
        n_completed_events: 3,
        min_events: 50,
        model_version: null,
        reject_reason: 'few_events',
        calibration: null,
      },
    },
  ],
  sources: [
    {
      id: 1,
      name: 'Test source',
      state: 'active',
      last_complete_scan_at: '2026-12-08T00:00:00Z',
    },
  ],
}

function mockPB47(page: Page) {
  void page.route('**/api/**', async (route) => {
    const p = new URL(route.request().url()).pathname.replace(/\/+$/, '')
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    if (p.endsWith('/api/meta')) return json(META)
    if (p.endsWith('/api/objects'))
      return json({
        total: 2,
        page: 1,
        per_page: 20,
        objects: [OBJ_ITEM, { ...OBJ_ITEM, id: 202, address: 'Milotická 12, Praha 6' }],
      })
    if (p.endsWith('/api/models')) return json(MODELS)
    if (p.endsWith('/api/search-configs')) return json([])
    if (p.startsWith('/api/attribute-registry')) return json([])
    return route.fulfill({ status: 404, body: 'no' })
  })
}

async function cssOf(page: Page, selector: string, prop: string): Promise<string> {
  return page
    .locator(selector)
    .first()
    .evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop)
}

// Desktop-вьюпорт probe'а (live Valuo 1440×900).
async function toDesktop(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(300)
}

const WIDE = ['list', 'models', 'settings'] as const

test.describe('PB-47 — wide-колонка трёх слоёв на desktop', () => {
  // Пункт 1: три слоя на 1440×900 — main 960px по центру, tabbar 1440×44.
  for (const route of WIDE) {
    test(`PB47-1/${route}: desktop — main 960 по центру + tabbar`, async ({ page }, testInfo) => {
      pinLocale(page, testInfo)
      mockPB47(page)
      await toDesktop(page)
      await page.goto(`/#/${route}`)
      await page.waitForSelector('main.object-main', { timeout: 10_000 })
      const mb = await page.locator('main.object-main').boundingBox()
      expect(mb).not.toBeNull()
      expect(Math.round(mb!.width)).toBe(960) // 60rem
      expect(Math.round(mb!.x)).toBe(240) // (1440-960)/2
      const tb = await page.locator('.tabbar').boundingBox()
      expect(tb).not.toBeNull()
      expect(Math.round(tb!.width)).toBe(1440)
      expect(Math.round(tb!.height)).toBe(44)
      const scroll = await page.evaluate(() => document.documentElement.scrollWidth)
      expect(scroll).toBe(1440)
    })
  }

  // Пункт 1b: строки списка — одна колонка (одинаковый x) на 928px.
  test('PB47-2/list: строки списка — одна колонка', async ({ page }, testInfo) => {
    pinLocale(page, testInfo)
    mockPB47(page)
    await toDesktop(page)
    await page.goto('/#/list')
    await page.waitForSelector('main .row', { timeout: 10_000 })
    const xs = await page.locator('main .row').evaluateAll((els) =>
      els.slice(0, 4).map((el) => Math.round(el.getBoundingClientRect().x)),
    )
    expect(xs.length).toBeGreaterThan(1)
    expect(new Set(xs).size).toBe(1) // все строки одной колонкой
    const rw = await page.locator('main .row').first().evaluate((el) => Math.round(el.getBoundingClientRect().width))
    expect(rw).toBe(928) // 960 - 2*16 padding
    expect(await cssOf(page, 'main .object-list', 'column-count')).toBe('auto')
  })

  // Пункт 2: экран децилей в scope не входит — узкая колонка (30rem).
  test('PB47-3/calibration: desktop — main остаётся 480px', async ({ page }, testInfo) => {
    pinLocale(page, testInfo)
    mockPB47(page)
    await toDesktop(page)
    await page.goto('/#/models/calibration/CZ/sale')
    await page.waitForSelector('main', { timeout: 10_000 })
    expect(await cssOf(page, 'main', 'max-width')).toBe('480px')
    await expect(page.locator('main.object-main')).toHaveCount(0)
  })

  // Пункт 3: mobile 390×844 — инвариант: main = вьюпорт, tabbar на месте,
  // горизонтального скролла нет.
  test('PB47-4: mobile — колонка не меняется', async ({ page }, testInfo) => {
    pinLocale(page, testInfo)
    mockPB47(page)
    await page.setViewportSize({ width: 390, height: 844 })
    for (const route of WIDE) {
      await page.goto(`/#/${route}`)
      await page.waitForSelector('main.object-main', { timeout: 10_000 })
      const mb = await page.locator('main.object-main').boundingBox()
      expect(mb).not.toBeNull()
      expect(Math.round(mb!.width)).toBe(390) // вьюпорт, не 480
      expect(await cssOf(page, 'main.object-main', 'max-width')).toBe('480px')
      await expect(page.locator('.tabbar')).toBeVisible()
      const scroll = await page.evaluate(() => document.documentElement.scrollWidth)
      expect(scroll).toBe(390)
    }
  })
})