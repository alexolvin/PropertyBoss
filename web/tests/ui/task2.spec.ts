// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-12
// PB task2 — интерактивное поведение карты по референсу mapa.valuo.cz:
// 1. hover по региону → тултип «название + Průměrná cena: X Kč/m²»
//    (+ подсветка: курсор pointer; feature-state 'hover');
// 2. клик по региону → drill-down: fitBounds по bbox полигона;
//    pill viewport-независима (PB-30: nationwide-эндпоинт
//    /api/objects/map/stats — один мок NATION_STATS на все виды);
// 3. на городском зуме (z ≥ 15 — ZONE_PIN_MIN_ZOOM) видны пузыри цен:
//    estimate-пины по локациям + центральный bubble «Ø X tis. Kč/m²»;
//    клик по bubble → zoom к содержимому кластера;
// 4. URL lat/lng/zoom применяются при загрузке И при hashchange
//    (баг: onHash нормализовал URL от старой позиции карты — guard
//    блокировал восстановление внешнего hashchange).
// Мок-слой — как в PB-21: перехват **/api/** и
// **/tiles.openfreemap.org/**; геометрия регионов — два маленьких
// полигона (0.5°×0.28°) вокруг центра ЧР: при fitBounds во ВСЕХ
// вьюпортах (320–430px) зум ≥ 8 > CHORO_COUNTRY_ZOOM_MAX = 7.6 —
// municipal-уровень виден (вложенный drill-down), «Česko» скрыта.
// /api/objects/map — bbox-зависимый мок: широкий bbox (zoom страны,
// 1.76–2.36° по lng на вьюпортах 320–430px) — STATS_WIDE, узкий
// (< 1° — drill-down 0.64–0.72°, deep-link z15 ~0.007°) — STATS_NARROW
// (KPI/bubble пересчитываются под вид); /api/objects/map/stats —
// nationwide-мок NATION_STATS, одинаковый во всех видах (PB-30: pill
// viewport-независима — паритет с Valuo, их pill статичен).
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

// Зум страны: центр ЧР [15.0, 49.82], z7 — вид страны (регионы видны).
const META7 = {
  currencies: [{ code: 'CZK', exponent: 2 }],
  countries: ['CZ'],
  market_currencies: { CZ: 'CZK' },
  deal_types: ['sale', 'rent'],
  fx_last_rate_date: null,
  map: {
    style_url: 'https://tiles.openfreemap.org/styles/positron',
    points_max: 500,
    default_lng: 15.0,
    default_lat: 49.82,
    default_zoom: 7,
    zone_color_min_n: 30,
  },
}
// Городской зум: центр Праги [14.43, 50.08], z15 — порог ZONE_PIN_MIN_ZOOM
// (пузыри цен видны; серверный ряд object_points пуст — пины чистые).
const META15 = {
  ...META7,
  map: { ...META7.map, default_lng: 14.43, default_lat: 50.08, default_zoom: 15 },
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

const GEO = {
  results: [
    { display_name: 'Václavské náměstí, Praha', lat: 50.081, lng: 14.427, type: 'square' },
  ],
}

// --- Тесты 1–4 (zoom страны): два региона вокруг центра ЧР.
// A — центроид (15.0, 49.82) = центр карты при z7 (hover/click — центр
// канваса); B — восточнее (mouseout — угол канваса вне обоих полигонов).
// Верхний GeoJSON id — для feature-state hover (MapLibre требует id).
const REG_GJ = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: 101,
      properties: { id: 101, name: 'Test kraj A' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [14.75, 49.68],
          [15.25, 49.68],
          [15.25, 49.96],
          [14.75, 49.96],
          [14.75, 49.68],
        ]],
      },
    },
    {
      type: 'Feature',
      id: 102,
      properties: { id: 102, name: 'Test kraj B' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [15.75, 49.68],
          [16.25, 49.68],
          [16.25, 49.96],
          [15.75, 49.96],
          [15.75, 49.68],
        ]],
      },
    },
  ],
}

// Муниципальная геометрия (ids districts_all) — один маленький полигон
// вокруг центра: после drill-down (z ≥ 8) municipal-уровень виден.
const MUNI_T2 = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { id: 201, name: 'Okres T2' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [14.95, 49.78],
          [15.05, 49.78],
          [15.05, 49.86],
          [14.95, 49.86],
          [14.95, 49.78],
        ]],
      },
    },
  ],
}

// Ряд regions: цены для hover-тултипа (ppsm_med_minor — value-источник
// цвета и тултипа: 12000000 минорных = 120 000 Kč/m²).
const REGIONS = [
  { zone_id: 101, count: 500, dev_class: 'near', mixed: false, ppsm_minor: 10000000, avg_price_minor: null, ppsm_med_minor: 12000000 },
  { zone_id: 102, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 14000000, avg_price_minor: null, ppsm_med_minor: 16000000 },
]
const DISTS_T2 = [
  { zone_id: 201, count: 0, dev_class: null, mixed: false, ppsm_minor: null, avg_price_minor: null, ppsm_med_minor: null },
]

// ppsm_stats — bbox-зависимые (легенда пересчитывается под вид):
// широкий bbox (z7, ширина 1.76–2.36° — мир MapLibre = 512·2^z px,
// т.е. 320–430 CSS-px вьюпорта) — WIDE; узкий (< 1°, drill-down /
// deep-link z15) — NARROW. Разделитель разрядов лок-зависим — в
// проверках регэксп /NNN[\s,]NNN/.
const STATS_WIDE = {
  n: 5000,
  avg_minor: 15000000,
  median_minor: 14000000,
  min_minor: 9500000,
  max_minor: 26000000,
  ppsm_p02_minor: 10000000,
  ppsm_p98_minor: 24000000,
  currency: 'CZK',
}
const STATS_NARROW = {
  n: 500,
  avg_minor: 12500000,
  median_minor: 12000000,
  min_minor: 12000000,
  max_minor: 18000000,
  ppsm_p02_minor: 12000000,
  ppsm_p98_minor: 17500000,
  currency: 'CZK',
}

// PB-30: nationwide-эндпоинт pill (/api/objects/map/stats) — один мок
// на все виды (pill viewport-независима). Квантили заведомо отличны и
// от WIDE (100/240), и от NARROW (120/175): проверки доказывают, что
// pill больше не следует за bbox вида.
const NATION_STATS = {
  n: 9000,
  p02_minor: 11000000,
  p98_minor: 25000000,
  currency: 'CZK',
}

function fxForT2(bbox: string | null) {
  const parts = (bbox ?? '').split(',').map((x) => parseFloat(x))
  const width = parts.length === 4 && parts.every(Number.isFinite) ? parts[2] - parts[0] : 999
  const st = width < 1 ? STATS_NARROW : STATS_WIDE
  return {
    mode: 'cells',
    total: st.n,
    points: [],
    cells: [],
    areas: [],
    districts: DISTS_T2,
    districts_all: DISTS_T2,
    regions: REGIONS,
    regions_all: REGIONS,
    object_points: [],
    ppsm_stats: st,
  }
}

// --- Тест 5 (городской зум): Прага — три полигона как в PB-21, пины
// зон 11/12 (estimate «Ø 150/90 tis. Kč/m²»), bubble — avg_minor
// 12500000 → «Ø 125 tis. Kč/m²».
const DISTS15 = [
  { zone_id: 11, count: 120, dev_class: 'above', mixed: false, ppsm_minor: 15000000, avg_price_minor: null, ppsm_med_minor: 15000000 },
  { zone_id: 12, count: 3, dev_class: 'near', mixed: false, ppsm_minor: 9000000, avg_price_minor: null, ppsm_med_minor: 9000000 },
  { zone_id: 13, count: 0, dev_class: null, mixed: false, ppsm_minor: null, avg_price_minor: null, ppsm_med_minor: null },
]
const STATS15 = {
  n: 123,
  avg_minor: 12500000,
  median_minor: 12000000,
  min_minor: 9000000,
  max_minor: 16000000,
  ppsm_p02_minor: 9000000,
  ppsm_p98_minor: 15500000,
  currency: 'CZK',
}
const MUNI15 = {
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
const FX15 = {
  mode: 'cells',
  total: 123,
  points: [],
  cells: [],
  areas: [],
  districts: DISTS15,
  districts_all: DISTS15,
  regions: [],
  regions_all: [],
  object_points: [],
  ppsm_stats: STATS15,
}

const OBJS_EMPTY = { total: 0, page: 1, per_page: 200, objects: [] }

function mockTask2(page: Page, meta: typeof META7, city: boolean) {
  void page.route('**/tiles.openfreemap.org/**', (route) => {
    if (route.request().url().includes('/styles/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MIN_STYLE) })
    }
    return route.fulfill({ status: 204, body: '' })
  })
  void page.route('**/api/**', (route) => {
    const u = new URL(route.request().url())
    const p = u.pathname.replace(/\/+$/, '')
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    if (p.endsWith('/api/meta')) return json(meta)
    if (p.endsWith('/api/geocode')) return json(GEO)
    if (p.endsWith('/api/objects/map')) return json(city ? FX15 : fxForT2(u.searchParams.get('bbox')))
    // PB-30: nationwide pill — один мок на все виды/фильтры.
    if (p.endsWith('/api/objects/map/stats')) return json(NATION_STATS)
    if (p.includes('/api/zones/geojson')) {
      // ids регионов (101/102) — REG_GJ; ids municipal (201 / 11-13) —
      // полигоны municipal-уровня.
      const ids = (u.searchParams.get('ids') ?? '').split(',').map(Number)
      if (ids.includes(101) || ids.includes(102)) return json(REG_GJ)
      return json(city ? MUNI15 : MUNI_T2)
    }
    if (p.endsWith('/api/objects')) return json(OBJS_EMPTY)
    return route.fulfill({ status: 404, body: 'no' })
  })
}

async function openMap(page: Page, testInfo: TestInfo, meta: typeof META7, city = false): Promise<void> {
  pinLocale(page, testInfo)
  mockTask2(page, meta, city)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

async function canvasCenter(page: Page): Promise<{ x: number; y: number; box: { x: number; y: number; width: number; height: number } }> {
  const box = (await page.locator('.map-canvas').boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box }
}

test.describe('PB task2 — поведение карты как в Valuo', () => {
  // Критерий 4а: URL lat/lng/zoom применяются при загрузке страницы —
  // карта создаётся в восстановленном виде (z15 — «Česko» скрыта), URL
  // нормализован (lat=50.08750 — toFixed(5) как viewOf).
  // PB-30: легенда nationwide — NATION_STATS (110 000 … 250 000)
  // вне зависимости от восстановленного вида.
  test('T2-1: URL lat/lng/zoom применяются при загрузке', async ({ page }, testInfo) => {
    pinLocale(page, testInfo)
    mockTask2(page, META7, false)
    await page.goto('/#/map?lat=50.0875&lng=14.4213&zoom=15')
    await page.waitForSelector('.map-canvas', { timeout: 20_000 })
    await expect(page).toHaveURL(/lat=50\.08750/, { timeout: 10_000 })
    // Зум применён: вид города — «Česko» (порог z ≤ 7.6) скрыта.
    await expect(page.getByText('Česko', { exact: true })).toHaveCount(0, { timeout: 15_000 })
    // PB-30: pill nationwide (NATION_STATS: p02 11000000 минорных =
    // 110 000 Kč/m²; p98 25000000 = 250 000) — даже под узким bbox
    // восстановленного вида (bbox-зависимые STATS_NARROW не берутся).
    await expect(page.locator('.map-grad-pill')).toContainText(/110[\s,]000/, { timeout: 15_000 })
    await expect(page.locator('.map-grad-pill')).toContainText(/250[\s,]000/)
    await expect(page.locator('.map-grad-pill')).not.toContainText(/120[\s,]000/)
    await expect(page.locator('.map-grad-pill')).not.toContainText(/175[\s,]000/)
  })

  // Критерий 4б: URL lat/lng/zoom применяются при hashchange (баг:
  // onHash нормализовал URL от СТАРОЙ позиции карты → h === urlRef
  // → guard блокировал восстановление). После установки hash карта
  // летит в восстановленный вид: «Česko» скрыта. PB-30: легенда
  // nationwide — не меняется ни до, ни после hashchange.
  test('T2-2: URL lat/lng/zoom применяются при hashchange', async ({ page }, testInfo) => {
    pinLocale(page, testInfo)
    mockTask2(page, META7, false)
    await page.goto('/')
    await page.waitForSelector('.map-canvas', { timeout: 20_000 })
    await page.waitForTimeout(2000)
    // Исходно — вид страны: «Česko» видна; легенда nationwide
    // (NATION_STATS: p02 110 000 Kč/m²).
    await expect(page.getByText('Česko', { exact: true })).toBeVisible({ timeout: 10_000 })
    await expect(page.locator('.map-grad-pill')).toContainText(/110[\s,]000/, { timeout: 15_000 })
    await expect(page.locator('.map-grad-pill')).not.toContainText(/100[\s,]000/)
    await page.evaluate(() => {
      window.location.hash = '#/map?lat=50.0875&lng=14.4213&zoom=15'
    })
    // URL нормализован от целевого вида (не от старой позиции).
    await expect(page).toHaveURL(/lat=50\.08750/, { timeout: 10_000 })
    // Карта восстановилась: flyTo → zoom > 7.6 → «Česko» скрыта.
    await expect(page.getByText('Česko', { exact: true })).toHaveCount(0, { timeout: 15_000 })
    // PB-30: pill stable — nationwide-мок NATION_STATS не меняется
    // после восстановления вида (bbox-зависимые NARROW не берутся).
    await expect(page.locator('.map-grad-pill')).toContainText(/110[\s,]000/, { timeout: 15_000 })
    await expect(page.locator('.map-grad-pill')).toContainText(/250[\s,]000/)
    await expect(page.locator('.map-grad-pill')).not.toContainText(/120[\s,]000/)
    await expect(page.locator('.map-grad-pill')).not.toContainText(/175[\s,]000/)
  })

  // Критерий 1: hover по региону → тултип «название + Průměrná cena:
  // X Kč/m²» (цена — то же значение, что красит choropleth:
  // ppsm_med_minor 12000000 = 120 000 Kč/m²); курсор — pointer.
  // mouseout (угол канваса — вне полигонов) — тултип скрыт.
  test('T2-3: hover по региону — тултип с названием и ценой', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META7, false)
    const { x, y, box } = await canvasCenter(page)
    await page.mouse.move(x, y)
    const tip = page.locator('.map-region-tip')
    await expect(tip).toBeVisible({ timeout: 10_000 })
    await expect(tip).toContainText('Test kraj A')
    await expect(tip).toContainText('Průměrná cena')
    await expect(tip).toContainText(/120[\s,]000/)
    await expect(tip).toContainText('Kč/m²')
    // Подсветка активна: курсор — pointer (hover feature-state).
    await expect(page.locator('.map-canvas canvas')).toHaveCSS('cursor', 'pointer', { timeout: 5_000 })
    // Выход за полигон — тултип скрыт, hover-подсветка сброшена: курсор
    // больше не pointer (дефолт MapLibre — grab, pan-курсор интерактивного
    // контейнера; inline-стиль снят → computed наследует grab).
    await page.mouse.move(box.x + 2, box.y + 2)
    await expect(tip).toHaveCount(0, { timeout: 5_000 })
    await expect(page.locator('.map-canvas canvas')).not.toHaveCSS('cursor', 'pointer', { timeout: 5_000 })
  })

  // Критерий 2: клик по региону → drill-down: fitBounds по bbox
  // полигона (плавный зум ≥ 8 > 7.6 во всех вьюпортах — «Česko»
  // скрыта, municipal-уровень включён). PB-30: легенда nationwide —
  // стабильна через drill-down (не пересчитывается под bbox вида).
  test('T2-4: клик по региону — drill-down; pill stable nationwide', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META7, false)
    await expect(page.getByText('Česko', { exact: true })).toBeVisible({ timeout: 10_000 })
    await expect(page.locator('.map-grad-pill')).toContainText(/110[\s,]000/, { timeout: 15_000 })
    await expect(page.locator('.map-grad-pill')).not.toContainText(/100[\s,]000/)
    const { x, y } = await canvasCenter(page)
    await page.mouse.click(x, y)
    // PB-30: pill не пересчитывается после drill-down — тот же
    // NATION_STATS p02–p98 (110 000 … 250 000 Kč/m²): ни bbox-wide
    // (100/240), ни bbox-narrow (120/175) значений быть не должно.
    await expect(page.locator('.map-grad-pill')).toContainText(/110[\s,]000/, { timeout: 20_000 })
    await expect(page.locator('.map-grad-pill')).toContainText(/250[\s,]000/)
    await expect(page.locator('.map-grad-pill')).not.toContainText(/100[\s,]000/)
    await expect(page.locator('.map-grad-pill')).not.toContainText(/120[\s,]000/)
    await expect(page.locator('.map-grad-pill')).not.toContainText(/240[\s,]000/)
    // Вложенный уровень: zoom > 7.6 — «Česko» скрыта.
    await expect(page.getByText('Česko', { exact: true })).toHaveCount(0, { timeout: 15_000 })
    // URL — zoom drilled-вида (> 7.6): параметр применён и записан.
    await expect(page).toHaveURL(/zoom=[89](\.\d+)?$/, { timeout: 10_000 })
  })

  // Критерий 3: на городском зуме (z15) видны пузыри цен — estimate-
  // пины по локациям («Ø 150/90 tis. Kč/m²», порог ZONE_PIN_MIN_ZOOM
  // = 15) + центральный bubble «Ø 125 tis. Kč/m²» (ppsm_stats.avg_minor
  // — средняя цена вида). Клик по bubble — zoom к содержимому
  // кластера (URL zoom меняется).
  test('T2-5: пузыри цен видны на городском зуме; клик работает', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META15, true)
    // Estimate-пины по локациям — z15 ≥ ZONE_PIN_MIN_ZOOM.
    await expect(page.locator('.map-pin-estimate')).toHaveCount(2, { timeout: 20_000 })
    const estTexts = await page.locator('.map-pin-estimate').allTextContents()
    expect(estTexts.some((s) => s.includes('Ø 150 tis.')), `estimate-тексты: ${JSON.stringify(estTexts)}`).toBe(true)
    expect(estTexts.some((s) => s.includes('Ø 90 tis.'))).toBe(true)
    // Центральный bubble средней цены вида.
    const bubble = page.locator('.map-pin-area-bubble')
    await expect(bubble).toBeVisible({ timeout: 10_000 })
    await expect(bubble).toContainText('Ø 125 tis.')
    await expect(bubble).toContainText('Kč/m²')
    // Клик по bubble — zoom к содержимому кластера (fitBounds по extent
    // зон продаж 11+12): центр вида — центр extent (lat 50.078), URL
    // пишется на moveend. До клика центр — default_lat 50.08 (lat
    // 50.08000), поэтому смена на 50.07800 доказывает клик сработал.
    await bubble.click()
    await expect(page).toHaveURL(/lat=50\.07800/, { timeout: 10_000 })
  })
})