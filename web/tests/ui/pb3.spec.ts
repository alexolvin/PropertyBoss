// Last modified: 2026-12-08
// PB-3 — фильтр комнат до полноты Valuo (additive-only, БЕЗ миграций):
// «6+» (rooms >= 6), kk-нотация (1+kk, 1+1, …, 5+1) с разбором на уровне
// API из disposition, состояние «до реконструкции» (preReconstruction).
// Additive-only: существующие опции и порядок утверждаются точными
// массивами option-текстов. Локаль закреплена как ru.
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

if (!fs.existsSync(path.join(process.cwd(), 'playwright.config.ts'))) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

function pinRu(page: Page) {
  page.addInitScript(() => localStorage.setItem('pb.locale', 'ru'))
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

const MAP = {
  mode: 'points',
  total: 1,
  points: [
    {
      id: 1,
      lat: 50.051,
      lng: 14.441,
      dev_class: 'below',
      has_valuation: true,
      price_minor: 850000000,
      currency: 'CZK',
      area_sqm: 54,
      ppsm_minor: 15740741,
    },
  ],
  cells: [],
  areas: [],
  ppsm_stats: null,
}

// Пустая выборка — правило 4 задания: опция без данных фильтрует в
// пустой список без ошибок/падения.
const MAP_EMPTY = {
  mode: 'points',
  total: 0,
  points: [],
  cells: [],
  areas: [],
  ppsm_stats: null,
}

const OBJ = {
  id: 1,
  country: 'CZ',
  deal_type: 'sale',
  zone_id: 1,
  zone_name: 'Praha',
  address: 'Test 1',
  area_sqm: 54,
  rooms: 2,
  price_minor: 850000000,
  currency: 'CZK',
  price_display: null,
  valuation: null,
  not_modeled: false,
  hazard: null,
  status: 'active',
  lat: 50.051,
  lng: 14.441,
  geom_kind: 'point',
  geo_confidence: 'street',
  first_seen_at: '2026-09-09T12:00:00Z',
  last_seen_at: '2026-09-09T12:00:00Z',
  delisted_at: null,
  delisted_reason: null,
  cover_photo: null,
  attributes: { condition: 'preReconstruction', floor: '3', year_built: '1998' },
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

interface PB3Mocks {
  mapBody?: unknown
}

// Роутер с записью вызовов map/list — для утверждений о параметрах
// запроса (те же маршруты, что в pb1/pb2.spec.ts).
function mockPB3(page: Page, m: PB3Mocks = {}) {
  const mapBody = m.mapBody ?? MAP
  const mapCalls: URLSearchParams[] = []
  const listCalls: URLSearchParams[] = []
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
    if (p.endsWith('/api/meta')) return json(META)
    if (p.endsWith('/api/objects/map')) {
      mapCalls.push(u.searchParams)
      return json(mapBody)
    }
    if (p.endsWith('/api/objects')) {
      listCalls.push(u.searchParams)
      return json({ total: 1, page: 1, per_page: 50, objects: [OBJ] })
    }
    if (p.includes('/api/zones/geojson')) return json({ type: 'FeatureCollection', features: [] })
    return route.fulfill({ status: 404, body: 'no' })
  })
  return { mapCalls, listCalls }
}

// Стабилизация goto/рендера (гейт PB-57, регрессия PB3-2): под нагрузкой
// полного прогона (workers=4) первичная загрузка бандла может не уложиться
// в waitForSelector — React не успевает смонтироваться, и .map-search input
// (статичная разметка шапки) не появляется. По таймауту — один reload:
// повторный запрос бандла восстанавливает монтаж; если монтаж не
// восстанавливается и после reload — ошибка пробрасывается как есть.
// Утверждения тестов не изменяются.
async function openMapPB3(page: Page) {
  await page.goto('/')
  try {
    await page.waitForSelector('.map-search input', { timeout: 20_000 })
  } catch {
    await page.reload()
    await page.waitForSelector('.map-search input', { timeout: 20_000 })
  }
}

// Опции select «Комнаты» (ru): прежние 6 целы и в начале, новые — в конце
// (порядок Valuo: kk-нотация, затем «6 и более»).
const ROOMS_OPTIONS_RU = [
  'Любое число',
  '1 комн.',
  '2 комн.',
  '3 комн.',
  '4 комн.',
  '5 комн.',
  '6 комн.',
  '1+kk',
  '1+1',
  '2+kk',
  '2+1',
  '3+kk',
  '3+1',
  '4+kk',
  '4+1',
  '5+kk',
  '5+1',
  '6 и более',
]

// --- Пункт 1: «6+» — опция в select, выбор фильтрует rooms >= 6.

test('PB3-1: комнаты — «6+» добавлена в конец, фильтрует в пустую выборку без ошибок', async ({ page }) => {
  pinRu(page)
  const m = mockPB3(page, { mapBody: MAP_EMPTY })
  await openMapPB3(page)
  await expect
    .poll(() => m.mapCalls.length, { timeout: 10_000 })
    .toBeGreaterThan(0)
  // PB-10 (пункт 1): кнопка chrome карты — чешская лексика вне локали.
  await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
  const dlg = page.getByRole('dialog')
  const sel = dlg.getByLabel('Комнаты')
  // Additive-only: существующие опции и порядок сохранены, новые — в конце.
  await expect(sel.locator('option')).toHaveText(ROOMS_OPTIONS_RU)
  await sel.selectOption('6plus')
  await dlg.getByRole('button', { name: 'Применить' }).click()
  await expect(dlg).toBeHidden()
  await expect(page).toHaveURL(/rooms=6plus/, { timeout: 10_000 })
  await expect
    .poll(() => m.mapCalls[m.mapCalls.length - 1]?.get('rooms'), { timeout: 10_000 })
    .toBe('6plus')
  // Данных нет — пустая выборка без падения (правило 4).
  await expect(page.locator('.map-page')).toBeVisible()
})

// --- Пункт 2: kk-нотация — опции выбираемы и уходят в API токенами.

test('PB3-2: комнаты — kk-нотация выбираема и фильтрует (1kk, 2plus1, 5kk)', async ({ page }) => {
  pinRu(page)
  const m = mockPB3(page)
  await openMapPB3(page)
  await expect
    .poll(() => m.mapCalls.length, { timeout: 10_000 })
    .toBeGreaterThan(0)
  for (const value of ['1kk', '2plus1', '5kk']) {
    if (await page.getByRole('dialog').isHidden()) {
      // PB-10 (пункт 1): кнопка chrome карты — чешская лексика вне локали.
      await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
    }
    const dlg = page.getByRole('dialog')
    const sel = dlg.getByLabel('Комнаты')
    await sel.selectOption(value)
    await dlg.getByRole('button', { name: 'Применить' }).click()
    await expect(dlg).toBeHidden()
    await expect
      .poll(() => m.mapCalls[m.mapCalls.length - 1]?.get('rooms'), { timeout: 10_000 })
      .toBe(value)
  }
})

// --- Пункт 4: состояние — «до реконструкции» добавлено в конец.

test('PB3-3: состояние — «до реконструкции» выбираема и уходит в API', async ({ page }) => {
  pinRu(page)
  const m = mockPB3(page)
  await openMapPB3(page)
  await expect
    .poll(() => m.mapCalls.length, { timeout: 10_000 })
    .toBeGreaterThan(0)
  // PB-10 (пункт 1): кнопка chrome карты — чешская лексика вне локали.
  await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
  const dlg = page.getByRole('dialog')
  const sel = dlg.getByLabel('Состояние')
  await expect(sel.locator('option')).toHaveText([
    'Не важно',
    'очень хорошее',
    'хорошее',
    'среднее',
    'плохое',
    'после ремонта',
    'новостройка',
    'роскошь (luxus)',
    'до реконструкции',
  ])
  await sel.selectOption('preReconstruction')
  await dlg.getByRole('button', { name: 'Применить' }).click()
  await expect(dlg).toBeHidden()
  await expect
    .poll(() => m.mapCalls[m.mapCalls.length - 1]?.get('condition'), { timeout: 10_000 })
    .toBe('preReconstruction')
})

// --- Deep-link: новые значения комнат/состояния восстанавливаются из URL.

test('PB3-4: deep-link — rooms=6plus и condition=preReconstruction восстанавливаются из URL', async ({ page }) => {
  pinRu(page)
  const m = mockPB3(page)
  await page.goto('/#/map?country=CZ&rooms=6plus&condition=preReconstruction')
  await page.waitForSelector('.map-page', { timeout: 20_000 })
  await expect
    .poll(
      () =>
        m.mapCalls.some((c) => c.get('rooms') === '6plus' && c.get('condition') === 'preReconstruction'),
      { timeout: 10_000 },
    )
    .toBe(true)
  // PB-10 (пункт 1): кнопка chrome карты — чешская лексика вне локали.
  await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg.getByLabel('Комнаты')).toHaveValue('6plus')
  await expect(dlg.getByLabel('Состояние')).toHaveValue('preReconstruction')
})

// --- Пункты 1-2 (список): ListPage синхронизирован — токены в select и в API.

test('PB3-5: список — kk-токен в select и в параметре API', async ({ page }) => {
  pinRu(page)
  const m = mockPB3(page)
  await page.goto('/#/objects?rooms=3plus1')
  await page.waitForSelector('.refresh-btn', { timeout: 20_000 })
  await expect
    .poll(() => m.listCalls.some((c) => c.get('rooms') === '3plus1'), { timeout: 10_000 })
    .toBe(true)
  await page.locator('.filter-btn').click()
  const dlg = page.getByRole('dialog')
  const sel = dlg.getByLabel('Комнаты')
  await expect(sel.locator('option')).toHaveText(ROOMS_OPTIONS_RU)
  await expect(sel).toHaveValue('3plus1')
})

// --- Регрессия: числовое значение комнат работает как прежде.

test('PB3-6: регрессия — числовое rooms=3 выбираемо и уходит в API', async ({ page }) => {
  pinRu(page)
  const m = mockPB3(page)
  await openMapPB3(page)
  await expect
    .poll(() => m.mapCalls.length, { timeout: 10_000 })
    .toBeGreaterThan(0)
  // PB-10 (пункт 1): кнопка chrome карты — чешская лексика вне локали.
  await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByLabel('Комнаты').selectOption('3')
  await dlg.getByRole('button', { name: 'Применить' }).click()
  await expect(dlg).toBeHidden()
  await expect(page).toHaveURL(/rooms=3/, { timeout: 10_000 })
  await expect
    .poll(() => m.mapCalls[m.mapCalls.length - 1]?.get('rooms'), { timeout: 10_000 })
    .toBe('3')
})