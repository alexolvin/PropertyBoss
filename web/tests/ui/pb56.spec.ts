// Last modified: 2026-12-14
// PB-56 — площадь строки списка и попапа пина := human-форма по локали.
// Truth: прод-зонд pb56 (`.a/reports/pb56_scope_2026-12-14/`, 1200
// объектов): 7 area_sqm дробные (79.8, 38.45, 104.4, …) — источник
// отдаёт сырой числовой литерал с точечным разделителем; ListPage-строка
// и попап/шторка/сайдбар MapPage интерполировали его как есть («79.8 м²»
// в обеих локалях), тогда как ObjectPage (attr_area) и остальные слоты
// серии (PB-50/51/53/54) форматируют через toLocaleString(locale) —
// в ru дробная часть через запятую. Класс — машинная форма числа
// (U23): разделитель дроби не локализован + расхождение формата одного
// и того же объекта между экранами. Фикс: 4 слота (ListPage row-facts,
// MapPage popup «Plocha», SheetCard row-facts, ObjectColumnPanel
// facts) → toLocaleString(locale), паритет с ObjectPage.
// Приёмка PB56-1..2 (все 12 проектных вьюпортов): строка #/list и
// попап #/ показывают «79,8 м²» (ru) / «79.8 m²» (en), «38,45/38.45 м²/m²»,
// контроль целого 66 не изменён; в ru сырой точечный паттерн отсутствует.
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

if (!fs.existsSync(path.join(process.cwd(), 'playwright.config.ts'))) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

const base = {
  country: 'CZ',
  deal_type: 'sale',
  zone_id: 11,
  zone_name: 'Praha 5',
  zone_level: 'municipality',
  zone_source: 'test',
  attributes: {},
  attributes_unmapped: null,
  rooms: 3,
  property_type: 'flat',
  seller_type: 'agency',
  seller_name: 'Test Reality',
  price_minor: 420000000,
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
  price_trend: null,
  price_history: [],
  listings: [],
  description_original: null,
  cover_photo: null,
  photos: [],
  geom_kind: 'point',
  geo_confidence: 'street',
}

// Три прод-формы (pb56-зонд): дробные площади + контроль целого.
// Разнесённые координаты — без кластеризации на default_zoom 11.
const OBJS = [
  { ...base, id: 171145, address: 'Test 171145', area_sqm: 79.8, lat: 50.05, lng: 14.44 },
  { ...base, id: 170442, address: 'Test 170442', area_sqm: 38.45, deal_type: 'rent', lat: 50.08, lng: 14.48 },
  { ...base, id: 171300, address: 'Test 171300', area_sqm: 66, lat: 50.11, lng: 14.52 },
]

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

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

const MAP_POINTS = {
  mode: 'points',
  total: OBJS.length,
  points: OBJS.map((o) => ({
    id: o.id,
    lat: o.lat,
    lng: o.lng,
    dev_class: 'none',
    has_valuation: false,
    price_minor: o.price_minor,
    currency: o.currency,
    area_sqm: o.area_sqm,
    ppsm_minor: null,
  })),
  cells: [],
  areas: [],
  ppsm_stats: {
    n: 3,
    avg_minor: 100000,
    median_minor: 100000,
    min_minor: 90000,
    max_minor: 110000,
    currency: 'CZK',
  },
}

function mockPB56(page: Page) {
  void page.route('**/tiles.openfreemap.org/**', (route) => {
    if (route.request().url().includes('/styles/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MIN_STYLE) })
    }
    return route.fulfill({ status: 204, body: '' })
  })
  void page.route('**/ags.cuzk.cz/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ type: 'FeatureCollection', features: [] }),
    }),
  )
  void page.route('**/api/**', async (route) => {
    const p = new URL(route.request().url()).pathname.replace(/\/+$/, '')
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    if (p.endsWith('/api/meta')) return json(META)
    if (p.endsWith('/api/geocode')) return json({ results: [] })
    if (p.endsWith('/api/objects/map')) return json(MAP_POINTS)
    if (/\/api\/objects\/\d+$/.test(p)) {
      const o = OBJS.find((x) => x.id === Number(p.match(/(\d+)$/)?.[1]))
      return o ? json(o) : route.fulfill({ status: 404, body: 'no' })
    }
    if (p.endsWith('/api/objects'))
      return json({ total: OBJS.length, page: 1, per_page: 20, objects: OBJS })
    if (p.includes('/api/zones/geojson')) return json({ type: 'FeatureCollection', features: [] })
    return route.fulfill({ status: 404, body: 'no' })
  })
}

// PB-10 (пункт 2) / PB-11 (пункт 1): шторка и маркеры — opt-in чекбоксы
// в поповере «Vrstvy» (копия pb1.spec — хелперы локальные по специ).
async function enableSheet(page: Page) {
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.locator('.map-layers').getByLabel('Panel seznamu').check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
}

async function enableMarkers(page: Page) {
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.locator('.map-layers').getByLabel('Markery objektů').check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
}

const isRu = (testInfo: TestInfo) => testInfo.project.name.endsWith('-ru')
function pinLocale(page: Page, testInfo: TestInfo) {
  page.addInitScript((l) => {
    localStorage.setItem('pb.locale', l)
    localStorage.setItem('pb.onboardingInzerat', '1')
  }, isRu(testInfo) ? 'ru' : 'en')
}

test('PB56-1: ListPage — площадь строки в human-форме локали', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB56(page)
  await page.goto('/#/list')
  await page.waitForSelector('.row', { timeout: 20_000 })

  const facts = page.locator('.row .row-facts')
  await expect(facts).toHaveCount(OBJS.length)
  const ru = isRu(testInfo)
  const sqm = ru ? 'м²' : 'm²'

  // Дробные площади: разделитель дроби по локали (ru — запятая).
  const t0 = await facts.nth(0).innerText()
  expect(t0).toContain(ru ? '79,8 м²' : '79.8 m²')
  if (ru) expect(/79\.8/.test(t0)).toBe(false)
  const t1 = await facts.nth(1).innerText()
  expect(t1).toContain(ru ? '38,45 м²' : '38.45 m²')
  if (ru) expect(/38\.45/.test(t1)).toBe(false)

  // Контроль целого: форма не изменена (66 м²/m² в обеих локалях).
  const t2 = await facts.nth(2).innerText()
  expect(t2).toContain(`66 ${sqm}`)
})

test('PB56-2: MapPage — попап «Plocha» в human-форме локали', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB56(page)
  await page.goto('/')
  await enableSheet(page)
  await enableMarkers(page)
  await page.waitForSelector('.map-pin', { timeout: 20_000 })
  // Первый пин = первый объект (171145, площадь 79.8).
  await page.locator('.map-pin').first().click()
  const pop = page.locator('.maplibregl-popup-content')
  await expect(pop).toBeVisible({ timeout: 10_000 })

  const row = pop.locator('.map-pop-row', { hasText: 'Plocha' })
  await expect(row).toHaveCount(1)
  const val = (await row.locator('span').nth(1).innerText()).trim()
  const ru = isRu(testInfo)
  expect(val).toBe(ru ? '79,8 м²' : '79.8 m²')
})