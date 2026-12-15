// Last modified: 2026-12-15
// PB-25 — собственный рендер OpenMapTiles в стиле Valuo (аддитивная
// приёмка к PB-22/23/25-спекам):
// 1. style-файл valuo-map-style.json: source и glyphs → OpenFreeMap
//    (tiles.openfreemap.org) + слой «park» (schema-gap OpenMapTiles:
//    нет landcover-wood → park из source-layer «park»);
// 2. per-object пин БЕЗ цены — жёлтый круг PB-37 (.map-pin-round
//    .map-pin-round-sold, inner yellow-light + глиф yellow-dark) —
//    не регресс (PB-25 round-fallback red-light заменён по probe'у
//    Valuo: без цены = js-pin-sale/yellow);
// 3. odhad-карточка сайдбара: «Aktuální odhad» + медиана зоны в
//    «mil. Kč» (formatMil) + цена за м² — реальные данные зоны;
// 4. атрибут «Sklep» — data-driven строка («Vlastnosti nemovitosti»):
//    рендерится только при наличии данных (SIDEBAR_ATTR_KEYS, live
//    SQL 10.12: sklep_key=0 — в проде скрыта, не фабрикуем).
// Мок-слой — как в PB-23/PB-26 (перехват **/api/** и tiles;
// municipal-полигоны вокруг центра Праги при z16).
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
  median_price_minor: 7500000000,
  avg_price_minor: 9000000000,
  avg_ppsm_minor: 15000000,
  currency: 'CZK',
  trend_down_share: 0.25,
  trend_reason: null,
  trend_n: 40,
  zone_color_min_n: 30,
}

// Per-object ряд БЕЗ цены (price_minor=null) — жёлтый круг PB-37 (PB28-2).
const OBJ_POINTS = [
  {
    id: 301,
    lat: 50.081,
    lng: 14.43,
    price_minor: null,
    currency: 'CZK',
    area_sqm: 62,
    ppsm_minor: 120968,
    address: 'Testovací 1, Praha 5',
  },
]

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

// Объект зоны с атрибутом sklep (PB28-4: data-driven строка «Sklep»).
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
      attributes: { sklep: 'ano' },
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
    object_points: OBJ_POINTS,
  },
}

function mockPB28(page: Page) {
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

async function openMap(page: Page, testInfo: TestInfo): Promise<void> {
  pinLocale(page, testInfo)
  mockPB28(page)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

// computed-style одного свойства у первого совпавшего элемента.
async function cssOf(page: Page, selector: string, prop: string): Promise<string> {
  return page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop)
}

test.describe('PB-25 — рендер OpenMapTiles в стиле Valuo (аддитивно)', () => {
  // Пункт 1: style-файл in-place := OpenFreeMap (решение владельца
  // 10.12): source → tiles.openfreemap.org/planet, glyphs →
  // tiles.openfreemap.org/fonts, + слой «park» (schema-gap).
  test('PB28-1: style — OpenFreeMap source/glyphs + park-слой', async ({ page }) => {
    const res = await page.request.get('/valuo-map-style.json')
    expect(res.ok()).toBe(true)
    const style = (await res.json()) as {
      sources: { openmaptiles: { url: string } }
      glyphs: string
      layers: Array<{ id: string; 'source-layer'?: string }>
    }
    expect(style.sources.openmaptiles.url).toBe('https://tiles.openfreemap.org/planet')
    expect(style.glyphs).toContain('tiles.openfreemap.org/fonts/')
    const park = style.layers.find((l) => l.id === 'park')
    expect(park).toBeDefined()
    expect(park!['source-layer']).toBe('park')
  })

  // Пункт 2: пер-объектный пин БЕЗ цены — жёлтый круг PB-37
  // (js-pin-sale): white-кольцо 40×40 + inner yellow-light 32×32 +
  // глиф yellow-dark 20×20; без текста — адрес в aria-label.
  test('PB28-2: пин без цены — жёлтый круг (sold)', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await expect(page.locator('.map-pin-round')).toHaveCount(1, { timeout: 20_000 })
    await expect(page.locator('.map-pin-round.map-pin-round-sold')).toHaveCount(1)
    expect(await cssOf(page, '.map-pin-round', 'width')).toBe('40px')
    expect(await cssOf(page, '.map-pin-round', 'height')).toBe('40px')
    expect(await cssOf(page, '.map-pin-round .map-pin-round-inner', 'background-color')).toBe(
      'rgb(255, 238, 180)',
    )
    expect(await cssOf(page, '.map-pin-round .map-pin-round-inner', 'width')).toBe('32px')
    expect(await cssOf(page, '.map-pin-round .map-pin-round-inner', 'color')).toBe('rgb(174, 152, 71)')
    await expect(page.locator('.map-pin-round').first()).toHaveText('')
    const aria = await page.locator('.map-pin-round').first().getAttribute('aria-label')
    expect(aria).toContain('Testovací 1, Praha 5')
  })

  // Пункт 3: odhad-карточка сайдбара — клик по estimate-пину:
  // «Aktuální odhad» + медиана зоны в «mil. Kč» (formatMil) +
  // цена за м²; реальные данные зоны (ZONE11: 75 mil. Kč, 150 000 Kč/м²).
  test('PB28-3: odhad-карточка — реальные данные зоны', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await expect(page.locator('.map-pin-estimate')).toHaveCount(2, { timeout: 20_000 })
    // Крыло чипа: per-object-кольцо (z-index 3) накрывает центр
    // estimate-пина на точке зоны (PB-60 z-index-стек).
    const pin = page.locator('.map-pin-estimate').first()
    const pinBox = (await pin.boundingBox())!
    await pin.click({ position: { x: Math.max(4, pinBox.width / 2 - 30), y: pinBox.height / 2 } })
    const sidebar = page.locator('.map-sidebar')
    await expect(sidebar).toBeVisible({ timeout: 10_000 })
    await expect(sidebar.locator('.map-sidebar-odhad-label')).toHaveText('Aktuální odhad')
    // Формат Valuo: «75,00 mil. Kč» (en: «75.00 mil. Kč») — formatMil.
    const val = await sidebar.locator('.map-sidebar-odhad-val').textContent()
    expect(val).toMatch(/^75[.,]00 mil\. Kč$/)
    const pps = sidebar.locator('.map-sidebar-odhad-pps')
    await expect(pps).toContainText('Cena za m²')
    const ppsTxt = await pps.textContent()
    expect(ppsTxt).toMatch(/150\D{1}000/)
  })

  // Пункт 4: атрибут «Sklep» — data-driven: строка «Vlastnosti
  // nemovitosti» рендерится только при наличии данных (в моке
  // attributes.sklep='ano' → строка видна).
  test('PB28-4: атрибут Sklep — data-driven строка', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await expect(page.locator('.map-pin-estimate')).toHaveCount(2, { timeout: 20_000 })
    // Крыло чипа: per-object-кольцо (z-index 3) накрывает центр
    // estimate-пина на точке зоны (PB-60 z-index-стек).
    const pin = page.locator('.map-pin-estimate').first()
    const pinBox = (await pin.boundingBox())!
    await pin.click({ position: { x: Math.max(4, pinBox.width / 2 - 30), y: pinBox.height / 2 } })
    const sidebar = page.locator('.map-sidebar')
    await expect(sidebar).toBeVisible({ timeout: 10_000 })
    await expect(sidebar).toContainText('Sklep', { timeout: 10_000 })
  })
})