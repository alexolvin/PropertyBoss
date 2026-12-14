// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-09
// PB-21 — приёмочные тесты deep-parity с Valuo (близкий зум):
// 1. пины зон видны ТОЛЬКО на городском зуме (z ≥ 16): estimate-пины
//    («Ø Y tis. Kč/m²» из zone-stats ppsm) и count-пины
//    («N prodejů»/«N objektů» из n_objects/count; красный акцент —
//    зоны с active-объектами). PB-22 §2: структура — composite Valuo
//    (card+chip+label; классы и тексты не менялись);
// 2. на зуме страны (z7) пинов нет вовсе (Valuo: country-вид чистый),
//    choropleth/chrome PB-20 не задеты;
// 3. клик по пину открывает левую боковую панель (~416px, additive к
//    шторке): заголовок (адрес зоны), блок «Vlastnosti» (комнаты, тип),
//    статистика (медиана, средняя цена, цена за м², количество, тренд),
//    под названием — уровень/родитель/источник зоны; атрибуты полностью
//    (PB-58); ссылка «Podrobnosti» закрыта (PB-58); URL получает
//    additive-параметр zone=…; активный пин подсвечен;
// 4. Close закрывает панель и очищает zone=… из URL;
// 5. deep-link #/map?...&zone=11 открывает панель при загрузке.
// Мок-слой — как в PB-11/PB-17/PB-18: перехват **/api/** и
// **/tiles.openfreemap.org/**; геометрия municipal-зон — три маленьких
// полигона вокруг центра Праги (при z16 вьюпорт 320–430px покрывает
// ~0.003°×0.004° — полигоны sized под городской зум).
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

// Городской зум (mock-meta): центр Праги [14.43, 50.08], z16 ≥ порога
// ZONE_PIN_MIN_ZOOM = 16 — пины зон видны.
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
// Зум страны: центр ЧР [15.0, 49.82], z7 ≤ 7.6 — пинов нет, «Česko»
// видна (прецедент PB-17/PB-18/PB-20).
const META7 = {
  ...META16,
  map: { ...META16.map, default_lng: 15.0, default_lat: 49.82, default_zoom: 7 },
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
  results: [
    { display_name: 'Václavské náměstí, Praha', lat: 50.081, lng: 14.427, type: 'square' },
  ],
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

// District-ряды (z16): зона 11 — 120 объектов, ppsm 15 000 000 минорных
// (150 000 Kč/m² → «Ø 150 tis. Kč/m²»); зона 12 — 3 объекта, ppsm
// 9 000 000 («Ø 90 tis. Kč/m²», «3 objekty»); зона 13 — count 0 (пинов
// нет: nodata-зона без estimate/count-пина).
const DISTS16 = [
  { zone_id: 11, count: 120, dev_class: 'above', mixed: false, ppsm_minor: 15000000, avg_price_minor: null },
  { zone_id: 12, count: 3, dev_class: 'near', mixed: false, ppsm_minor: 9000000, avg_price_minor: null },
  { zone_id: 13, count: 0, dev_class: null, mixed: false, ppsm_minor: null, avg_price_minor: null },
]

// Муниципальная геометрия: три маленьких полигона вокруг центра
// (lng 14.425–14.435) — при z16 центроиды зон 11/12/13 = (14.43,
// 50.081/50.075/50.087); центроид зоны 11 виден во всех вьюпортах.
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

// Карточка зоны 11 (статистика боковой панели): медиана 750 000 Kč
// (75000000 минорных — без групп разрядов, формат устойчив), avg_ppsm
// 15000000 (→ «Ø 150 tis. Kč/m²»), 120 объектов, тренд 25 %.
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
  median_price_minor: 75000000,
  avg_price_minor: 90000000,
  avg_ppsm_minor: 15000000,
  currency: 'CZK',
  trend_down_share: 0.25,
  trend_reason: null,
  trend_n: 40,
  zone_color_min_n: 30,
}

// Объекты зоны 11 (price_minor = null — data-gap ТЗ PB-21: цены
// объектов нет, пины зон не показывают per-object цену): первый объект
// (комнаты 3, тип flat) питает блок «Vlastnosti» боковой панели.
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
const OBJS = {
  total: 2,
  page: 1,
  per_page: 200,
  objects: [
    {
      ...objBase,
      id: 101,
      zone_id: 11,
      zone_name: 'Praha 5',
      address: 'Výstaviště 391, Praha 7 - Bubeneč',
      area_sqm: 62,
      rooms: 3,
      property_type: 'flat',
      lat: 50.081,
      lng: 14.43,
    },
    {
      ...objBase,
      id: 102,
      zone_id: 11,
      zone_name: 'Praha 5',
      address: 'Milotická 12, Praha 6',
      area_sqm: 88,
      rooms: 2,
      property_type: 'house',
      lat: 50.076,
      lng: 14.428,
    },
  ],
}

const FX = {
  map: {
    mode: 'cells',
    total: 123,
    points: [],
    cells: [],
    areas: [],
    districts: DISTS16,
    districts_all: DISTS16,
    regions: [],
    regions_all: [],
    ppsm_stats: PPSM,
  },
}

function mockPB21(page: Page, meta: typeof META16) {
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
    if (p.endsWith('/api/meta')) return json(meta)
    if (p.endsWith('/api/geocode')) return json(GEO)
    if (p.endsWith('/api/objects/map')) return json(FX.map)
    if (p.includes('/api/zones/geojson')) return json(MUNI16)
    if (/^\/api\/zones\/\d+$/.test(p)) return json(ZONE11)
    if (p.endsWith('/api/objects')) return json(OBJS)
    return route.fulfill({ status: 404, body: 'no' })
  })
}

async function openMap(page: Page, testInfo: TestInfo, meta: typeof META16): Promise<void> {
  pinLocale(page, testInfo)
  mockPB21(page, meta)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

test.describe('PB-21 deep-parity — пины зон и боковая панель', () => {
  // Пункт 1: z16 — пины зон видны: estimate («Ø Y tis. Kč/m²») +
  // count («N prodejů»/«N objektů»); красный акцент — зона с
  // active-объектами (11). PB-22 §2: composite-структура (см. pb22).
  test('PB21-1: пины зон видны на городском зуме (z16)', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await expect(page.locator('.map-pin-estimate')).toHaveCount(2, { timeout: 20_000 })
    await expect(page.locator('.map-pin-zone-count')).toHaveCount(2)
    const estTexts = await page.locator('.map-pin-estimate').allTextContents()
    expect(estTexts.some((s) => s.includes('Ø 150 tis. Kč/m²')), `estimate-тексты: ${JSON.stringify(estTexts)}`).toBe(true)
    expect(estTexts.some((s) => s.includes('Ø 90 tis. Kč/m²'))).toBe(true)
    const cntTexts = await page.locator('.map-pin-zone-count').allTextContents()
    expect(cntTexts.some((s) => s.includes('120 objektů')), `count-тексты: ${JSON.stringify(cntTexts)}`).toBe(true)
    expect(cntTexts.some((s) => s.includes('3 objekty'))).toBe(true)
    // Красный акцент: в зоне 11 есть active-объекты (моки).
    await expect(page.locator('.map-pin-zone-count.map-pin-zone-sale')).toHaveCount(1)
  })

  // Пункт 2: зум страны (z7) — пинов нет вовсе; «Česko» видна
  // (choropleth/chrome PB-20 не задеты).
  test('PB21-2: на зуме страны пинов нет (z7)', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META7)
    await expect(page.locator('.map-pin-estimate')).toHaveCount(0)
    await expect(page.locator('.map-pin-zone-count')).toHaveCount(0)
    await expect(page.getByText('Česko', { exact: true })).toBeVisible({ timeout: 10_000 })
  })

  // Пункт 3: клик по estimate-пину зоны 11 открывает левую боковую
  // панель: заголовок (Praha 5) + адрес объекта, «Vlastnosti»
  // (комнаты/тип), «Statistiky» (медиана/средняя цена/цена за м²/
  // количество/тренд), уровень/родитель/источник зоны под названием;
  // ссылка «Podrobnosti» закрыта (PB-58); URL получает zone=11;
  // активный пин подсвечен (estimate + count зоны 11).
  test('PB21-3: клик по пину открывает левую панель свойств', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await expect(page.locator('.map-pin-estimate')).toHaveCount(2, { timeout: 20_000 })
    await page.locator('.map-pin-estimate').first().click()
    const sidebar = page.locator('.map-sidebar')
    await expect(sidebar).toBeVisible({ timeout: 10_000 })
    await expect(sidebar).toContainText('Praha 5')
    await expect(sidebar).toContainText('Výstaviště 391')
    await expect(sidebar).toContainText('Vlastnosti')
    await expect(sidebar).toContainText('Místnosti')
    await expect(sidebar).toContainText('3')
    await expect(sidebar).toContainText('Statistiky')
    await expect(sidebar).toContainText('Medián')
    // Медиана 750 000 Kč: разделитель разрядов лок-зависим (ru —
    // узкий пробел, en — запятая; символ валюты Intl различается) —
    // регэксп по цифрам.
    await expect(sidebar).toContainText(/750[\s,]000/)
    await expect(sidebar).toContainText('Ø 150 tis. Kč/m²')
    // PB-26 (bag B2): «Objektů» — голое число в значении (без дубля
    // слова; форма Valuo).
    const statK = await sidebar.locator('.map-sidebar-card--grey .map-sidebar-k').allTextContents()
    const statV = await sidebar.locator('.map-sidebar-card--grey .map-sidebar-v').allTextContents()
    expect(statK).toContain('Objektů')
    expect(statV[statK.indexOf('Objektů')]).toBe('120')
    await expect(sidebar).toContainText('↓ 25 %')
    // PB-58: ссылка «Podrobnosti» закрыта; статистика полна — средняя
    // цена рядом с медианой; уровень/родитель/источник зоны под названием.
    await expect(sidebar.locator('.map-sidebar-link')).toHaveCount(0)
    await expect(sidebar).toContainText('Průměrná cena')
    const metas = await sidebar.locator('.map-sidebar-address').allTextContents()
    expect(metas.some((m) => m.includes('test'))).toBe(true)
    // URL: additive-параметр выбранной зоны.
    await expect(page).toHaveURL(/zone=11/)
    // Активный пин подсвечен: estimate + count зоны 11.
    await expect(page.locator('.map-pin-zone-active')).toHaveCount(2)
  })

  // Пункт 4: Close закрывает панель, очищает zone=… из URL и снимает
  // подсветку активного пина.
  test('PB21-4: Close закрывает панель и очищает URL', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await expect(page.locator('.map-pin-estimate')).toHaveCount(2, { timeout: 20_000 })
    await page.locator('.map-pin-estimate').first().click()
    const sidebar = page.locator('.map-sidebar')
    await expect(sidebar).toBeVisible({ timeout: 10_000 })
    await page.getByRole('button', { name: 'Zavřít' }).click()
    await expect(sidebar).toHaveCount(0)
    await expect(page).not.toHaveURL(/zone=/)
    await expect(page.locator('.map-pin-zone-active')).toHaveCount(0)
  })

  // Пункт 5: deep-link #/map?...&zone=11&zoom=16 — панель открыта
  // при загрузке (состояние выбранной зоны в URL).
  test('PB21-5: deep-link zone=11 открывает панель', async ({ page }, testInfo) => {
    pinLocale(page, testInfo)
    mockPB21(page, META16)
    await page.goto('/#/map?lat=50.08&lng=14.43&zoom=16&zone=11')
    await page.waitForSelector('.map-canvas', { timeout: 20_000 })
    const sidebar = page.locator('.map-sidebar')
    await expect(sidebar).toBeVisible({ timeout: 20_000 })
    await expect(sidebar).toContainText('Praha 5')
    await expect(sidebar).toContainText('Výstaviště 391')
    // PB-58: панель deep-link'а содержит статистику зоны («Podrobnosti»
    // закрыта — ссылка не рендерится).
    await expect(sidebar).toContainText('Statistiky')
    await expect(sidebar.locator('.map-sidebar-link')).toHaveCount(0)
  })
})