// Last modified: 2026-12-10
// PB-22 §2 — дизайн-унификация пинов: composite Valuo (white-card +
// цветной chip + лейбл Helvetica/Arial 12px #0F2830 weight 400,
// НЕ Montserrat) вместо плоских пилюль PB-21. Приёмка:
// 1. estimate-пин — composite: white-card (rounded-lg, shadow), chip
//    (PB-39: Valuo js-pin-estimate — тайл 22×22 rounded-md violet-light
//    #D2C4FB + house-глиф violet-dark #6E57B2; probe 13.12), лейбл
//    «Ø Y tis. Kč/m²» Helvetica/Arial 12px/400 #0F2830;
// 2. count-пин — composite с той же card; chip (PB-36/PB-40: палитра
//    := Valuo): yellow-light #FFEEB4 + глиф yellow-dark #AE9847 (зона
//    с активными объявлениями, .map-pin-zone-sale) | grey-light
//    #E5EBF2 + глиф grey-green-light #9BB9C4 (остальные);
// 3. composite не ломает поведение PB-21: aria-label = текст пина,
//    клик по estimate-пину открывает левую панель свойств.
// Мок-слой — как в PB-21 (перехват **/api/** и tiles; три municipal-
// полигона вокруг центра Праги при z16).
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
  total: 2,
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
    {
      ...objBase,
      id: 102,
      zone_id: 11,
      zone_name: 'Praha 5',
      address: 'Milotická 12, Praha 6',
      area_sqm: 88,
      rooms: 2,
      property_type: 'house',
      lat: 50.076,
      lng: 14.428,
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

function mockPB22(page: Page, meta: typeof META16) {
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
  mockPB22(page, meta)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

// computed-style одного свойства у первого совпавшего элемента.
async function cssOf(page: Page, selector: string, prop: string): Promise<string> {
  return page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop)
}

test.describe('PB-22 §2 — composite-пины Valuo (card+chip+label)', () => {
  // Пункт 1: estimate-пин = composite: white-card rounded-lg + chip
  // (PB-39: violet-light-тайл 22×22 + house-глиф violet-dark) + лейбл
  // Helvetica/Arial 12px/400 #0F2830 (не Montserrat).
  test('PB22-1: estimate-пин — composite card+chip+label', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await expect(page.locator('.map-pin-estimate')).toHaveCount(2, { timeout: 20_000 })
    // Структура: chip со svg + лейбл внутри button-маркера.
    await expect(page.locator('.map-pin-estimate .map-pin-chip svg')).toHaveCount(2)
    await expect(page.locator('.map-pin-estimate .map-pin-label')).toHaveCount(2)
    // Card: white, rounded-lg 8px.
    expect(await cssOf(page, '.map-pin-estimate', 'background-color')).toBe('rgb(255, 255, 255)')
    expect(await cssOf(page, '.map-pin-estimate', 'border-radius')).toBe('8px')
    // Chip: PB-39 — Valuo js-pin-estimate (probe 13.12): тайл 22×22
    // rounded-md violet-light #D2C4FB; раньше PB-25: olive-круг 26×26.
    expect(await cssOf(page, '.map-pin-estimate .map-pin-chip', 'width')).toBe('22px')
    expect(await cssOf(page, '.map-pin-estimate .map-pin-chip', 'height')).toBe('22px')
    expect(await cssOf(page, '.map-pin-estimate .map-pin-chip', 'border-radius')).toBe('6px')
    expect(await cssOf(page, '.map-pin-estimate .map-pin-chip', 'background-color')).toBe('rgb(210, 196, 251)')
    // Глиф violet-dark на chip'е (Valuo text-violet-dark #6E57B2).
    expect(await cssOf(page, '.map-pin-estimate .map-pin-chip', 'color')).toBe('rgb(110, 87, 178)')
    // Лейбл: Helvetica/Arial 12px/400 #0F2830 — НЕ Montserrat.
    const fam = await cssOf(page, '.map-pin-estimate .map-pin-label', 'font-family')
    expect(fam).toContain('Arial')
    expect(fam).not.toContain('Montserrat')
    expect(await cssOf(page, '.map-pin-estimate .map-pin-label', 'font-size')).toBe('12px')
    expect(await cssOf(page, '.map-pin-estimate .map-pin-label', 'font-weight')).toBe('400')
    expect(await cssOf(page, '.map-pin-estimate .map-pin-label', 'color')).toBe('rgb(15, 40, 48)')
  })

  // Пункт 2 (PB-36/PB-40: палитра := Valuo): count-пин — та же card;
  // chip yellow-light #FFEEB4 + глиф yellow-dark #AE9847 у зоны с
  // активными объявлениями (.map-pin-zone-sale, Valuo js-pin-sale) и
  // grey-light #E5EBF2 + глиф grey-green-light #9BB9C4 у остальных
  // (Valuo js-pin-no-match; getColorClass bundle, probe 13.12).
  test('PB22-2: count-пины — chip yellow-light / grey-light', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await expect(page.locator('.map-pin-zone-count')).toHaveCount(2, { timeout: 20_000 })
    await expect(page.locator('.map-pin-zone-count .map-pin-chip svg')).toHaveCount(2)
    // Sale-зона (11 — active-объекты в моках): chip yellow-light.
    const saleChip = '.map-pin-zone-count.map-pin-zone-sale .map-pin-chip'
    expect(await cssOf(page, saleChip, 'background-color')).toBe('rgb(255, 238, 180)')
    expect(await cssOf(page, saleChip, 'color')).toBe('rgb(174, 152, 71)')
    // Остальная зона (12): chip grey-light + grey-green-light глиф.
    const plainChip = '.map-pin-zone-count:not(.map-pin-zone-sale) .map-pin-chip'
    expect(await cssOf(page, plainChip, 'background-color')).toBe('rgb(229, 235, 242)')
    expect(await cssOf(page, plainChip, 'color')).toBe('rgb(155, 185, 196)')
  })

  // Пункт 3: composite не ломает поведение PB-21: aria-label = текст
  // пина (label), клик по estimate-пину открывает левую панель.
  test('PB22-3: composite сохраняет aria-label и клик', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await expect(page.locator('.map-pin-estimate')).toHaveCount(2, { timeout: 20_000 })
    const labels = await page.locator('.map-pin-estimate .map-pin-label').allTextContents()
    expect(labels.some((s) => s.includes('Ø 150 tis. Kč/m²'))).toBe(true)
    await expect(page.locator('.map-pin-estimate[aria-label="Ø 150 tis. Kč/m²"]')).toHaveCount(1)
    await page.locator('.map-pin-estimate').first().click()
    const sidebar = page.locator('.map-sidebar')
    await expect(sidebar).toBeVisible({ timeout: 10_000 })
    await expect(sidebar).toContainText('Praha 5')
  })
})