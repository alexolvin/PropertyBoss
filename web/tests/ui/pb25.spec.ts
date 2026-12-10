// Last modified: 2026-12-10
// PB-22 §5 — onboarding-карточка «Inzerát» (task-22-design §5):
// 1. Первый визит: карточка по центру затемнённой карты (инк-вуаль),
//    заголовок/чипы «7,7 mil. Kč»/«15,5 mil. Kč»/текст/кнопки
//    Předchozí (disabled, первый шаг)/Další (green-пилюля);
// 2. Escape и «Další» закрывают карточку и пишут флаг localStorage
//    «pb.onboardingInzerat»; повторный визит карточку не показывает —
//    карта свободна (пины кликабельны, сайдбар открывается);
// 3. Инвариантный слой (storageState конфиг-флага) не видит карточку —
//    регрессия §2/§3/§4-спеков.
// Мок-слой — как в PB-22/§4 (перехват **/api/** и tiles; три
// municipal-полигона вокруг центра Праги при z16).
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

// Первый визит: флаг «просмотрено» снимается один раз на контекст
// (sessionStorage-страховка: после goto/релоада флаг закрытия остаётся).
function cleanFirstVisit(page: Page) {
  page.addInitScript(() => {
    if (!sessionStorage.getItem('pb25-cleaned')) {
      localStorage.removeItem('pb.onboardingInzerat')
      sessionStorage.setItem('pb25-cleaned', '1')
    }
  })
}

const META16 = {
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

const GEO = {
  results: [{ display_name: 'Václavské náměstí, Praha', lat: 50.081, lng: 14.427, type: 'square' }],
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

const DISTS16 = [
  { zone_id: 11, count: 120, dev_class: 'above', mixed: false, ppsm_minor: 15000000, avg_price_minor: null },
  { zone_id: 12, count: 3, dev_class: 'near', mixed: false, ppsm_minor: 9000000, avg_price_minor: null },
  { zone_id: 13, count: 0, dev_class: null, mixed: false, ppsm_minor: null, avg_price_minor: null },
]

const MUNI16 = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { id: 11, name: 'Praha 5' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [14.425, 50.078],
          [14.435, 50.078],
          [14.435, 50.084],
          [14.425, 50.084],
          [14.425, 50.078],
        ]],
      },
    },
    {
      type: 'Feature',
      properties: { id: 12, name: 'Praha 6' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [14.425, 50.072],
          [14.435, 50.072],
          [14.435, 50.078],
          [14.425, 50.078],
          [14.425, 50.072],
        ]],
      },
    },
    {
      type: 'Feature',
      properties: { id: 13, name: 'Praha 1' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [14.425, 50.084],
          [14.435, 50.084],
          [14.435, 50.09],
          [14.425, 50.09],
          [14.425, 50.084],
        ]],
      },
    },
  ],
}

const ZONE11 = {
  zone: {
    id: 11,
    country: 'CZ',
    level: 'municipality',
    name: 'Praha 5',
    external_code: null,
    parent_name: null,
    source: 'test',
  },
  n_objects: 120,
  median_price_minor: 75000000,
  avg_price_minor: 90000000,
  avg_ppsm_minor: 15000000,
  currency: 'CZK',
  trend_down_share: 0.25,
  trend_reason: null,
  trend_n: 40,
  zone_color_min_n: 30,
}

const objBase = {
  country: 'CZ',
  deal_type: 'sale',
  zone_level: 'municipality',
  zone_source: 'test',
  title: null,
  attributes: null,
  attributes_unmapped: null,
  price_minor: null,
  currency: 'CZK',
  price_display: null,
  valuation: null,
  not_modeled: false,
  hazard: null,
  status: 'active',
  delisted_reason: null,
  first_seen_at: '2026-12-01T00:00:00Z',
  last_seen_at: '2026-12-08T00:00:00Z',
  delisted_at: null,
  geo_confidence: 'street',
  geom_kind: 'point',
}

const OBJS = {
  total: 1,
  page: 1,
  per_page: 200,
  objects: [
    {
      ...objBase,
      id: 101,
      zone_id: 11,
      zone_name: 'Praha 5',
      address: 'Výstaviště 391, Praha 7 - Bubeneč',
      area_sqm: 62,
      rooms: 3,
      property_type: 'flat',
      lat: 50.081,
      lng: 14.43,
    },
  ],
}

const FX = {
  map: {
    mode: 'cells',
    total: 123,
    points: [],
    cells: [],
    areas: [],
    districts: DISTS16,
    districts_all: DISTS16,
    regions: [],
    regions_all: [],
    ppsm_stats: PPSM,
  },
}

function mockPB25(page: Page) {
  void page.route('**/tiles.openfreemap.org/**', (route) => {
    if (route.request().url().includes('/styles/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MIN_STYLE) })
    }
    return route.fulfill({ status: 204, body: '' })
  })
  void page.route('**/api/**', (route) => {
    const p = new URL(route.request().url()).pathname.replace(/\/+$/, '')
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    if (p.endsWith('/api/meta')) return json(META16)
    if (p.endsWith('/api/geocode')) return json(GEO)
    if (p.endsWith('/api/objects/map')) return json(FX.map)
    if (p.includes('/api/zones/geojson')) return json(MUNI16)
    if (/^\/api\/zones\/\d+$/.test(p)) return json(ZONE11)
    if (p.endsWith('/api/objects')) return json(OBJS)
    return route.fulfill({ status: 404, body: 'no' })
  })
}

async function openMap(page: Page, testInfo: TestInfo, firstVisit: boolean): Promise<void> {
  if (firstVisit) cleanFirstVisit(page)
  pinLocale(page, testInfo)
  mockPB25(page)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

// computed-style одного свойства у первого совпавшего элемента.
async function cssOf(page: Page, selector: string, prop: string): Promise<string> {
  return page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop)
}

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Inzerát' })

test.describe('PB-22 §5 — onboarding-карточка «Inzerát»', () => {
  // Пункт 1: первый визит — карточка по центру затемнённой карты;
  // чипы/текст/кнопки по спецификации §5; палитра из токенов §4.
  test('PB25-1: первый визит — карточка на затемнённой карте', async ({ page }, testInfo) => {
    await openMap(page, testInfo, true)
    const dlg = dialog(page)
    await expect(dlg).toBeVisible({ timeout: 10_000 })
    // Вуаль затемняет карту: rgba(15,40,48,0.5) (ink-прецедент §3).
    expect(await cssOf(page, '.map-modal-backdrop', 'background-color')).toBe('rgba(15, 40, 48, 0.5)')
    // Карточка — белая поверхность Valuo по центру вьюпорта.
    expect(await cssOf(page, '.map-modal-card', 'background-color')).toBe('rgb(255, 255, 255)')
    const card = page.locator('.map-modal-card')
    const bb = await card.boundingBox()
    const vp = page.viewportSize()!
    expect(bb!.x).toBeGreaterThanOrEqual(0)
    expect(bb!.x + bb!.width).toBeLessThanOrEqual(vp.width)
    // Заголовок, чипы и текст — вербатим §5.
    await expect(page.locator('.map-modal-title')).toHaveText('Inzerát')
    expect(await cssOf(page, '.map-modal-title', 'font-size')).toBe('28px')
    await expect(page.locator('.map-modal-chip').nth(0)).toContainText('7,7 mil. Kč')
    await expect(page.locator('.map-modal-chip').nth(1)).toContainText('15,5 mil. Kč')
    // Чип: серая подложка + red-light иконка (токены §4).
    expect(await cssOf(page, '.map-modal-chip', 'background-color')).toBe('rgb(229, 235, 242)')
    expect(await cssOf(page, '.map-modal-chip-ico', 'background-color')).toBe('rgb(255, 117, 133)')
    await expect(page.locator('.map-modal-text')).toHaveText(
      'Červeně zobrazujeme nemovitosti, které jsou momentálně na prodej. Prohlédněte si detail inzerátu.',
    )
    // Кнопки: «Předchozí» disabled (первый шаг), «Další» — green-пилюля.
    await expect(page.locator('.map-modal-prev')).toBeDisabled()
    const next = page.locator('.map-modal-next')
    await expect(next).toBeEnabled()
    expect(await cssOf(page, '.map-modal-next', 'background-color')).toBe('rgb(0, 211, 127)')
    // Фокус-ловушка: первый фокусируемый — «Další» (Předchozí disabled).
    expect(await page.evaluate(() => document.activeElement?.textContent ?? '')).toContain('Další')
    // Escape закрывает и пишет флаг первого визита.
    await page.keyboard.press('Escape')
    await expect(dlg).toHaveCount(0)
    expect(await page.evaluate(() => localStorage.getItem('pb.onboardingInzerat'))).toBe('1')
  })

  // Пункт 2: закрытие «Další» — карта не блокируется: пины кликабельны,
  // сайдбар открывается; релоад карточку не возвращает (флаг жив).
  test('PB25-2: «Další» закрывает — карта свободна', async ({ page }, testInfo) => {
    await openMap(page, testInfo, true)
    await expect(dialog(page)).toBeVisible({ timeout: 10_000 })
    await page.locator('.map-modal-next').click()
    await expect(dialog(page)).toHaveCount(0)
    expect(await page.evaluate(() => localStorage.getItem('pb.onboardingInzerat'))).toBe('1')
    // Карта жива: estimate-пины кликабельны, сайдбар открывается (§3).
    await expect(page.locator('.map-pin-estimate')).toHaveCount(2, { timeout: 20_000 })
    await page.locator('.map-pin-estimate').first().click()
    await expect(page.locator('.map-sidebar')).toBeVisible({ timeout: 10_000 })
    // Релоад: карточка не возвращается (sessionStorage-страховка initScript
    // не снимает уже записанный флаг закрытия).
    await page.reload()
    await page.waitForSelector('.map-canvas', { timeout: 20_000 })
    await expect(dialog(page)).toHaveCount(0)
  })

  // Пункт 3: повторный визит (storageState конфиг-флага — как у
  // инвариантного слоя) — карточки нет, карта свободна.
  test('PB25-3: повторный визит — без карточки', async ({ page }, testInfo) => {
    await openMap(page, testInfo, false)
    await expect(dialog(page)).toHaveCount(0)
    await expect(page.locator('.map-pin-estimate')).toHaveCount(2, { timeout: 20_000 })
    await page.locator('.map-pin-estimate').first().click()
    await expect(page.locator('.map-sidebar')).toBeVisible({ timeout: 10_000 })
  })
})