// Last modified: 2026-12-13
// PB-41 — правый кластер map-контролов: геометрия и тень := live truth
// Valuo (аудит 13.12, директива владельца: «ищи чисто визуальный дефект
// в других слоях UI»). Truth из probe Valuo z16 Прага
// (.a/reports/pb41_audit_probe_2026-12-13/pb41_valuo_cluster.json):
//  • .map-ico (locate/info) и .leaflet-control-zoom-in/out: 48×48,
//    radius 9999px, bg white, тень shadow-custom
//    rgba(0,0,0,0.075) 0px 0px 4px 3px (диффузный halo);
//  • шаг колонки 56px (48 + gap 8).
// Mobile-truth (pb41_valuo_mobile_probe.mjs, 320×568 и 375×667): Valuo
// рендерит ДРУГОЙ набор контролов — дефолтный Leaflet 40×48 square,
// без тени, низ правого края над атрибуцией. Valuo mobile truth для
// круглых 48×48 нет, поэтому parity-fix responsive (sm:h-12 sm:w-12 +
// sm:shadow-halo):
//  • ≥sm (desktop-проба): 48×48 + halo, шаг 56;
//  • <sm (гейт-проекты 320/390/430): собственная верстка PB-4 —
//    44×44 + shadow-md, шаг 52. Глобальные 48px роняли гейт на 320
//    (U35/PB1-6: колонка перекрывала первый пин — click intercept).
// Дефект PB-4/PB-5: кнопки 44×44 + направленный shadow-md — отчёт PB-5
// («мягкая тень», «геометрия 44×44 уже была верной») probe-ом не
// подтвердился. Приёмка: desktop 48×48 + halo; mobile 44×44 + shadow-md
// (статус-кво PB-4); U36 (≥44) не сломан; внекластерные .map-ctrl
// (mobile Filtrovat-row2) не тронуты.
// PB-48 (13.12): глиф zoom-кнопок ≥sm := текст +/− 28px/700 (Valuo
// probe #1 PB-41) — PB41-1 заменяет svg-20 для Přiblížit/Oddálit на
// text-assertion; PB-49 (14.12): mobile (<sm) := текст +/− 22px/700
// mono (Valuo mobile probe 14.12) — PB41-2 svg-20 для этих двух
// заменён на text-assertion (family monospace), геометрия/U36/row2 целы.
// Мок-слой — как в PB-36/PB-40 (перехват **/api/** и tiles).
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

function mockPB41(page: Page, meta: typeof META16) {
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
  mockPB41(page, meta)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

// Атрибуты кластера: geometry+palette по пяти круглым кнопкам правого
// края (aria-метки фиксированы вне локали — прецедент PB-10).
const CLUSTER = ['Geolokace', 'O mapě', 'Přiblížit', 'Oddálit', 'Vrstvy']

interface CtrlBox {
  label: string
  x: number
  y: number
  w: number
  h: number
  radius: string
  shadow: string
  svgW: number
  svgH: number
}

async function clusterBoxes(page: Page): Promise<CtrlBox[]> {
  return page.evaluate((labels) => {
    return labels.map((label) => {
      const el = document.querySelector(`.map-ctrl[aria-label="${label}"]`)
      if (!el) return { label, x: -1, y: -1, w: -1, h: -1, radius: '', shadow: '', svgW: -1, svgH: -1 }
      const r = el.getBoundingClientRect()
      const s = getComputedStyle(el)
      const svg = el.querySelector('svg')
      const sr = svg ? svg.getBoundingClientRect() : { width: -1, height: -1 }
      return {
        label,
        x: Math.round(r.x),
        y: Math.round(r.y),
        w: Math.round(r.width),
        h: Math.round(r.height),
        radius: s.borderRadius,
        shadow: s.boxShadow,
        svgW: Math.round(sr.width),
        svgH: Math.round(sr.height),
      }
    })
  }, CLUSTER)
}

test.describe('PB-41 — правый кластер контролов: геометрия и тень := Valuo', () => {
  // Пункт 1 (desktop, ≥sm): геометрия и тень Valuo — 48×48, radius
  // full, halo-тень rgba(0,0,0,0.075) 0 0 4px 3px (probe 13.12
  // .map-ico / leaflet-control-zoom-*), шаг колонки 56px. Regression:
  // направленный shadow-md (0 4px 6px …) не вернулся. Гейт-проекты не
  // содержат desktop-вьюпорта — задаём его явно (1440×900 := probe).
  test('PB41-1: desktop 48×48 + halo-тень := Valuo', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openMap(page, testInfo, META16)
    const boxes = await clusterBoxes(page)
    for (const b of boxes) {
      expect(b.w, b.label).toBe(48)
      expect(b.h, b.label).toBe(48)
      expect(parseFloat(b.radius), b.label).toBeGreaterThan(1000)
      // Tailwind v4 shadow-[…] сериализует box-shadow с четырьмя
      // прозрачными ring-слотами впереди; видимый слой — halo в хвосте.
      expect(b.shadow, b.label).toContain('rgba(0, 0, 0, 0.075) 0px 0px 4px 3px')
      // Regression PB-5: направленный shadow-md не вернулся.
      expect(b.shadow, b.label).not.toContain('4px 6px')
    }
    for (let i = 1; i < boxes.length; i++) {
      expect(boxes[i].y - boxes[i - 1].y, boxes[i].label).toBe(56)
    }
    const xs = new Set(boxes.map((b) => b.x))
    expect(xs.size).toBe(1)
    for (const b of boxes) {
      // PB-48: глиф zoom-кнопок ≥sm — текст +/− (lucide svg скрыт
      // sm:hidden); детальные assertions — pb48.spec PB48-1, здесь
      // svg-20 для этих двух заменён на text-28px/700 ниже.
      if (b.label === 'Přiblížit' || b.label === 'Oddálit') continue
      expect(b.svgW, b.label).toBe(20)
      expect(b.svgH, b.label).toBe(20)
    }
    for (const [label, glyph] of [
      ['Přiblížit', '+'],
      ['Oddálit', '−'],
    ] as const) {
      const g = await page.locator(`.map-ctrl[aria-label="${label}"]`).evaluate((el) => {
        // PB-49: в кнопке два span[aria-hidden] (mobile/desktop);
        // видимый на вьюпорте один — выбираем по display.
        const span = [...el.querySelectorAll('span[aria-hidden="true"]')].find(
          (s) => getComputedStyle(s).display !== 'none',
        )
        const s = span ? getComputedStyle(span) : null
        return { text: span?.textContent ?? '', fontSize: s?.fontSize ?? '', fontWeight: s?.fontWeight ?? '' }
      })
      expect(g.text, label).toBe(glyph)
      expect(g.fontSize, label).toBe('28px')
      expect(g.fontWeight, label).toBe('700')
    }
  })

  // Пункт 2 (mobile, <sm): guard собственной верстки PB-4 — 44×44 +
  // shadow-md (статус-кво до PB-41; Valuo mobile — другой набор
  // контролов, probe #3), шаг колонки 52px (44+gap8), правый край
  // общий, глифы 20×20, U36 (≥44) цел; внекластерный .map-ctrl
  // (mobile Filtrovat-row2, 44px) не тронут.
  test('PB41-2: mobile 44×44 + shadow-md, U36 и row2 целы', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    const boxes = await clusterBoxes(page)
    for (const b of boxes) {
      expect(b.w, b.label).toBe(44)
      expect(b.h, b.label).toBe(44)
      expect(parseFloat(b.radius), b.label).toBeGreaterThan(1000)
      expect(b.shadow, b.label).toContain('4px 6px')
      // PB-49: глиф zoom-кнопок mobile — текст +/− 22px/700 (Valuo
      // mobile probe 14.12); svg-20 для этих двух заменён на text ниже.
      if (b.label === 'Přiblížit' || b.label === 'Oddálit') continue
      expect(b.svgW, b.label).toBe(20)
      expect(b.svgH, b.label).toBe(20)
      // U36 regression: тап-таргет ≥44.
      expect(b.h, b.label).toBeGreaterThanOrEqual(44)
    }
    for (const [label, glyph] of [
      ['Přiblížit', '+'],
      ['Oddálit', '−'],
    ] as const) {
      const g = await page.locator(`.map-ctrl[aria-label="${label}"]`).evaluate((el) => {
        const span = [...el.querySelectorAll('span[aria-hidden="true"]')].find(
          (s) => getComputedStyle(s).display !== 'none',
        )
        const s = span ? getComputedStyle(span) : null
        return {
          text: span?.textContent ?? '',
          fontSize: s?.fontSize ?? '',
          fontWeight: s?.fontWeight ?? '',
          fontFamily: s?.fontFamily ?? '',
        }
      })
      expect(g.text, label).toBe(glyph)
      expect(g.fontSize, label).toBe('22px')
      expect(g.fontWeight, label).toBe('700')
      // PB-49: Valuo mobile family — monospace-стек (probe 14.12).
      expect(g.fontFamily, label).toContain('monospace')
    }
    for (let i = 1; i < boxes.length; i++) {
      expect(boxes[i].y - boxes[i - 1].y, boxes[i].label).toBe(52)
    }
    const xs = new Set(boxes.map((b) => b.x))
    expect(xs.size).toBe(1)
    const row2 = page.locator('.map-ctrl[aria-label="Filtrovat"]').first()
    await expect(row2).toBeVisible()
    const r2 = await row2.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), h: Math.round(r.height) }
    })
    expect(r2.h).toBe(44)
  })
})