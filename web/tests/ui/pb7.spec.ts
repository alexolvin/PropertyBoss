// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-08
// PB-7 — приёмочные тесты фазы 3 (доводка к паритету с Valuo):
// 1. поиск — по ЦЕНТРУ плавающей панели шапки (X-центр поиска = X-центр
//    панели) на любой ширине, включая 1440 (PB7-5); функционал
//    (автодополнение, URL-state, сегмент-pill) цел;
// 2. номерные маркеры количества (cells) поверх choropleth — вторичный
//    слой: приглушены (opacity < 1), но видимы, кликабельны и не теряют
//    тап-таргет 44×44; клик по полигону зоны — боковая панель (PB-58).
// Локаль закреплена ru (как в pb6.spec.ts).
import { test, expect, type Page } from '@playwright/test'

if (!process.cwd().includes('web')) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

function pinRu(page: Page) {
  page.addInitScript(() => localStorage.setItem('pb.locale', 'ru'))
}

// PB-10 (пункт 2): нижняя панель opt-in — включаем чекбоксом «Panel
// seznamu» в поповере «Vrstvy» перед сценариями со шторкой.
async function enableSheet(page: Page) {
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.locator('.map-layers').getByLabel('Panel seznamu').check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
}

// PB-11 (пункт 1): маркеры — opt-in; включаем чекбоксом «Markery
// objektů» в поповере «Vrstvy» перед сценариями с номерными маркерами.
async function enableMarkers(page: Page) {
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.locator('.map-layers').getByLabel('Markery objektů').check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
}

const META = {
  currencies: [{ code: 'CZK', exponent: 2 }],
  countries: ['CZ'],
  market_currencies: { CZ: 'CZK' },
  deal_types: ['sale', 'rent'],
  fx_last_rate_date: null,
  map: {
    style_url: 'https://tiles.openfreemap.org/styles/positron',
    points_max: 500,
    default_lng: 14.4,
    default_lat: 50.05,
    default_zoom: 11,
    zone_color_min_n: 30,
  },
}

// Choropleth-фикстура как в pb6.spec.ts: 4 широтные полосы с ценами за м²
// (квартильная шкала green→yellow→orange→red).
const AREAS = [
  { zone_id: 1, count: 5, mixed: false, dev_class: 'far_above', ppsm_minor: 900000 },
  { zone_id: 2, count: 6, mixed: false, dev_class: 'above', ppsm_minor: 400000 },
  { zone_id: 3, count: 7, mixed: false, dev_class: 'near', ppsm_minor: 200000 },
  { zone_id: 4, count: 8, mixed: false, dev_class: 'below', ppsm_minor: 100000 },
]

// Номерные маркеры количества (cells): 4 ячейки вокруг центра выборки
// (14.4, 50.05, z11) со сдвигом −150…0 px по Y (≈2268 CSS px/deg): в
// безопасной зоне (между плавающей шапкой и нижним chrome) на всех
// вьюпортах 320/390/430 — маркеры видимы и кликабельны.
const CELLS = [
  { lat: 50.05, lng: 14.4, count: 5, dev_class: 'far_above', mixed: false },
  { lat: 50.028, lng: 14.4, count: 6, dev_class: 'above', mixed: false },
  { lat: 50.006, lng: 14.4, count: 7, dev_class: 'near', mixed: false },
  { lat: 49.984, lng: 14.4, count: 8, dev_class: 'below', mixed: false },
]

const MAP = {
  mode: 'cells',
  total: 26,
  points: [],
  cells: CELLS,
  areas: AREAS,
  // PB-13 (пункт 1): choropleth читает districts (municipality-
  // агрегат) — та же фикстура зон.
  districts: AREAS,
  // PB-12 (пункт 1): regions в API сохранены (additive); choropleth
  // их не читает — фикстура для полноты ответа.
  regions: AREAS,
  ppsm_stats: {
    n: 120,
    avg_minor: 152000,
    median_minor: 140000,
    min_minor: 95000,
    max_minor: 260000,
    currency: 'CZK',
  },
}

const BANDS: Array<{ id: number; y0: number; y1: number }> = [
  { id: 1, y0: 50.085, y1: 50.13 },
  { id: 2, y0: 50.05, y1: 50.085 },
  { id: 3, y0: 50.015, y1: 50.05 },
  { id: 4, y0: 49.95, y1: 50.015 },
]
const ZONES_GJ = {
  type: 'FeatureCollection',
  features: BANDS.map((b) => ({
    type: 'Feature',
    properties: { id: b.id },
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [14.0, b.y0],
        [14.8, b.y0],
        [14.8, b.y1],
        [14.0, b.y1],
        [14.0, b.y0],
      ]],
    },
  })),
}

const GEO = {
  results: [
    { display_name: 'Václavské náměstí, Praha', lat: 50.081, lng: 14.427, type: 'square' },
    { display_name: 'Pařížská 15, Praha', lat: 50.09, lng: 14.42, type: 'street' },
  ],
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

function mockPB7(page: Page) {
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
    if (p.endsWith('/api/meta')) return json(META)
    if (p.endsWith('/api/geocode')) return json(GEO)
    if (p.endsWith('/api/objects/map')) return json(MAP)
    if (p.includes('/api/zones/geojson')) return json(ZONES_GJ)
    return route.fulfill({ status: 404, body: 'no' })
  })
}

test.beforeEach(async ({ page }) => {
  pinRu(page)
  mockPB7(page)
})

// --- Пункт 1: поиск — PB-61 ось 1: шапка одноуровневая, поиск в
// едином ряду (левый край у левого края панели — поиск не смещён
// вправо, как до PB-7); функционал (автодополнение, URL-state,
// сегмент-pill) цел.
test('PB7-1: одноуровневый ряд — поиск левым краем у панели (не смещён вправо)', async ({ page }) => {
  await page.goto('/')
  await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
  const panel = page.locator('.map-header-panel')
  const search = page.locator('.map-header-panel .map-search')
  await expect(search).toHaveCount(1)
  const pb = await panel.boundingBox()
  const sb = await search.boundingBox()
  expect(pb).not.toBeNull()
  expect(sb).not.toBeNull()
  // Поиск не шире панели и внутри неё по горизонтали.
  expect(sb!.x).toBeGreaterThanOrEqual(pb!.x - 1)
  expect(sb!.x + sb!.width).toBeLessThanOrEqual(pb!.x + pb!.width + 1)
  // PB-61 ось 1: единый ряд — поиск вертикально центрирован в панели
  // (тот же уровень, что и chrome); левый край у левого края панели
  // (не смещён вправо). На <md левая группа (вордмарк) свёрнута —
  // колонка поиска начинается от padding-а панели.
  expect(Math.abs(sb!.y + sb!.height / 2 - (pb!.y + pb!.height / 2))).toBeLessThanOrEqual(12)
  expect(sb!.x - pb!.x).toBeLessThanOrEqual(20)
  // Поиск занимает бо́льшую часть ряда (flex-1 колонка; правая группа —
  // heart + иконка фильтров).
  expect(sb!.width).toBeGreaterThanOrEqual(pb!.width * 0.6)
})

// --- Пункт 1 (регрессия функционала): автодополнение и сегмент-pill
// Koupě/Pronájem (aria-pressed + deal_type в URL) после перестановки.
// PB task1 §1: сегмент переехал из шапки в диалог «Filtrovat».
test('PB7-2: функционал поиска и сегмент-pill целы (автодополнение, deal_type)', async ({ page }) => {
  await page.goto('/')
  await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
  const input = page.locator('.map-search input')
  await expect(input).toHaveAttribute('role', 'combobox')
  await input.fill('Praha')
  const list = page.locator('#pb-ac-list')
  await expect(list).toBeVisible({ timeout: 10_000 })
  await expect(list.locator('[role="option"]')).toHaveCount(2)
  // Сегмент-pill в диалоге фильтров: активное состояние + deal_type в
  // URL + повторный тап — сброс (второе репрезентирование фильтра).
  await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg).toBeVisible()
  const rent = dlg.getByRole('button', { name: 'Pronájem', exact: true })
  await expect(rent).toHaveAttribute('aria-pressed', 'false')
  await rent.click()
  await expect(rent).toHaveAttribute('aria-pressed', 'true')
  await expect
    .poll(async () => decodeURIComponent((await page.evaluate(() => location.hash)).toString()), {
      timeout: 10_000,
    })
    .toContain('deal_type=rent')
  await rent.click()
  await expect(rent).toHaveAttribute('aria-pressed', 'false')
  await expect
    .poll(async () => decodeURIComponent((await page.evaluate(() => location.hash)).toString()), {
      timeout: 10_000,
    })
    .not.toContain('deal_type')
})

// --- Пункт 2: номерные маркеры количества — вторичный слой: приглушены
// (opacity < 1), видимы, тап-таргет 44×44 цел, клик работает (шторка
// expanded — поведение cells-маркера PB-1 сохранено).
test('PB7-3: номерные маркеры приглушены, но видимы и кликабельны', async ({ page }) => {
  await page.goto('/')
  // PB-11 (пункт 1): маркеры opt-in — включаем до ожидания маркеров.
  await enableMarkers(page)
  await page.waitForSelector('.map-pin-count', { timeout: 20_000 })
  const pins = page.locator('.map-pin-count')
  expect(await pins.count()).toBe(CELLS.length)
  const first = pins.first()
  const geo = await first.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    return {
      w: r.width,
      h: r.height,
      opacity: Number(cs.opacity),
      fontSize: parseFloat(cs.fontSize),
      aria: el.getAttribute('aria-label'),
    }
  })
  // Приглушены: opacity < 1 (и не вырожденно — маркер виден).
  expect(geo.opacity).toBeGreaterThan(0)
  expect(geo.opacity).toBeLessThan(1)
  // Видимы и кликабельны: тап-таргет ≥44×44 (U41.2), осмысленный aria-label.
  expect(geo.w).toBeGreaterThanOrEqual(44)
  expect(geo.h).toBeGreaterThanOrEqual(44)
  expect(geo.aria).toBeTruthy()
  // Меньший шрифт чем у базового пина (0.75rem = 12px) — мягче начертание.
  expect(geo.fontSize).toBeLessThanOrEqual(12)
  // Клик работает: поведение cells-маркера сохранено (шторка expanded).
  // PB-10 (пункт 2): шторка opt-in — включаем перед проверкой классов.
  await enableSheet(page)
  const sheet = page.locator('.map-sheet')
  await expect(sheet).toHaveClass(/map-sheet-collapsed/)
  await first.click()
  await expect(sheet).toHaveClass(/map-sheet-expanded/, { timeout: 10_000 })
})

// --- Пункт 2 (регрессия choropleth): клик по полигону зоны — боковая
// панель зоны при живых номерных маркерах количества (PB-58).
test.describe('choropleth-навигация', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('PB7-4: клик по полигону зоны — боковая панель (маркеры не мешают)', async ({ page }) => {
    await page.goto('/')
    // PB-11 (пункт 1): маркеры opt-in — сценарий «живые маркеры» включает.
    await enableMarkers(page)
    await page.waitForSelector('.map-pin-count', { timeout: 20_000 })
    await page.waitForTimeout(1500)
    // Южная полоса (green, zone 4): точка клика вне номерных маркеров.
    await page.mouse.click(195, 674)
    // PB-58: клик по полигону открывает боковую панель зоны (additive
    // zone=4 в URL), а не полноэкранный переход; маркеры не мешают.
    await expect(page.locator('.map-sidebar')).toBeVisible({ timeout: 10_000 })
    await expect(page).toHaveURL(/zone=4/)
    await expect(page).not.toHaveURL(/#\/zones\//)
  })
})

// --- Пункт 1 (регрессия широкого вьюпорта): PB-61 ось 1 — на 1440
// шапка ОДНОУРОВНЕВАЯ (flex-row): вордмарк, поиск и Valuo-кластер на
// едином горизонтальном уровне; поиск — центрированная колонка с cap
// ≤36rem. Прежняя двухрядная flex-column схема PB task1 §1 заменена.
test.describe('широкий вьюпорт', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('PB7-5: одноуровневая шапка на 1440 — единый ряд: вордмарк, поиск, кластер', async ({ page }) => {
    await page.goto('/')
    await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
    const panel = page.locator('.map-header-panel')
    // PB-61 ось 1: шапка — единый ряд (flex-row), не два ряда column.
    expect(await panel.evaluate((el) => getComputedStyle(el).display)).toBe('flex')
    expect(await panel.evaluate((el) => getComputedStyle(el).flexDirection)).toBe('row')
    const search = page.locator('.map-header-panel .map-search')
    await expect(search).toHaveCount(1)
    const pb = await panel.boundingBox()
    const sb = await search.boundingBox()
    expect(pb).not.toBeNull()
    expect(sb).not.toBeNull()
    // Единый уровень: поиск — правее вордмарка, вертикальные центры в
    // одной полосе (±12px).
    const wordmark = panel.locator('span').first()
    const wb = await wordmark.boundingBox()
    expect(wb).not.toBeNull()
    expect(Math.abs(sb!.y + sb!.height / 2 - (wb!.y + wb!.height / 2))).toBeLessThanOrEqual(12)
    expect(sb!.x).toBeGreaterThan(wb!.x + wb!.width)
    // Поиск — центрированная колонка с cap 36rem (не на всю ширину
    // ряда: по краям вордмарк и Valuo-кластер).
    expect(sb!.width).toBeGreaterThanOrEqual(400)
    expect(sb!.width).toBeLessThanOrEqual(36 * 16 + 1)
    // PB-35: иконка Filtrovat — точка входа на <md; на ≥md скрыта
    // (md:hidden), Valuo-кластер — в правой группе (PB-61 ось 1).
    const vw = page.viewportSize()?.width ?? 1440
    if (vw >= 768) {
      await expect(page.locator('.map-filt-row2')).toBeHidden()
      const cluster = panel.locator('.map-header-cluster')
      await expect(cluster).toBeVisible()
      await expect(cluster.getByRole('button', { name: 'Koupě', exact: true })).toBeVisible()
      await expect(cluster.getByRole('button', { name: 'Pronájem', exact: true })).toBeVisible()
    } else {
      const fb = await page.locator('.map-filt-row2').boundingBox()
      expect(fb).not.toBeNull()
      expect(fb!.x).toBeGreaterThan(sb!.x + sb!.width)
      expect(Math.abs(fb!.y + fb!.height / 2 - (sb!.y + sb!.height / 2))).toBeLessThanOrEqual(12)
      // На <md сегмент в шапке скрыт (кластер <md hidden).
      await expect(panel.getByRole('button', { name: 'Koupě', exact: true })).toHaveCount(0)
      await expect(panel.getByRole('button', { name: 'Pronájem', exact: true })).toHaveCount(0)
    }
  })
})