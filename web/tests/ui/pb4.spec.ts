// Last modified: 2026-12-08
// PB-4 — визуальное выравнивание, фаза 1: additive chrome (шапка-панель,
// круглые контролы, градиентная legend-pill, единая типографика).
// Additive-only: существующие поиск/фильтры/KPI/легенда/контролы утверждаются
// как присутствующие. Движок карты и map-данные не тронуты — моки только API.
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

// ppsm_stats — те же агрегаты, что питают KPI-полосу и градиентную pill.
// PB task3: endpoints pill — квантили p02/p98 (1 050…2 400 Kč/m²,
// паритет Valuo); сырые min/max (950…2 600) остаются в KPI-полосе.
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
  ppsm_stats: PPSM,
}

const MAP_NO_STATS = { ...MAP, ppsm_stats: null }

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

interface PB4Mocks {
  mapBody?: unknown
}

function mockPB4(page: Page, m: PB4Mocks = {}) {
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
    // PB-30: nationwide-эндпоинт pill — квантили из той же мок-фикстуры
    // (mapBody.ppsm_stats); MAP_NO_STATS → n=0/NULL → pill скрыта (PB4-4b).
    if (p.endsWith('/api/objects/map/stats')) {
      const st = (mapBody as { ppsm_stats?: { n?: number; ppsm_p02_minor?: number | null; ppsm_p98_minor?: number | null } | null } | null)?.ppsm_stats
      return json({
        n: st?.n ?? 0,
        p02_minor: st?.ppsm_p02_minor ?? null,
        p98_minor: st?.ppsm_p98_minor ?? null,
        currency: 'CZK',
      })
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

// Опции select «Комнаты» (ru) — прежние 6 целы и в начале, новые в конце
// (тот же массив, что в pb3.spec.ts): chrome не трогает фильтры.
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

// --- Пункт 1: шапка — branding chrome присутствет, существующие поиск/
// фильтры сохранены (additive-only).
// PB task1 §1: шапка — два ряда (Valuo): ряд 1 лого+сабтйтл / справа
// heart; ряд 2 поиск на всю ширину / справа Filtrovat. PB-35: на ≥md
// правый кластер ряда 1 — Valuo [Koupě|Pronájem] [Filtrovat] [heart];
// на <md кластер скрыт, сегмент живёт в диалоге фильтров
// (проверяется PB4-2/PB4-5; кластер — PB35-1/PB35-2).

test('PB4-1: шапка — лого/сабтйтл/heart/Filtrovat/rounded-поиск; сегмент в шапке по вьюпорту', async ({ page }) => {
  pinRu(page)
  mockPB4(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  const panel = page.locator('.map-header-panel')
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('propertyboss')
  // PB-35: сегмент deal-type — в Valuo-кластере ряда 1 на ≥md; на <md
  // кластер скрыт (сегмент в диалоге фильтров).
  const vw = page.viewportSize()?.width ?? 0
  if (vw >= 768) {
    await expect(panel.getByRole('button', { name: 'Koupě', exact: true })).toHaveCount(1)
    await expect(panel.getByRole('button', { name: 'Pronájem', exact: true })).toHaveCount(1)
  } else {
    await expect(panel.getByRole('button', { name: 'Koupě', exact: true })).toHaveCount(0)
    await expect(panel.getByRole('button', { name: 'Pronájem', exact: true })).toHaveCount(0)
  }
  await expect(page.getByRole('button', { name: 'Filtrovat', exact: true })).toBeVisible()
  await expect(panel.locator('.map-heart')).toBeVisible()
  // 320×568: панель компактна — сабтйтл и поле поиска шапки скрыты
  // (max-[360px]:hidden), чтобы не накрывать центр карты (пины должны
  // оставаться видимыми и кликабельными); голая строка поиска PB в
  // топ-баре сохранена на любой ширине.
  const small = (page.viewportSize()?.width ?? 0) < 360
  if (small) {
    // PB-5 (пункт 3): поле поиска шапки слито в топ-бар — на любой
    // ширине на экране один поиск-бар (.map-search).
    await expect(page.locator('.map-header-search')).toHaveCount(0)
    await expect(page.locator('.map-search input')).toBeVisible()
    return
  }
  // PB-8 (пункт 3): подпись под лого — чешская лексика Valuo (фиксирована
  // вне локали, прецедент Koupě/Pronájem).
  await expect(panel).toContainText('mapa nemovitostí')
  // PB-5 (пункт 3): ОДИН видимый поиск-бар — chrome rounded-поле
  // (.map-search) с лупой; .map-header-search слито в него и удалено.
  await expect(page.locator('.map-header-search')).toHaveCount(0)
  const search = page.locator('.map-search')
  await expect(search).toBeVisible()
  await expect(search.locator('> svg')).toHaveCount(1)
  await expect(search.locator('input')).toBeVisible()
  const radius = await search.evaluate((el) => parseFloat(getComputedStyle(el).borderRadius))
  expect(radius).toBeGreaterThan(0)
})

// --- Пункт 1: тогл Koupě/Pronájem управляет существующим deal_type.
// PB task1 §1: сегмент переехал из шапки в диалог «Filtrovat» —
// открываем диалог и кликаем сегмент внутри него.

test('PB4-2: тогл в диалоге — Pronájem ставит deal_type=rent в API/URL, повторный клик снимает', async ({ page }) => {
  pinRu(page)
  const m = mockPB4(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  await expect
    .poll(() => m.mapCalls.length, { timeout: 10_000 })
    .toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg).toBeVisible()
  await dlg.getByRole('button', { name: 'Pronájem', exact: true }).click()
  await expect(page).toHaveURL(/deal_type=rent/, { timeout: 10_000 })
  await expect
    .poll(() => m.mapCalls[m.mapCalls.length - 1]?.get('deal_type'), { timeout: 10_000 })
    .toBe('rent')
  await dlg.getByRole('button', { name: 'Pronájem', exact: true }).click()
  await expect
    .poll(() => m.mapCalls[m.mapCalls.length - 1]?.get('deal_type'), { timeout: 10_000 })
    .toBeNull()
})

// --- Пункт 2: круглые контролы; zoom работает; info-поповер открывается.
// PB task1 §3: в правом вертикальном стеке 5 круглых контролов —
// Geolokace/O mapě/Přiblížit/Oddálит/Vrstvy (иконка Layers).

test('PB4-3: круглые контролы — locate/info/zoom+/zoom−/vrstvy; zoom меняет URL', async ({ page }) => {
  pinRu(page)
  mockPB4(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  // PB-10 (пункт 1): aria-подписи контролов — чешская лексика вне локали.
  // PB task1 §3: стек из 5 контролов виден на любой ширине — на 320×568 он
  // прижат под legend-pill (top-[13rem]), колонка целиком помещается на
  // карте без наложений (замер 12.12), поэтому проверки полные везде.
  const names = ['Geolokace', 'O mapě', 'Přiblížit', 'Oddálit', 'Vrstvy']
  for (const name of names) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  }
  // PB-5 (пункт 1): контролы ИСТИННО круглые — равные bbox и радиус
  // ≥ половины ширины (rounded-full), белая карточка без обводки.
  for (const name of names) {
    const geo = await page.getByRole('button', { name, exact: true }).evaluate((el) => {
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return { w: r.width, h: r.height, radius: parseFloat(cs.borderRadius), border: cs.borderTopWidth }
    })
    expect(Math.abs(geo.w - geo.h)).toBeLessThanOrEqual(1)
    expect(geo.radius).toBeGreaterThanOrEqual(geo.w / 2 - 1)
    expect(geo.border).toBe('0px')
  }
  // PB task1 §3: текстовые кнопки нижнего ряда (Filtry/Vrstvy/Moje
  // umístění) удалены с экрана — на ≥sm остался только плавающий
  // «Hledat v této oblasti» при смещении карты (отдельные тесты).
  await expect(page.getByRole('button', { name: 'Filtry', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Přiblížit', exact: true }).click()
  await expect(page).toHaveURL(/zoom=12/, { timeout: 10_000 })
  const info = page.getByRole('button', { name: 'O mapě', exact: true })
  await info.click()
  // PB-10 (пункт 1): тело about-поповера — чешская лексика.
  await expect(page.getByText('PropertyBoss zobrazuje inzáty')).toBeVisible()
  await info.click()
  await expect(page.getByText('PropertyBoss zobrazuje inzáty')).toBeHidden()
})

// --- Пункт 3: градиентная pill + KPI + легенда отклонений соседствуют.

test('PB4-4: градиентная pill видна при агрегатах; KPI цел; легенда opt-in; без агрегатов pill скрыта', async ({ page }) => {
  pinRu(page)
  mockPB4(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  await expect(page.locator('.map-grad')).toBeVisible()
  // PB-10 (пункт 1): aria pill и KPI — чешская лексика вне локали.
  const pill = page.getByLabel('Rozsah ceny za m²')
  await expect(pill).toBeVisible()
  // PB-9 (пункт 2): KPI-полоса opt-in (Valuo статистики не имеет) —
  // включаем чекбоксом «Panel statistik», данные целы.
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.getByLabel('Panel statistik').check()
  await expect(page.getByLabel('Statistiky oblasti')).toBeVisible()
  // PB-8 (пункт 2): легенда отклонений скрыта по умолчанию — включается
  // чекбоксом «Легенда отклонений» в поповере «Слои» (PB8-тесты).
  await expect(page.locator('.map-legend')).toHaveCount(0)
  // PB task3: pill показывает квантили p02–p98 сервера (мок: 1 050 … 2 400
  // Kč/m², паритет Valuo); сырые min/max (950 … 2 600) остаются в KPI.
  await expect(pill).toContainText(/1[\s,]050/)
  await expect(pill).toContainText(/2[\s,]400/)
  await expect(pill).not.toContainText(/950/)
})

test('PB4-4b: без ppsm_stats градиентная pill скрыта; легенда отклонений opt-in', async ({ page }) => {
  pinRu(page)
  mockPB4(page, { mapBody: MAP_NO_STATS })
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  await expect(page.locator('.map-grad')).toHaveCount(0)
  // PB-8 (пункт 2): легенда отклонений по умолчанию скрыта (opt-in слой).
  await expect(page.locator('.map-legend')).toHaveCount(0)
})

// --- Пункт 1: Filtrovat открывает тот же диалог с прежними опциями.
// PB task1 §1: в диалоге теперь и сегмент deal-type Koupě/Pronájem.

test('PB4-5: Filtrovat открывает фильтры; сегмент deal-type в диалоге; опции «Комнаты» прежние', async ({ page }) => {
  pinRu(page)
  mockPB4(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg).toBeVisible()
  // PB task1 §1: сегмент deal-type переехал в диалог фильтров.
  await expect(dlg.getByRole('button', { name: 'Koupě', exact: true })).toBeVisible()
  await expect(dlg.getByRole('button', { name: 'Pronájem', exact: true })).toBeVisible()
  await expect(dlg.getByLabel('Комнаты').locator('option')).toHaveText(ROOMS_OPTIONS_RU)
})

// --- Пункт 4: единый font-family по chrome (body / шапка / DOM карты).

test('PB4-6: типографика — один font-family у body, шапки и контейнера карты', async ({ page }) => {
  pinRu(page)
  mockPB4(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  const fonts = await page.evaluate(() => {
    const ff = (sel: string) => {
      const el = document.querySelector(sel)
      return el ? getComputedStyle(el).fontFamily : null
    }
    return {
      body: ff('body'),
      panel: ff('.map-header-panel'),
      map: ff('.maplibregl-map'),
    }
  })
  expect(fonts.body).toBeTruthy()
  expect(fonts.panel).toBeTruthy()
  expect(fonts.map).toBeTruthy()
  expect(fonts.map).toContain('system-ui')
  expect(fonts.body).toBe(fonts.panel)
  expect(fonts.body).toBe(fonts.map)
})

// --- Регрессия: существующий поиск по '.map-search input' работает.

test('PB4-7: регрессия — поиск в существующей строке уходит в API параметром q', async ({ page }) => {
  pinRu(page)
  const m = mockPB4(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  await page.locator('.map-search input').fill('Test')
  await page.locator('.map-search input').press('Enter')
  await expect
    .poll(() => m.listCalls.some((c) => c.get('q') === 'Test'), { timeout: 10_000 })
    .toBe(true)
})