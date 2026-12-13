// Last modified: 2026-12-13
// PB-40 — палитра глифов zone-чипов := Valuo getColorClass (аудит-
// паритет, директива владельца 13.12: «следующий пункт аудита — бери
// любой оставшийся паритетный дефект»). Truth из Valuo:
//  • probe 13.12 (pb40_valuo_glyph_probe.mjs → pb40_valuo_glyphs.json):
//    sale-тайл bg-yellow-light + svgStroke rgb(174,152,71) =
//    text-yellow-dark #ae9847; estimate — violet-dark rgb(110,87,178)
//    (PB-39, уже паритет); active — red-dark rgb(163,11,38);
//  • JS-бандл getColorClass: bg-yellow-light → text-yellow-dark,
//    bg-red-light → text-red-dark, bg-grey-light →
//    text-grey-green-light #9bb9c4, else text-violet-dark — цепь
//    probe-подтверждена на жёлтой/красной/фиолетовой ветках;
//  • probe 13.12 (pb40_valuo_unknown_probe.mjs): 26 .js-pin-flat без
//    тайла — label-спаны (text-grey-dark), не отдельный вариант пинов.
// Дефект PB-36: глифы sale/plain-чипов были dark-ink #0f2830.
// Приёмка: sale-глиф yellow-dark, plain-глиф grey-green-light;
// estimate-глиф (PB-39) и label-цвет (PB-22) не задеты.
// Мок-слой — как в PB-36 (перехват **/api/** и tiles).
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

function mockPB40(page: Page, meta: typeof META16) {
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
  mockPB40(page, meta)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

// computed-style одного свойства у первого совпавшего элемента.
async function cssOf(page: Page, selector: string, prop: string): Promise<string> {
  return page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop)
}

test.describe('PB-40 — глифы zone-чипов := Valuo getColorClass', () => {
  // Пункт 1: sale-чип (зона с active-объектами) — глиф yellow-dark
  // rgb(174,152,71) = #ae9847 (probe 13.12 svgStroke тайла
  // js-pin-sale); stroke svg-глифа (currentColor) resolves в тот же
  // цвет. Regression: dark-ink #0f2830 (PB-36) не осталось.
  test('PB40-1: sale-чип глиф yellow-dark #ae9847', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await expect(page.locator('.map-pin-zone-count')).toHaveCount(2, { timeout: 20_000 })
    const saleChip = '.map-pin-zone-count.map-pin-zone-sale .map-pin-chip'
    expect(await cssOf(page, saleChip, 'color')).toBe('rgb(174, 152, 71)')
    expect(await cssOf(page, `${saleChip} svg`, 'stroke')).toBe('rgb(174, 152, 71)')
    // Regression PB-36: dark-ink глиф не вернулся.
    expect(await cssOf(page, saleChip, 'color')).not.toBe('rgb(15, 40, 48)')
  })

  // Пункт 2: plain-чип (зона без active-объектов, js-pin-no-match) —
  // глиф grey-green-light rgb(155,185,196) = #9bb9c4 (bundle
  // getColorClass: bg-grey-light → text-grey-green-light).
  // Regression: dark-ink #0f2830 (PB-36) не осталось.
  test('PB40-2: plain-чип глиф grey-green-light #9bb9c4', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await expect(page.locator('.map-pin-zone-count')).toHaveCount(2, { timeout: 20_000 })
    const plainChip = '.map-pin-zone-count:not(.map-pin-zone-sale) .map-pin-chip'
    expect(await cssOf(page, plainChip, 'color')).toBe('rgb(155, 185, 196)')
    expect(await cssOf(page, `${plainChip} svg`, 'stroke')).toBe('rgb(155, 185, 196)')
    expect(await cssOf(page, plainChip, 'color')).not.toBe('rgb(15, 40, 48)')
  })

  // Пункт 3: guard — estimate-глиф violet-dark (PB-39) и label-цвет
  // dark-ink (PB-22 §2) не задеты палитрой глифов: label наследует
  // ink от white-card, а не от chip-правила.
  test('PB40-3: estimate-глиф и label не задеты', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await expect(page.locator('.map-pin-estimate')).toHaveCount(2, { timeout: 20_000 })
    const estChip = '.map-pin-estimate .map-pin-chip'
    expect(await cssOf(page, estChip, 'color')).toBe('rgb(110, 87, 178)')
    expect(await cssOf(page, '.map-pin-zone-count .map-pin-label', 'color')).toBe('rgb(15, 40, 48)')
    expect(await cssOf(page, '.map-pin-estimate .map-pin-label', 'color')).toBe('rgb(15, 40, 48)')
  })
})