// Last modified: 2026-12-12
// PB-36 — cluster-чип count-пина := Valuo (директива владельца 12.12:
// «Cluster-чип := Valuo»). Truth из Valuo:
//  • JS-бандл: getPinTypeClass — bg-yellow-light → js-pin-sale,
//    bg-grey-light → js-pin-no-match (sale-чип НЕ red-light);
//  • CSS-бандл: .bg-yellow-light = rgb(255 238 180) = #ffeeb4;
//  • пиксельный разбор probe6 (chip «2 prodeje» 22×22): рамка-глиф с
//    оконной сеткой (building), лейбл dark-ink на white-card.
// Приёмка: sale-чип yellow-light + dark-ink + building-глиф; plain-чип
// grey-light + dark-ink; лейбл-грамматика (deal-dependent countWord) не
// изменилась; red-light на чипах не осталось.
// Мок-слой — как в PB-22 (перехват **/api/** и tiles).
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

function mockPB36(page: Page, meta: typeof META16) {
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
  mockPB36(page, meta)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

// computed-style одного свойства у первого совпавшего элемента.
async function cssOf(page: Page, selector: string, prop: string): Promise<string> {
  return page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop)
}

test.describe('PB-36 — cluster-чип count-пина := Valuo', () => {
  // Пункт 1: sale-чип (зона с active-объектами) = yellow-light #FFEEB4
  // (Valuo js-pin-sale), глиф — building-рамка с оконной сеткой (rect
  // в svg) цвета yellow-dark #AE9847 (PB-40: probe 13.12 svgStroke
  // rgb(174,152,71); раньше PB-36: dark-ink — не паритет). Red-light
  // на чипах не осталось.
  test('PB36-1: sale-чип yellow-light + yellow-dark-глиф + building-глиф', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await expect(page.locator('.map-pin-zone-count')).toHaveCount(2, { timeout: 20_000 })
    const saleChip = '.map-pin-zone-count.map-pin-zone-sale .map-pin-chip'
    expect(await cssOf(page, saleChip, 'background-color')).toBe('rgb(255, 238, 180)')
    expect(await cssOf(page, saleChip, 'color')).toBe('rgb(174, 152, 71)')
    // Regression: red-light #FF7585 больше не используется на count-чипах.
    expect(await cssOf(page, saleChip, 'background-color')).not.toBe('rgb(255, 117, 133)')
    // Глиф: building-рамка (rect) внутри chip'а.
    await expect(page.locator(`${saleChip} svg rect`)).toHaveCount(1)
  })

  // Пункт 2: plain-чип (зона без active-объектов) = grey-light #E5EBF2
  // (Valuo js-pin-no-match); тот же building-глиф цвета grey-green-light
  // #9BB9C4 (PB-40: bundle getColorClass bg-grey-light →
  // text-grey-green-light; раньше PB-36: dark-ink — не паритет).
  test('PB36-2: plain-чип grey-light + grey-green-light-глиф', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await expect(page.locator('.map-pin-zone-count')).toHaveCount(2, { timeout: 20_000 })
    const plainChip = '.map-pin-zone-count:not(.map-pin-zone-sale) .map-pin-chip'
    expect(await cssOf(page, plainChip, 'background-color')).toBe('rgb(229, 235, 242)')
    expect(await cssOf(page, plainChip, 'color')).toBe('rgb(155, 185, 196)')
    await expect(page.locator(`${plainChip} svg rect`)).toHaveCount(1)
  })

  // Пункт 3: лейбл-грамматика не изменилась (deal-dependent countWord,
  // MapPage.tsx:2082): при дефолтном фильтре (обе сделки) — нейтральная
  // лексика «objekt»: sale-зона «120 objektů», plain-зона «3 objekty»
  // (czPlural, прецедент PB-21); ветки «prodej/pronájem» — при суженном
  // deal-фильтре.
  test('PB36-3: лейбл count-пина — прежняя=countWord-грамматика', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    const labels = await page.locator('.map-pin-zone-count .map-pin-label').allTextContents()
    expect(labels.some((s) => s === '120 objektů')).toBe(true)
    expect(labels.some((s) => s === '3 objekty')).toBe(true)
  })
})