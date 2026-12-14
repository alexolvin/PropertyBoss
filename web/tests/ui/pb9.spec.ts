// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-08
// PB-9 — приёмочные тесты (additive-only, пункт 2): KPI-полоса агрегатов
// и нижняя панель разделов на карте — opt-in как легенда (Valuo ни того,
// ни другого не имеет): по умолчанию ВЫКЛ, чекбоксы «Панель статистики» /
// «Панель разделов» в поповере «Слои»; функционал и данные сохранены
// полностью (включая навигацию вкладками после включения). В разделах
// вне карты панель видна всегда.
// Локаль закреплена по проекту (ru/en): подписи чекбоксов — i18n.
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

const GEO = {
  results: [
    { display_name: 'Václavské náměstí, Praha', lat: 50.081, lng: 14.427, type: 'square' },
    { display_name: 'Pařížská 15, Praha', lat: 50.09, lng: 14.42, type: 'street' },
  ],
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
  attributes: {},
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

function mockPB9(page: Page) {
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
    if (p.endsWith('/api/geocode')) return json(GEO)
    if (p.endsWith('/api/objects/map')) return json(MAP)
    if (p.endsWith('/api/objects')) {
      return json({ total: 1, page: 1, per_page: 50, objects: [OBJ] })
    }
    if (p.includes('/api/zones/geojson')) return json({ type: 'FeatureCollection', features: [] })
    return route.fulfill({ status: 404, body: 'no' })
  })
}

// --- Пункт 2: по умолчанию на карте нет KPI-полосы и панели разделов
// (Valuo: ни статистического блока, ни вкладок); в поповере «Vrstvy»
// два новых чекбокса, по умолчанию выключены (PB-10: подписи чешские).
test('PB9-1: карта по умолчанию — KPI и панель разделов скрыты, чекбоксы в «Слои»', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB9(page)
  await page.goto('/')
  await page.waitForSelector('.map-page', { timeout: 20_000 })
  await expect(page.locator('.map-kpi')).toHaveCount(0)
  await expect(page.locator('.tabbar')).toHaveCount(0)
  // PB-10 (пункт 1): подписи chrome карты фиксированы вне локали — чешские.
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  const panel = page.locator('.map-layers')
  // PB-10 (пункт 2): + чекбокс нижней панели; PB-11 (пункт 1): + чекбокс
  // маркеров; PB-57 (пункт 1): + «Choropleth cen» — всего 9.
  await expect(panel.locator('input[type="checkbox"]')).toHaveCount(9)
  const kpiCb = panel.getByLabel('Panel statistik')
  const tabCb = panel.getByLabel('Panely sekcí')
  await expect(kpiCb).not.toBeChecked()
  await expect(tabCb).not.toBeChecked()
})

// --- Пункт 2: KPI opt-in — включение возвращает агрегаты полностью,
// выключение скрывает полосу (данные не теряются).
test('PB9-2: KPI opt-in — чекбокс включает агрегаты, повторный выключает', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB9(page)
  await page.goto('/')
  await page.waitForSelector('.map-page', { timeout: 20_000 })
  // PB-10 (пункт 1): подписи chrome карты фиксированы вне локали — чешские.
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  const kpiCb = page.locator('.map-layers').getByLabel('Panel statistik')
  await kpiCb.check()
  const kpi = page.locator('.map-kpi')
  await expect(kpi).toBeVisible({ timeout: 10_000 })
  // Данные сохранены полностью: выборка и агрегаты на месте.
  const txt = (await kpi.textContent()) ?? ''
  expect(txt).toContain('n=120')
  await kpiCb.uncheck()
  await expect(kpi).toHaveCount(0)
})

// --- Пункт 2: панель разделов opt-in — включение возвращает все четыре
// вкладки и навигацию; вне карты панель видна всегда (навигация целая).
test('PB9-3: панель разделов opt-in — вкладки и навигация после включения', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB9(page)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  // PB-10 (пункт 1): подписи chrome карты фиксированы вне локали — чешские.
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  const tabCb = page.locator('.map-layers').getByLabel('Panely sekcí')
  await tabCb.check()
  const tab = page.locator('.tabbar')
  await expect(tab).toBeVisible({ timeout: 10_000 })
  await expect(tab.locator('a')).toHaveCount(4)
  // Навигация вкладками живая: карта → объекты → обратно на карту.
  await page.locator('.tabbar a[href="#/list"]').click()
  await expect(page).toHaveURL(/#\/list/, { timeout: 10_000 })
  // Вне карты панель видна по умолчанию (инвариант навигации).
  await expect(page.locator('.tabbar')).toHaveCount(1)
  await page.locator('.tabbar a[href="#/"]').click()
  await expect(page).toHaveURL(/#\//, { timeout: 10_000 })
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  // Состояние переживает смену раздела: панель на карте включена.
  await expect(page.locator('.tabbar')).toHaveCount(1)
})