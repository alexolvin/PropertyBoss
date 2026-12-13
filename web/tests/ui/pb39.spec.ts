// PB-39 — estimate-чип zone-пина := Valuo js-pin-estimate (директива
// владельца 13.12: «следующий пункт аудита — любой оставшийся
// паритетный дефект»). Truth из live-DOM Valuo (probe 13.12, z16 Прага,
// .a/reports/pb39_audit_probe_2026-12-13/valuo_estimate_chip.json):
//  • тайл: w-[22px] h-[22px] rounded-md bg-violet-light =
//    rgb(210 196 251) = #d2c4fb (= PB-токен --valuo-violet-light);
//  • глиф: svg363 (house — тот же путь, что у sale/active-чипов) цвета
//    text-violet-dark = rgb(110 87 178) = #6e57b2 (= --valuo-violet);
//  • лейбл: «Ø N tis. Kč/m²» (формат PB-21/22 не изменился);
//  • olive (#a5b635) и white-star в js-pin-estimate Valuo нет — палитра
//    PB-25 (olive-круг 26×26 + white star) отменена.
// Приёмка: estimate-чип violet-light-тайл 22×22/6px + violet-dark
// building-глиф; sale/plain-чипы (PB-36) и card не задеты; label-формат
// прежний. Мок-слой — как в PB-36 (перехват **/api/** и tiles).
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

function mockPB39(page: Page, meta: typeof META16) {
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
    if (p.endsWith('/api/meta')) return json(meta)
    if (p.endsWith('/api/geocode')) return json(GEO)
    if (p.endsWith('/api/objects/map')) return json(FX.map)
    if (p.includes('/api/zones/geojson')) return json(MUNI16)
    if (/^\/api\/zones\/\d+$/.test(p)) return json(ZONE11)
    if (p.endsWith('/api/objects')) return json(OBJS)
    return route.fulfill({ status: 404, body: 'no' })
  })
}

async function openMap(page: Page, testInfo: TestInfo, meta: typeof META16): Promise<void> {
  pinLocale(page, testInfo)
  mockPB39(page, meta)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

// computed-style одного свойства у первого совпавшего элемента.
async function cssOf(page: Page, selector: string, prop: string): Promise<string> {
  return page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop)
}

test.describe('PB-39 — estimate-чип zone-пина := Valuo js-pin-estimate', () => {
  // Пункт 1: estimate-чип — тайл 22×22 rounded-md violet-light
  // rgb(210 196 251) + глиф violet-dark rgb(110 87 178); глиф —
  // building-рамка (rect), как у sale/active-чипов (Valuo svg363).
  // Regression: olive rgb(165 182 53) и white-глиф PB-25 не осталось.
  test('PB39-1: estimate-чип violet-light 22×22 + violet-dark building-глиф', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await expect(page.locator('.map-pin-estimate')).toHaveCount(2, { timeout: 20_000 })
    const chip = '.map-pin-estimate .map-pin-chip'
    expect(await cssOf(page, chip, 'width')).toBe('22px')
    expect(await cssOf(page, chip, 'height')).toBe('22px')
    expect(await cssOf(page, chip, 'border-radius')).toBe('6px')
    expect(await cssOf(page, chip, 'background-color')).toBe('rgb(210, 196, 251)')
    expect(await cssOf(page, chip, 'color')).toBe('rgb(110, 87, 178)')
    await expect(page.locator(chip).first().locator('svg rect')).toHaveCount(1)
    // Regression PB-25: olive-круг и white-star не вернулись.
    expect(await cssOf(page, chip, 'background-color')).not.toBe('rgb(165, 182, 53)')
    expect(await cssOf(page, chip, 'color')).not.toBe('rgb(255, 255, 255)')
    expect(await cssOf(page, chip, 'border-radius')).not.toBe('9999px')
  })

  // Пункт 2: guard — sale/plain-чипы (PB-36) не задеты палитрой
  // estimate-чипа: sale yellow-light #FFEEB4, plain grey-light #E5EBF2.
  test('PB39-2: sale/plain-чипы — палитра PB-36 не задета', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await expect(page.locator('.map-pin-zone-count')).toHaveCount(2, { timeout: 20_000 })
    const saleChip = '.map-pin-zone-count.map-pin-zone-sale .map-pin-chip'
    const plainChip = '.map-pin-zone-count:not(.map-pin-zone-sale) .map-pin-chip'
    expect(await cssOf(page, saleChip, 'background-color')).toBe('rgb(255, 238, 180)')
    expect(await cssOf(page, plainChip, 'background-color')).toBe('rgb(229, 235, 242)')
    // violet-light не протёк на count-чипы.
    expect(await cssOf(page, saleChip, 'background-color')).not.toBe('rgb(210, 196, 251)')
    expect(await cssOf(page, plainChip, 'background-color')).not.toBe('rgb(210, 196, 251)')
  })

  // Пункт 3: card и label-формат прежние (PB-22/21): white-card
  // rounded-lg 8px; лейбл «Ø N tis. Kč/m²» (ppsm/100/1000), не «tis.»-ловушка.
  test('PB39-3: card white 8px + лейбл «Ø N tis. Kč/m²»', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    expect(await cssOf(page, '.map-pin-estimate', 'background-color')).toBe('rgb(255, 255, 255)')
    expect(await cssOf(page, '.map-pin-estimate', 'border-radius')).toBe('8px')
    const labels = await page.locator('.map-pin-estimate .map-pin-label').allTextContents()
    expect(labels.some((s) => s === 'Ø 150 tis. Kč/m²')).toBe(true)
    expect(labels.some((s) => s === 'Ø 90 tis. Kč/m²')).toBe(true)
  })
})