// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-13
// PB-37 — per-object круги := Valuo circle-container (probe
// .a/reports/pb37_probe_2026-12-13/: 93 круга на z16 Прага, bundle
// Rle/getColorClass/getPinTypeClass). Приёмка:
// 1. Структура круга: white-кольцо 40×40 rounded-full + тень Valuo
//    shadow-3xl (0 8px 13px rgba(0,0,0,.08)) + inner 32×32 + глиф
//    20×20; текста на пине нет (Valuo: circle без лейбла);
// 2. Пары палитры := Valuo bundle: с ценой (активный листинг) —
//    red-light inner #FF7585 + глиф red-dark #A30B26 (seal-dot,
//    js-pin-active); без цены — yellow-light inner #FFEEB4 + глиф
//    yellow-dark #AE9847 (seal-check, js-pin-sale);
// 3. Pink-rect PB-25 (.map-pin-object + --valuo-pink) мёртв —
//    probe показал, что js-pin-flat = зон-чипы, не per-object;
// 4. Клик по кругу — PB-58: mid-шторка с панелью полных свойств
//    (цена + адрес; семантика PB сохранена, Valuo drill-down zoom
//    не переносим).
// Мок-слой — как в PB-26/PB-28 (перехват **/api/** и tiles;
// municipal-полигоны вокруг центра Праги при z16).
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
  median_price_minor: 7500000000,
  avg_price_minor: 9000000000,
  avg_ppsm_minor: 15000000,
  currency: 'CZK',
  trend_down_share: 0.25,
  trend_reason: null,
  trend_n: 40,
  zone_color_min_n: 30,
}

// Пер-объектный ряд: один объект С ценой (active/red) и один БЕЗ цены
// (sold/yellow) — обе пары палитры PB-37 в одном вьюпорте.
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
    lat: 50.076,
    lng: 14.428,
    price_minor: null,
    currency: 'CZK',
    area_sqm: 88,
    ppsm_minor: 14204500,
    address: 'Milotická 12, Praha 6',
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

const makeObjItem = (id: number) => {
  const op = OBJ_POINTS.find((o) => o.id === id)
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
  },
}

function mockPB37(page: Page) {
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
  mockPB37(page)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

// computed-style одного свойства у первого совпавшего элемента.
async function cssOf(page: Page, selector: string, prop: string): Promise<string> {
  return page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop)
}

test.describe('PB-37 — per-object круги := Valuo circle-container', () => {
  // Пункт 1: структура круга — white-кольцо 40×40 + shadow-3xl +
  // inner 32×32 + глиф 20×20; текста на пине нет.
  test('PB37-1: структура круга — кольцо 40×40, inner 32×32, глиф 20×20', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await expect(page.locator('.map-pin-round')).toHaveCount(2, { timeout: 20_000 })
    expect(await cssOf(page, '.map-pin-round', 'width')).toBe('40px')
    expect(await cssOf(page, '.map-pin-round', 'height')).toBe('40px')
    expect(await cssOf(page, '.map-pin-round', 'border-radius')).toBe('9999px')
    expect(await cssOf(page, '.map-pin-round', 'background-color')).toBe('rgb(255, 255, 255)')
    // Тень := Valuo shadow-3xl (CSS-бандл эталона).
    expect(await cssOf(page, '.map-pin-round', 'box-shadow')).toContain('13px')
    expect(await cssOf(page, '.map-pin-round .map-pin-round-inner', 'width')).toBe('32px')
    expect(await cssOf(page, '.map-pin-round .map-pin-round-inner', 'height')).toBe('32px')
    expect(await cssOf(page, '.map-pin-round .map-pin-round-inner svg', 'width')).toBe('20px')
    expect(await cssOf(page, '.map-pin-round .map-pin-round-inner svg', 'height')).toBe('20px')
    await expect(page.locator('.map-pin-round').first()).toHaveText('')
  })

  // Пункт 2: пары палитры := Valuo bundle — active: red-light +
  // глиф red-dark (seal-dot); sold: yellow-light + глиф yellow-dark
  // (seal-check). Глифы — вербатим-пути из DOM Valuo.
  test('PB37-2: пары палитры и глифы — red/seal-dot и yellow/seal-check', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await expect(page.locator('.map-pin-round-active')).toHaveCount(1, { timeout: 20_000 })
    await expect(page.locator('.map-pin-round-sold')).toHaveCount(1)
    // Active: inner red-light #FF7585, глиф red-dark #A30B26.
    expect(
      await cssOf(page, '.map-pin-round-active .map-pin-round-inner', 'background-color'),
    ).toBe('rgb(255, 117, 133)')
    expect(await cssOf(page, '.map-pin-round-active .map-pin-round-inner', 'color')).toBe(
      'rgb(163, 11, 38)',
    )
    // Sold: inner yellow-light #FFEEB4, глиф yellow-dark #AE9847.
    expect(
      await cssOf(page, '.map-pin-round-sold .map-pin-round-inner', 'background-color'),
    ).toBe('rgb(255, 238, 180)')
    expect(await cssOf(page, '.map-pin-round-sold .map-pin-round-inner', 'color')).toBe(
      'rgb(174, 152, 71)',
    )
    // Глифы: seal-dot (таг с точкой) — active; seal-check (печать с
    // галочкой) — sold; сигнатуры — вербатим-пути probe'а.
    const dActive = await page
      .locator('.map-pin-round-active .map-pin-round-inner svg path')
      .first()
      .getAttribute('d')
    expect(dActive).toContain('6.3508632,6.3508632')
    const dSold = await page
      .locator('.map-pin-round-sold .map-pin-round-inner svg path')
      .first()
      .getAttribute('d')
    expect(dSold).toContain('7.2093203,9.9999473')
  })

  // Пункт 3: pink-rect PB-25 мёртв — класс .map-pin-object и токен
  // --valuo-pink удалены (probe PB-37: js-pin-flat = зон-чипы).
  test('PB37-3: pink-rect и токен --valuo-pink мёртвы', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await expect(page.locator('.map-pin-round')).toHaveCount(2, { timeout: 20_000 })
    await expect(page.locator('.map-pin-object')).toHaveCount(0)
    const pink = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--valuo-pink').trim(),
    )
    expect(pink).toBe('')
  })

  // Пункт 4: клик по кругу — PB-58 (директива 14.12): mid-шторка с
  // панелью полных свойств (точный адрес + цена); семантика PB
  // сохранена (drill-down zoom Valuo не переносим).
  test('PB37-4: клик по кругу — панель с ценой и адресом', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await expect(page.locator('.map-pin-round')).toHaveCount(2, { timeout: 20_000 })
    await page.locator('.map-pin-round-active').first().click()
    await expect(page.locator('.map-sheet')).toBeVisible({ timeout: 10_000 })
    const panel = page.locator('.map-sheet-obj')
    await expect(panel).toBeVisible({ timeout: 10_000 })
    await expect(panel.locator('.map-sidebar-title')).toHaveText('Výstaviště 391, Praha 7 - Bubeneč')
    // Цена мока 7 500 000 Kč (разделитель разрядов лок-зависим —
    // регэксп по цифрам).
    await expect(panel.locator('.price-now')).toContainText(/7[\s,]?500[\s,]?000/)
    // PB-58: модала/scrim нет.
    await expect(page.locator('.map-obj-modal')).toHaveCount(0)
  })
})