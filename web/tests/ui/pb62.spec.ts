// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-15
// PB-62 — batch D приёмка (три продуктовые оси «этапа причёсывания»):
// 1. «Spočítat odhad» — у объекта без публикуемой оценки в блоке
//    «Оценка» кнопка расчёта odhad по модели зоны (клиентски:
//    median_ppsm_minor зоны × площадь); результат — в тот же блок
//    с попометкой «odhad», кнопка скрыта;
// 2. Grey «Neodpovídá filtru» — объекты в bbox, не прошедшие активные
//    фильтры (бэкенд-ряд filtered_points), рисуются серым кругом
//    (Valuo js-pin-no-match: grey-light + глиф grey-green-light,
//    PB-40) с тултипом «Neodpovídá filtru»; клик — та же карточка
//    объекта (общий openObject-обработчик);
// 3. Violet estimate-круг — у объектов с модельной оценкой без цены
//    листинга (has_valuation из LATERAL valuation-join) пер-объектный
//    маркер получает violet-light + глиф violet-dark (Valuo
//    js-pin-estimate, PB-39); пары PB-37 (active red / sold yellow)
//    не задеты.
// Мок-слой — прецедент PB-37 (перехват **/api/** и tiles;
// municipal-полигоны вокруг центра Праги при z16; object_points со
// всеми тремя классами + filtered_points; zone-карта с
// median_ppsm_minor для odhad-расчёта).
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

// PB-62 ось 1: median_ppsm_minor — robust-медиана цены за м² зоны для
// клиентского odhad (backend: percentile_cont(0.5)).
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
  median_ppsm_minor: 14000000,
  currency: 'CZK',
  trend_down_share: 0.25,
  trend_reason: null,
  trend_n: 40,
  zone_color_min_n: 30,
}

// Пер-объектный ряд (object_points): три класса PB-62 — с ценой
// (active/red, регрессия PB-37), без цены но с модельной оценкой
// (estimate/violet, ось 3), без цены и оценки (sold/yellow,
// регрессия: old-сервер без has_valuation → прежнему поведению).
// Complement-ряд filtered_points: объект, не прошедший активные
// фильтры (grey, ось 2).
// Координаты — в видимой полосе всех 12 гейт-проектов: камера
// раздачи при z16-хэше держит широту центра у верхнего края
// (видимая полоса ≈ 50.078–50.082), поэтому пины сгруппированы
// вокруг активной точки PB-37 (50.081, 14.43) с шагами, исключающими
// наложение 40×40-кругов.
const OBJ_POINTS = [
  {
    id: 401,
    lat: 50.081,
    lng: 14.43,
    price_minor: 750000000,
    currency: 'CZK',
    area_sqm: 62,
    ppsm_minor: 12096800,
    address: 'Výstaviště 391, Praha 7 - Bubeneč',
  },
  {
    id: 402,
    lat: 50.08,
    lng: 14.4293,
    price_minor: null,
    currency: 'CZK',
    area_sqm: 62,
    ppsm_minor: 14204500,
    address: 'Milotická 12, Praha 6',
    has_valuation: true,
  },
  {
    id: 403,
    lat: 50.079,
    lng: 14.4307,
    price_minor: null,
    currency: 'CZK',
    area_sqm: 40,
    ppsm_minor: null,
    address: 'K Vodojemu 9, Praha 6',
  },
]

const FILTERED_POINTS = [
  {
    id: 404,
    lat: 50.0798,
    lng: 14.4306,
    price_minor: 990000000,
    currency: 'CZK',
    area_sqm: 110,
    ppsm_minor: 9000000,
    address: 'Filtrovaná 5, Praha 5',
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

const ALL_POINTS = [...OBJ_POINTS, ...FILTERED_POINTS]

const makeObjItem = (id: number) => {
  const op = ALL_POINTS.find((o) => o.id === id)
  return {
    ...objBase,
    id,
    zone_id: 11,
    zone_name: 'Praha 5',
    address: op?.address ?? null,
    area_sqm: op?.area_sqm ?? null,
    price_minor: op?.price_minor ?? null,
    lat: op?.lat ?? null,
    lng: op?.lng ?? null,
  }
}

const FX = {
  map: {
    mode: 'cells',
    total: 596,
    points: [],
    cells: [{ lat: 50.08, lng: 14.43, count: 596, dev_class: 'near', mixed: false }],
    areas: [],
    districts: DISTS16,
    districts_all: DISTS16,
    regions: [],
    regions_all: [],
    ppsm_stats: PPSM,
    object_points: OBJ_POINTS,
    filtered_points: FILTERED_POINTS,
  },
}

function mockPB62(page: Page) {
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
    const m = /^\/api\/objects\/(\d+)$/.exec(p)
    if (m) return json(makeObjItem(Number(m[1])))
    if (p.endsWith('/api/objects')) return json({ total: 0, page: 1, per_page: 200, objects: [] })
    return route.fulfill({ status: 404, body: 'no' })
  })
}

async function openMap(page: Page, testInfo: TestInfo): Promise<void> {
  pinLocale(page, testInfo)
  mockPB62(page)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

// computed-style одного свойства у первого совпавшего элемента.
async function cssOf(page: Page, selector: string, prop: string): Promise<string> {
  return page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop)
}

test.describe('PB-62 — batch D: odhad-кнопка, grey «Neodpovídá filtru», violet estimate-круг', () => {
  // Ось 3: estimate-круг per-object := Valuo js-pin-estimate —
  // violet-light inner rgb(210,196,251) + глиф violet-dark
  // rgb(110,87,178) = #6e57b2 (токен --valuo-violet). Глиф —
  // seal-check (печать с галочкой), как у sold-ряда (без цены).
  // Регрессия: пары PB-37 (active red-light/red-dark; sold
  // yellow-light/yellow-dark) не задеты violet-классом.
  test('PB62-1: estimate-круг violet-light + глиф violet-dark; пары PB-37 целы', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await expect(page.locator('.map-pin-round')).toHaveCount(4, { timeout: 20_000 })
    await expect(page.locator('.map-pin-round-estimate')).toHaveCount(1)
    expect(
      await cssOf(page, '.map-pin-round-estimate .map-pin-round-inner', 'background-color'),
    ).toBe('rgb(210, 196, 251)')
    expect(await cssOf(page, '.map-pin-round-estimate .map-pin-round-inner', 'color')).toBe(
      'rgb(110, 87, 178)',
    )
    const dEst = await page
      .locator('.map-pin-round-estimate .map-pin-round-inner svg path')
      .first()
      .getAttribute('d')
    expect(dEst).toContain('7.2093203,9.9999473')
    // Регрессия PB-37: active — red-light + глиф red-dark.
    expect(
      await cssOf(page, '.map-pin-round-active .map-pin-round-inner', 'background-color'),
    ).toBe('rgb(255, 117, 133)')
    expect(await cssOf(page, '.map-pin-round-active .map-pin-round-inner', 'color')).toBe(
      'rgb(163, 11, 38)',
    )
    // Регрессия PB-37: sold — yellow-light + глиф yellow-dark
    // (объект без has_valuation → прежнее поведение).
    expect(
      await cssOf(page, '.map-pin-round-sold .map-pin-round-inner', 'background-color'),
    ).toBe('rgb(255, 238, 180)')
    expect(await cssOf(page, '.map-pin-round-sold .map-pin-round-inner', 'color')).toBe(
      'rgb(174, 152, 71)',
    )
  })

  // Ось 2: grey-круг := Valuo js-pin-no-match — grey-light inner
  // rgb(229,235,242) + глиф grey-green-light rgb(155,185,196)
  // (PB-40); тултип «Neodpovídá filtru» (title + aria-label,
  // fixed-cs константа — прецедент PB-8/PB-36); клик по кругу —
  // та же карточка объекта (openObject-общий обработчик).
  test('PB62-2: grey-круг filtered_points + тултип «Neodpovídá filtru» + клик', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await expect(page.locator('.map-pin-round-grey')).toHaveCount(1, { timeout: 20_000 })
    expect(
      await cssOf(page, '.map-pin-round-grey .map-pin-round-inner', 'background-color'),
    ).toBe('rgb(229, 235, 242)')
    expect(await cssOf(page, '.map-pin-round-grey .map-pin-round-inner', 'color')).toBe(
      'rgb(155, 185, 196)',
    )
    const grey = page.locator('.map-pin-round-grey')
    await expect(grey.first()).toHaveAttribute('title', 'Neodpovídá filtru')
    await expect(grey.first()).toHaveAttribute('aria-label', 'Neodpovídá filtru')
    await grey.first().click()
    await expect(page.locator('.map-sheet')).toBeVisible({ timeout: 10_000 })
    await expect(page.locator('.map-sheet-obj .map-sidebar-title')).toHaveText('Filtrovaná 5, Praha 5')
  })

  // Ось 1: «Spočítat odhad» — у объекта без публикуемой оценки
  // (valuation=null, not_modeled=false) в блоке «Оценка» кнопка
  // .odhad-calc; после клика — результат .odhad-result в тот же
  // блок + попометка .odhad-note со словом «odhad» (ru и en),
  // кнопка скрыта. Арифметика мока: медиана зоны 140 000 Kč/m²
  // (median_ppsm_minor 14 000 000) × 62 м² = 8 680 000 Kč.
  test('PB62-3: «Spočítat odhad» — кнопка, результат с попометкой «odhad»', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await expect(page.locator('.map-pin-round-estimate')).toHaveCount(1, { timeout: 20_000 })
    await page.locator('.map-pin-round-estimate').first().click()
    const panel = page.locator('.map-sheet-obj')
    await expect(panel).toBeVisible({ timeout: 10_000 })
    const btn = panel.locator('.odhad-calc')
    await expect(btn).toBeVisible({ timeout: 10_000 })
    await expect(btn).toContainText(/Рассчитать оценку|Calculate estimate/)
    await btn.click()
    const res = panel.locator('.odhad-result')
    await expect(res).toBeVisible({ timeout: 10_000 })
    await expect(res).toContainText(/8[\s,]?680[\s,]?000/)
    await expect(panel.locator('.odhad-note')).toContainText('odhad')
    await expect(btn).toHaveCount(0)
  })
})