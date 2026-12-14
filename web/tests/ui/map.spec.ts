// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06
// TZ UI v5 Волна 4 — U31–U37: карта, лист, связка, поиск.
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

// PB-10 (пункт 2): нижняя панель opt-in — включаем чекбоксом «Panel
// seznamu» в поповере «Vrstvy» перед сценариями со шторкой.
async function enableSheet(page: Page) {
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.locator('.map-layers').getByLabel('Panel seznamu').check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
}

// PB-11 (пункт 1): маркеры — opt-in; включаем чекбоксом «Markery
// objektů» в поповере «Vrstvy» перед сценариями с пинами.
async function enableMarkers(page: Page) {
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.locator('.map-layers').getByLabel('Markery objektů').check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
}

const META = {
  currencies: [{ code: 'CZK', exponent: 2 }],
  countries: ['CZ'],
  market_currencies: { CZ: 'CZK' },
  deal_types: ['sale'],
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
  total: 2,
  points: [
    { id: 1, lat: 50.051, lng: 14.441, dev_class: 'below', has_valuation: true },
    { id: 2, lat: 50.062, lng: 14.452, dev_class: 'none', has_valuation: false },
  ],
  cells: [],
  areas: [],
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
  valuation: { price_deviation: -0.1, interval_low_minor: 1, interval_high_minor: 2, sample_size: 10 },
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
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

function mockMap(page: Page) {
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
    if (p.endsWith('/api/objects/map')) return json(MAP)
    if (/\/api\/objects\/\d+$/.test(p)) return json(OBJ)
    if (p.endsWith('/api/objects')) return json({ total: 2, page: 1, per_page: 50, objects: [OBJ] })
    if (p.includes('/api/zones/geojson')) return json({ type: 'FeatureCollection', features: [] })
    return route.fulfill({ status: 404, body: 'no' })
  })
}

test('U31: карта — раздел по умолчанию, canvas и легенда с процентами', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockMap(page)
  await page.goto('/')
  await page.waitForSelector('.map-page', { timeout: 20_000 })
  await expect(page.locator('.map-canvas')).toBeVisible()
  // PB-8 (пункт 2): легенда отклонений — opt-in (по умолчанию скрыта):
  // включаем чекбоксом в поповере «Vrstvy», затем утверждаем данные.
  // PB-10 (пункт 1): подписи chrome фиксированы вне локали — чешские.
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.getByLabel('Legenda odchylek').check()
  await expect(page.locator('.map-legend')).toContainText('15')
  // PB-9 (пункт 2): нижняя панель на карте opt-in — включаем, затем
  // утверждаем инвариант подсветки активной вкладки.
  await page.getByLabel('Panely sekcí').check()
  await expect(page.locator('.tabbar a').first()).toHaveClass(/active/)
})

test('U33: три положения листа — касание ручки', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockMap(page)
  await page.goto('/')
  // PB-10 (пункт 2): шторка opt-in — включаем чекбоксом в поповере.
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  await enableSheet(page)
  await page.waitForSelector('.sheet-handle', { timeout: 20_000 })
  const sheet = page.locator('.map-sheet')
  await expect(sheet).toHaveClass(/collapsed/)
  await page.locator('.sheet-handle').click()
  await expect(sheet).toHaveClass(/mid/)
  await page.locator('.sheet-handle').click()
  await expect(sheet).toHaveClass(/expanded/)
  await page.locator('.sheet-handle').click()
  await expect(sheet).toHaveClass(/collapsed/)
})

test('U35: метка → лист mid с панелью полных свойств', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockMap(page)
  await page.goto('/')
  // PB-11 (пункт 1): маркеры opt-in — включаем до ожидания пина.
  await enableMarkers(page)
  await page.waitForSelector('.map-pin', { timeout: 20_000 })
  // PB-10 (пункт 2): шторка opt-in — включаем до клика по метке.
  await enableSheet(page)
  await page.locator('.map-pin').first().click()
  await expect(page.locator('.map-sheet')).toHaveClass(/mid/)
  // PB-58 (директива 14.12): mid-шторка показывает панель полных
  // свойств объекта (objectDetails.tsx), а не обрезанное превью;
  // полноэкранного перехода к объекту нет.
  const panel = page.locator('.map-sheet-obj')
  await expect(panel).toBeVisible()
  await expect(panel.locator('.map-sidebar-title')).toHaveText('Test 1')
  // Цена мока 8 500 000 Kč (разделитель лок-зависим — регэксп).
  await expect(panel.locator('.price-now')).toContainText(/8[\s,]?500[\s,]?000/)
  await expect(page.locator('.sheet-card')).toHaveCount(0)
  await expect(page).not.toHaveURL(/#\/objects\//)
})

test('U35: строка списка → лист mid', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockMap(page)
  await page.goto('/')
  // PB-10 (пункт 2): шторка opt-in — включаем чекбоксом в поповере.
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  await enableSheet(page)
  await page.waitForSelector('.sheet-handle', { timeout: 20_000 })
  await page.locator('.sheet-handle').click()
  await page.locator('.sheet-handle').click()
  await expect(page.locator('.map-sheet')).toHaveClass(/expanded/)
  await page.waitForSelector('.sheet-list .row', { timeout: 20_000 })
  await page.locator('.sheet-list .row').first().click()
  await expect(page.locator('.map-sheet')).toHaveClass(/mid/)
})

test('U36: кнопки управления ≥ 44 px', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockMap(page)
  await page.goto('/')
  await page.waitForSelector('.map-ctrl', { timeout: 20_000 })
  const boxes = await page.locator('.map-ctrl').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect()
      return { w: r.width, h: r.height }
    }),
  )
  for (const b of boxes) {
    expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
  }
})

test('U37: поиск по адресу раскрывает лист', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockMap(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  // PB-10 (пункт 2): шторка opt-in — включаем до поиска.
  await enableSheet(page)
  await page.locator('.map-search input').fill('Test')
  await page.locator('.map-search input').press('Enter')
  await expect(page.locator('.map-sheet')).toHaveClass(/expanded/)
})

// Аудит 2026-12-05, D-1: API принимает не больше 200 id за запрос —
// при >200 зонах geojson режется на чанки; ошибка — сообщение и «Повторить».
function geojsonFeatures(ids: number[]) {
  return {
    type: 'FeatureCollection',
    features: ids.map((id) => ({
      type: 'Feature',
      id,
      properties: { id, name: `Zona ${id}` },
      geometry: {
        type: 'Polygon',
        coordinates: [[[14.4, 50.05], [14.42, 50.05], [14.42, 50.07], [14.4, 50.07], [14.4, 50.05]]],
      },
    })),
  }
}

test('D-1: 250 зон — geojson режется на чанки ≤200', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  const calls: number[][] = []
  const map250 = {
    ...MAP,
    total: 250,
    points: [],
    areas: Array.from({ length: 250 }, (_, i) => ({ zone_id: i + 1, count: 5, dev_class: 'near', mixed: false })),
    // PB-13 (пункт 1): choropleth читает districts — фикстура дублирует
    // areas (те же 250 зон) для проверки чанковки geojson.
    districts: Array.from({ length: 250 }, (_, i) => ({ zone_id: i + 1, count: 5, dev_class: 'near', mixed: false })),
    // PB-12 (пункт 1): regions в API сохранены (additive); choropleth
    // их не читает — те же 250 зон.
    regions: Array.from({ length: 250 }, (_, i) => ({ zone_id: i + 1, count: 5, dev_class: 'near', mixed: false })),
  }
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
    if (p.endsWith('/api/objects/map')) return json(map250)
    if (/\/api\/objects\/\d+$/.test(p)) return json(OBJ)
    if (p.endsWith('/api/objects')) return json({ total: 2, page: 1, per_page: 50, objects: [OBJ] })
    if (p.includes('/api/zones/geojson')) {
      const ids = new URL(route.request().url()).searchParams.get('ids')!.split(',').map(Number)
      calls.push(ids)
      return json(geojsonFeatures(ids))
    }
    return route.fulfill({ status: 404, body: 'no' })
  })
  await page.goto('/')
  await expect.poll(() => calls.length, { timeout: 20_000 }).toBe(2)
  expect(calls.flat().length).toBe(250)
  expect(new Set(calls.flat()).size).toBe(250)
  for (const c of calls) expect(c.length).toBeLessThanOrEqual(200)
})

test('D-1: ошибка geojson — сообщение и кнопка «Повторить»', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  let failNext = true
  let calls = 0
  const map1 = {
    ...MAP,
    points: [],
    areas: [{ zone_id: 1, count: 5, dev_class: 'near', mixed: false }],
    // PB-13 (пункт 1): choropleth читает districts — та же зона.
    districts: [{ zone_id: 1, count: 5, dev_class: 'near', mixed: false }],
    // PB-12 (пункт 1): regions в API сохранены (additive); choropleth
    // их не читает — та же зона.
    regions: [{ zone_id: 1, count: 5, dev_class: 'near', mixed: false }],
  }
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
    if (p.endsWith('/api/objects/map')) return json(map1)
    if (/\/api\/objects\/\d+$/.test(p)) return json(OBJ)
    if (p.endsWith('/api/objects')) return json({ total: 2, page: 1, per_page: 50, objects: [OBJ] })
    if (p.includes('/api/zones/geojson')) {
      calls += 1
      if (failNext) {
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'server boom' }),
        })
      }
      return json(geojsonFeatures([1]))
    }
    return route.fulfill({ status: 404, body: 'no' })
  })
  await page.goto('/')
  const err = page.locator('.error.map-err')
  await expect(err).toBeVisible({ timeout: 20_000 })
  await expect(err).toContainText('server boom')
  const retry = page.locator('.retry-btn')
  await expect(retry).toBeVisible()
  failNext = false
  await retry.click()
  await expect(err).toBeHidden({ timeout: 20_000 })
  expect(calls).toBe(2)
})
