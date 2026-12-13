// Last modified: 2026-12-13
// PB-48 — глифы zoom-контролов ≥sm := Valuo текстовые `+`/`−` 28px/700
// (аудит 13.12, директива владельца: «ищи чисто визуальный дефект в
// других слоях UI»). Truth из probe #1 PB-41
// (.a/reports/pb41_audit_probe_2026-12-13/pb41_valuo_cluster.json):
// .leaflet-control-zoom-in/out внутри держат <span aria-hidden> с
// текстом `+` / `−` (U+2212), font-size 28px, font-weight 700,
// color rgb(15,40,48). PB до PB-48: lucide Plus/Minus svg 20×20
// (MapPage.tsx, size-5). Правка responsive (урок метода PB-41 §7.5):
//  • ≥sm (desktop-проба): текстовый глиф 28px/700, цвет наследуется
//    (currentColor — токены bg-card/text-foreground; ink Valuo не
//    хардкодим, наблюдение §1.2 PB-41 — продуктовый уровень);
//  • <sm (гейт-проекты 320/390/430): статус-кво PB-4 (lucide 20×20) —
//    mobile-truth для глифов Valuo не измерен (probe #3 фиксировал
//    только геометрию Leaflet 40×48), guard в PB48-2.
// Мок-слой — как в PB-36/PB-40/PB-41 (перехват **/api/** и tiles).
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

function mockPB48(page: Page, meta: typeof META16) {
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
  mockPB48(page, meta)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

test.describe('PB-48 — глифы zoom-контролов ≥sm := Valuo текст 28px/700', () => {
  // Пункт 1 (desktop 1440×900, явный setViewportSize как PB41-1):
  // zoom-кнопки — текстовый глиф `+`/`−` 28px/700, цвет наследуется от
  // кнопки; svg lucide скрыт; handler жив (клик меняет URL zoom);
  // остальные кнопки кластера — svg 20×20 (регрессия PB-41).
  test('PB48-1: desktop — текст +/− 28px/700, цвет наследуется, svg скрыт', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openMap(page, testInfo, META16)
    for (const [label, glyph] of [
      ['Přiblížit', '+'],
      ['Oddálit', '−'],
    ] as const) {
      const g = await page.locator(`.map-ctrl[aria-label="${label}"]`).evaluate((el) => {
        const svg = el.querySelector('svg')
        const span = el.querySelector('span[aria-hidden="true"]')
        const ss = span ? getComputedStyle(span) : null
        const bs = getComputedStyle(el)
        return {
          svgDisplay: svg ? getComputedStyle(svg).display : 'none',
          spanText: span?.textContent ?? '',
          fontSize: ss?.fontSize ?? '',
          fontWeight: ss?.fontWeight ?? '',
          spanColor: ss?.color ?? '',
          btnColor: bs.color,
        }
      })
      expect(g.svgDisplay, label).toBe('none')
      expect(g.spanText, label).toBe(glyph)
      expect(g.fontSize, label).toBe('28px')
      expect(g.fontWeight, label).toBe('700')
      // currentColor-наследование: глиф окрашен как кнопка (токены тем).
      expect(g.spanColor, label).toBe(g.btnColor)
    }
    // Регрессия PB-41: остальные кнопки кластера — svg 20×20 видим.
    for (const label of ['Geolokace', 'O mapě', 'Vrstvy']) {
      const svg = await page.locator(`.map-ctrl[aria-label="${label}"] svg`).evaluate((el) => {
        const r = el.getBoundingClientRect()
        return { display: getComputedStyle(el).display, w: Math.round(r.width), h: Math.round(r.height) }
      })
      expect(svg.display, label).not.toBe('none')
      expect(svg.w, label).toBe(20)
      expect(svg.h, label).toBe(20)
    }
    // Handler-регрессия: zoomIn/zoomOut пишут zoom в URL.
    await page.locator('.map-ctrl[aria-label="Přiblížit"]').click()
    await expect
      .poll(() => page.url(), { timeout: 10_000 })
      .toContain('zoom=17')
    await page.locator('.map-ctrl[aria-label="Oddálit"]').click()
    await expect
      .poll(() => page.url(), { timeout: 10_000 })
      .toContain('zoom=16')
  })

  // Пункт 2 (гейт-вьюпорты <sm): guard статуса PB-4 — lucide svg 20×20
  // видим, текстовый глиф скрыт (mobile-truth Valuo для глифов не
  // измерен — probe #3 фиксировал только геометрию Leaflet 40×48).
  test('PB48-2: mobile — статус-кво lucide svg 20×20, текст скрыт', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    for (const label of ['Přiblížit', 'Oddálit']) {
      const g = await page.locator(`.map-ctrl[aria-label="${label}"]`).evaluate((el) => {
        const svg = el.querySelector('svg')
        const span = el.querySelector('span[aria-hidden="true"]')
        return {
          svgDisplay: svg ? getComputedStyle(svg).display : 'none',
          svgW: svg ? Math.round(svg.getBoundingClientRect().width) : -1,
          spanDisplay: span ? getComputedStyle(span).display : 'none',
        }
      })
      expect(g.svgDisplay, label).not.toBe('none')
      expect(g.svgW, label).toBe(20)
      expect(g.spanDisplay, label).toBe('none')
    }
  })
})