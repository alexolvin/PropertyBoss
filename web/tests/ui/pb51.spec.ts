// Last modified: 2026-12-14
// PB-51 — счётчики в i18n-интерполяции := human-форма с группировкой тысяч
// по локали. Truth: probe pb51
// `.a/reports/pb51_count_grouping_2026-12-14/` — prod ModelsPage
// «5170 из 8219» / «5170 of 8219», ObjectPage «Выборка: n=5170» /
// «Sample: n=5170», ListPage «n=5170, зона: родительский» — машинная
// форма, тогда как соседние числа тех же экранов human («112 528»,
// «5 329», «1 268 802 CZK», «2 950 000 CZK»). Стандарт — U23 «без
// машинной формы» и convention файла: число идёт через toLocaleString
// (шапка списка, qualityRows, r2_line), i18n — только за слово.
// Приёмка PB51-1..3 (все 12 проектных вьюпортов): группировка ru (NBSP)
// и en (запятая) в dev_some / liq_* / sample_line / hazard_events /
// dev_meta; машинной формы нет; регрессия уже-группированных чисел.
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

if (!fs.existsSync(path.join(process.cwd(), 'playwright.config.ts'))) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

const T = '2026-09-08T12:30:00Z'

const MODELS = {
  pairs: [
    {
      country: 'CZ',
      deal_type: 'sale',
      object_count: 112528,
      deviation: {
        n_valued: 8219,
        n_with_deviation: 5170,
        dominant_reason: null,
        model_version: 'hedonic-ridge-v5',
        r_squared: 0.466,
        sample_size: 5329,
        n_zone_fallback: 0,
      },
      liquidity: {
        model_version: 'hedonic-ridge-v5',
        status: 'insufficient_history',
        reject_reason: null,
        horizon_days: 30,
        min_events: 1500,
        n_completed_events: 950,
        brier_score: null,
        c_index: null,
        max_calib_dev: null,
        calibration: [],
        computed_at: T,
      },
    },
    {
      country: 'CZ',
      deal_type: 'rent',
      object_count: 46665,
      deviation: null,
      liquidity: {
        model_version: 'hedonic-ridge-v5',
        status: 'published',
        reject_reason: null,
        horizon_days: 30,
        min_events: 100,
        n_completed_events: 1234,
        brier_score: null,
        c_index: null,
        max_calib_dev: null,
        calibration: [],
        computed_at: T,
      },
    },
  ],
  sources: [],
}

const OBJ = {
  id: 201,
  country: 'CZ',
  deal_type: 'sale',
  zone_id: 11,
  zone_name: 'Praha 5',
  zone_level: 'municipality',
  zone_source: 'test',
  title: null,
  address: 'Litovolská 3, Praha 5',
  attributes: {},
  attributes_unmapped: null,
  area_sqm: 45,
  rooms: 3,
  property_type: 'flat',
  seller_type: 'agency',
  seller_name: 'Test Reality',
  price_minor: 420000000,
  currency: 'CZK',
  price_display: null,
  valuation: {
    model_version: 'hedonic-ridge-v5',
    price_deviation: 0.289,
    null_reason: null,
    predicted_price_minor: null,
    interval_low_minor: 600000000,
    interval_high_minor: 900000000,
    sample_size: 5170,
    r_squared: 0.466,
    zone_fallback: false,
    computed_at: T,
  },
  not_modeled: false,
  hazard: {
    horizon_days: 30,
    probability: 0.12,
    null_reason: null,
    model_version: 'hedonic-ridge-v5',
    events_in_training: 2500,
    computed_at: T,
  },
  status: 'active',
  delisted_reason: null,
  first_seen_at: '2026-12-01T00:00:00Z',
  last_seen_at: '2026-12-08T00:00:00Z',
  delisted_at: null,
  price_trend: null,
  price_history: [
    { price_minor: 700000000, currency: 'CZK', change_at: '2026-11-01T00:00:00Z' },
    { price_minor: 420000000, currency: 'CZK', change_at: '2026-12-08T00:00:00Z' },
  ],
  listings: [],
  description_original: null,
  cover_photo: null,
  photos: [],
  lat: 50.084,
  lng: 14.432,
  geo_confidence: 'street',
  geom_kind: 'point',
}

function mockPB51(page: Page) {
  void page.route('**/api/**', async (route) => {
    const p = new URL(route.request().url()).pathname.replace(/\/+$/, '')
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    // meta.currencies читают ObjectPage/ListPage (exponent для formatMoney) —
    // пустой мок роняет рендер (meta.currencies.find от undefined).
    if (p.endsWith('/api/meta'))
      return json({
        currencies: [{ code: 'CZK', exponent: 2 }],
        countries: ['CZ'],
        market_currencies: { CZ: 'CZK' },
        deal_types: ['sale', 'rent'],
        fx_last_rate_date: null,
      })
    if (p.endsWith('/api/models')) return json(MODELS)
    const m = /^\/api\/objects\/(\d+)$/.exec(p)
    if (m) return json(OBJ)
    if (p.endsWith('/api/objects'))
      return json({ total: 1, page: 1, per_page: 200, objects: [OBJ] })
    return route.fulfill({ status: 404, body: 'no' })
  })
}

const isRu = (testInfo: TestInfo) => testInfo.project.name.endsWith('-ru')
function pinLocale(page: Page, testInfo: TestInfo) {
  page.addInitScript((l) => localStorage.setItem('pb.locale', l), isRu(testInfo) ? 'ru' : 'en')
}

// Группировка тысяч: ru — неразрывный пробел (U+00A0), en — запятая.
const grp = (ru: boolean) => (ru ? '[\\s\\u00A0]' : ',')

test('PB51-1: ModelsPage — счётчики dev/liq с группировкой тысяч', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  const ru = isRu(testInfo)
  const G = grp(ru)
  mockPB51(page)
  await page.goto('/#/models')
  await page.waitForSelector('.pair-name', { timeout: 20_000 })

  const saleCard = page.locator('section > div').nth(0)
  // dev_some: «5 170 из 8 219» (ru) / «5,170 of 8,219» (en)
  await expect(saleCard).toContainText(
    ru ? new RegExp(`5${G}170${G}из${G}8${G}219`) : /5,170 of 8,219/,
  )
  // liq_insufficient: «950 из 1 500» / «950 of 1,500»
  await expect(saleCard).toContainText(
    ru ? new RegExp(`950${G}из${G}1${G}500`) : /950 of 1,500/,
  )
  // Машинная форма счётчиков отсутствует в карточке пары.
  await expect(saleCard).not.toContainText('5170')
  await expect(saleCard).not.toContainText('8219')
  await expect(saleCard).not.toContainText('1500')

  // liq_published (rent-пара): «1 234» / «1,234»
  const rentCard = page.locator('section > div').nth(1)
  await expect(rentCard).toContainText(ru ? new RegExp(`1${G}234`) : /1,234/)
  await expect(rentCard).not.toContainText('1234')

  // Регрессия: уже-группированные числа тех же экранов не тронуты
  // (object_count в карточке пары; sample_size — в секции качества).
  await expect(saleCard).toContainText(ru ? new RegExp(`112${G}528`) : /112,528/)
  const qualitySection = page.locator('section').nth(1)
  await expect(qualitySection).toContainText(ru ? new RegExp(`5${G}329`) : /5,329/)
})

test('PB51-2: ObjectPage — sample_line и hazard_events с группировкой', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  const ru = isRu(testInfo)
  const G = grp(ru)
  mockPB51(page)
  await page.goto('/#/objects/201')
  await page.waitForSelector('section', { timeout: 20_000 })

  // sample_line: «Выборка: n=5 170» / «Sample: n=5,170»
  await expect(page.locator('body')).toContainText(
    ru ? new RegExp(`Выборка: n=5${G}170`) : /Sample: n=5,170/,
  )
  // hazard_events: «Событий в обучении: 2 500» / «Events in training: 2,500»
  await expect(page.locator('body')).toContainText(
    ru ? new RegExp(`Событий в обучении: 2${G}500`) : /Events in training: 2,500/,
  )
  // Машинная форма отсутствует.
  await expect(page.locator('body')).not.toContainText('n=5170')
  await expect(page.locator('body')).not.toContainText(': 2500')

  // Регрессия: r2_line и интервал в human-формате (не тронуты).
  await expect(page.locator('body')).toContainText(ru ? /R²: 0,466/ : /R²: 0\.466/)
})

test('PB51-3: ListPage — dev_meta с группировкой тысяч', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  const ru = isRu(testInfo)
  const G = grp(ru)
  mockPB51(page)
  await page.goto('/#/list')
  await page.waitForSelector('.row', { timeout: 20_000 })

  // dev_meta: «n=5 170» / «n=5,170»
  await expect(page.locator('.dev-meta-list').first()).toContainText(
    ru ? new RegExp(`n=5${G}170`) : /n=5,170/,
  )
  await expect(page.locator('body')).not.toContainText('n=5170')

  // Регрессия: цена строки в human-формате (не тронута): 420000000 minor
  // при exponent 2 → «4 200 000 CZK» (ru) / «CZK 4,200,000» (en).
  await expect(page.locator('body')).toContainText(
    ru ? new RegExp(`4${G}200${G}000`) : /4,200,000/,
  )
})