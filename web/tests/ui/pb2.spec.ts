// Last modified: 2026-12-08
// PB-2 — additive-дополнение значений фильтров до полноты Valuo:
// тип объекта (+chaty/chalupy), собственность (+státní/obecní, +jiný),
// состояние (+новостройка, +luxus). Additive-only: существующие опции
// и их порядок утверждаются точными массивами option-текстов.
// Локаль закреплена как ru (строки утверждаются русские; en-ключи
// зеркальны и покрываются существующим сьютом).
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

// Пустая выборка — правило 3 задания: опция без данных (cottage)
// фильтрует в пустой список без ошибок.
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
  attributes: { condition: 'good', floor: '3', year_built: '1998' },
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

interface PB2Mocks {
  mapBody?: unknown
}

// Роутер с записью вызовов map/list — для утверждений о параметрах
// запроса (те же маршруты, что в pb1.spec.ts).
function mockPB2(page: Page, m: PB2Mocks = {}) {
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

// --- Пункт 1: тип объекта — chaty/chalupy (≥3 опции, выбор без ошибок).

test('PB2-1: тип объекта — chaty/chalupy добавлена, фильтрует в пустую выборку', async ({ page }) => {
  pinRu(page)
  const m = mockPB2(page, { mapBody: MAP_EMPTY })
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  await expect
    .poll(() => m.mapCalls.length, { timeout: 10_000 })
    .toBeGreaterThan(0)
  // PB-10 (пункт 1): кнопка chrome карты — чешская лексика вне локали;
  // диалог фильтров остаётся локализованным (i18n сохранены).
  await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
  const dlg = page.getByRole('dialog')
  const sel = dlg.getByLabel('Тип объекта')
  // Additive-only: существующие опции и порядок сохранены, новая — в конце.
  await expect(sel.locator('option')).toHaveText([
    'Все типы',
    'квартира',
    'дом',
    'chaty/chalupy (дачи/шале)',
  ])
  await sel.selectOption('cottage')
  await dlg.getByRole('button', { name: 'Применить' }).click()
  await expect(dlg).toBeHidden()
  await expect(page).toHaveURL(/property_type=cottage/, { timeout: 10_000 })
  await expect
    .poll(() => m.mapCalls[m.mapCalls.length - 1]?.get('property_type'), { timeout: 10_000 })
    .toBe('cottage')
  // Данных нет — пустая выборка без падения (правило 3).
  await expect(page.locator('.map-page')).toBeVisible()
})

// --- Пункт 2: собственность — státní/obecní и jiný (≥4 опции).

test('PB2-2: собственность — 4 опции, каждая выбираема и уходит в API', async ({ page }) => {
  pinRu(page)
  const m = mockPB2(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  await expect
    .poll(() => m.mapCalls.length, { timeout: 10_000 })
    .toBeGreaterThan(0)
  const values: Array<[string, string]> = [
    ['osobni', 'частная'],
    ['druzstevni', 'кооперативная'],
    ['statni_obecni', 'гос./общинная (státní/obecní)'],
    ['jiny', 'иная (jiný)'],
  ]
  // PB-10 (пункт 1): кнопка chrome карты — чешская лексика вне локали;
  // диалог фильтров остаётся локализованным (i18n сохранены).
  await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
  const dlg = page.getByRole('dialog')
  const sel = dlg.getByLabel('Форма собственности')
  await expect(sel.locator('option')).toHaveText(['Не важно', ...values.map(([, l]) => l)])
  for (const [value] of values) {
    if (await dlg.isHidden()) {
      // PB-10 (пункт 1): кнопка chrome карты — чешская лексика вне локали;
      // диалог фильтров остаётся локализованным (i18n сохранены).
      await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
    }
    await sel.selectOption(value)
    await dlg.getByRole('button', { name: 'Применить' }).click()
    await expect(dlg).toBeHidden()
    await expect
      .poll(() => m.mapCalls[m.mapCalls.length - 1]?.get('ownership_type'), { timeout: 10_000 })
      .toBe(value)
  }
})

// --- Пункт 3: состояние — новостройка и Luxus (≥6 опций, 5 прежних целы).

test('PB2-3: состояние — 5 прежних опций сохранены, newBuild и luxusni выбираемы', async ({ page }) => {
  pinRu(page)
  const m = mockPB2(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  await expect
    .poll(() => m.mapCalls.length, { timeout: 10_000 })
    .toBeGreaterThan(0)
  // PB-10 (пункт 1): кнопка chrome карты — чешская лексика вне локали;
  // диалог фильтров остаётся локализованным (i18n сохранены).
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
    // PB-3 (additive): новое значение «до реконструкции» в конце списка.
    'до реконструкции',
  ])
  for (const value of ['newBuild', 'luxusni']) {
    if (await dlg.isHidden()) {
      // PB-10 (пункт 1): кнопка chrome карты — чешская лексика вне локали;
      // диалог фильтров остаётся локализованным (i18n сохранены).
      await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
    }
    await sel.selectOption(value)
    await dlg.getByRole('button', { name: 'Применить' }).click()
    await expect(dlg).toBeHidden()
    await expect
      .poll(() => m.mapCalls[m.mapCalls.length - 1]?.get('condition'), { timeout: 10_000 })
      .toBe(value)
  }
})

// --- Пункт 4 (deep-link): новые значения восстанавливаются из URL.

test('PB2-4: deep-link — новые значения фильтров восстанавливаются из URL', async ({ page }) => {
  pinRu(page)
  const m = mockPB2(page)
  await page.goto(
    '/#/map?country=CZ&property_type=cottage&condition=newBuild&ownership_type=statni_obecni',
  )
  await page.waitForSelector('.map-page', { timeout: 20_000 })
  await expect
    .poll(
      () =>
        m.mapCalls.some(
          (c) =>
            c.get('property_type') === 'cottage' &&
            c.get('condition') === 'newBuild' &&
            c.get('ownership_type') === 'statni_obecni',
        ),
      { timeout: 10_000 },
    )
    .toBe(true)
  // PB-10 (пункт 1): кнопка chrome карты — чешская лексика вне локали;
  // диалог фильтров остаётся локализованным (i18n сохранены).
  await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg.getByLabel('Тип объекта')).toHaveValue('cottage')
  await expect(dlg.getByLabel('Состояние')).toHaveValue('newBuild')
  await expect(dlg.getByLabel('Форма собственности')).toHaveValue('statni_obecni')
})

// --- Пункт 1 (список): ListPage синхронизирован — cottage в select и в API.

test('PB2-5: список — chaty/chalupy в select и в параметре API', async ({ page }) => {
  pinRu(page)
  const m = mockPB2(page)
  await page.goto('/#/objects?property_type=cottage')
  await page.waitForSelector('.refresh-btn', { timeout: 20_000 })
  await expect
    .poll(() => m.listCalls.some((c) => c.get('property_type') === 'cottage'), { timeout: 10_000 })
    .toBe(true)
  await page.locator('.filter-btn').click()
  const dlg = page.getByRole('dialog')
  const sel = dlg.getByLabel('Тип недвижимости')
  await expect(sel.locator('option')).toHaveText([
    'Все типы',
    'квартира',
    'дом',
    'chaty/chalupy (дачи/шале)',
  ])
  await expect(sel).toHaveValue('cottage')
})