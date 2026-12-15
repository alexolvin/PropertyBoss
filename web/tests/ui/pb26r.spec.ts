// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-15
// PB-26 — reaction parity: динамическая реакция карты (pan/zoom/клик).
// Прямое наблюдение владельца: «у меня карта перемещается отдельно от
// названий» — DOM-лейблы «Česko»/городов должны двигаться В СИНХРОНЕ с
// холстом во время жеста (фикс: 'move' + rAF-троттлинг проекции,
// MapPage.tsx). Раньше проекция была только на moveend: лейблы стояли
// на месте и «догоняли» рывком в конце жеста.
// Приёмка:
// R1: pan mid-gesture — лейбл города смещается на дельту жеста ДО
//     mouseup (старый код: дельта 0 до конца жеста);
// R2: zoom in/out — лейбл репроецируется (дельта > порога), при
//     zoom-out состав лейблов растёт (кулинг реагирует на зум);
// R3: клик по району (fill-полигон зоны) — боковая панель зоны (PB-58);
// B:  сайдбар-фасеты аддендума владельца: «Typ» = Byt (cz-лексика
//     Valuo вне локали), «Objektů» = голое число, «Medián» = «Kč»
//     (символ), не код «CZK».
// Мок-слой — как в PB-21/PB-23/PB-26 (перехват **/api/** и tiles).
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

// z7 — зум страны: подписи городов и «Česko» видны (порог
// CHORO_COUNTRY_ZOOM_MAX), пинов нет.
const META7 = {
  ...META16,
  map: { ...META16.map, default_zoom: 7 },
}

// z14 — municipal-заливка ещё видна (PB-29: CHORO_CITY_ZOOM_MAX = 14),
// пинов нет (ZONE_PIN_MIN_ZOOM = 15) — клик по fill-полигону.
const META14 = {
  ...META16,
  map: { ...META16.map, default_zoom: 14 },
}

const GEO = {
  results: [{ display_name: 'Václavské náměstí, Praha', lat: 50.081, lng: 14.427, type: 'square' }],
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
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

const DISTS16 = [
  { zone_id: 11, count: 120, dev_class: 'above', mixed: false, ppsm_minor: 15000000, avg_price_minor: null },
  { zone_id: 12, count: 3, dev_class: 'near', mixed: false, ppsm_minor: 9000000, avg_price_minor: null },
  { zone_id: 13, count: 0, dev_class: null, mixed: false, ppsm_minor: null, avg_price_minor: null },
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

const OBJ_POINTS = [
  {
    id: 201,
    lat: 50.081,
    lng: 14.43,
    price_minor: 750000000,
    currency: 'CZK',
    area_sqm: 62,
    ppsm_minor: 12096800,
    address: 'Výstaviště 391, Praha 7 - Bubeneč',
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

const makeObjs = () => ({
  total: 1,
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
  ],
})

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

function mockPB26R(page: Page, meta: typeof META16) {
  void page.route('**/tiles.openfreemap.org/**', (route) => {
    if (route.request().url().includes('/styles/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MIN_STYLE) })
    }
    return route.fulfill({ status: 204, body: '' })
  })
  void page.route('**/api/**', async (route) => {
    const p = new URL(route.request().url()).pathname.replace(/\/+$/, '')
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    if (p.endsWith('/api/meta')) return json(meta)
    if (p.endsWith('/api/geocode')) return json(GEO)
    if (p.endsWith('/api/objects/map')) return json(FX.map)
    if (p.includes('/api/zones/geojson')) return json(MUNI16)
    if (/^\/api\/zones\/\d+$/.test(p)) return json(ZONE11)
    const m = /^\/api\/objects\/(\d+)$/.exec(p)
    if (m) return json(makeObjItem(Number(m[1])))
    if (p.endsWith('/api/objects')) return json(makeObjs())
    return route.fulfill({ status: 404, body: 'no' })
  })
}

async function openMap(page: Page, testInfo: TestInfo, meta: typeof META16): Promise<void> {
  pinLocale(page, testInfo)
  mockPB26R(page, meta)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

// Лейбл города по точному тексту (фильтр partial-match отсёк бы
// «Praha 5» и подстроки других городов).
const cityLabel = (page: Page, name: string) =>
  page.locator('.map-city-label').filter({ hasText: new RegExp(`^${name}$`) })

test.describe('PB-26 — reaction parity (pan/zoom/клик + фасеты сайдбара)', () => {
  // R1 (приоритет 1): pan mid-gesture — лейбл движется В СИНХРОНЕ с
  // картой: до mouseup дельта лейбла ≈ дельте жеста. Старый код
  // (проекция только на moveend): дельта 0 до конца жеста.
  test('PB26-R1: лейбл города движется в синхроне с картой во время pan', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META7)
    const lab = cityLabel(page, 'Praha')
    await expect(lab).toHaveCount(1, { timeout: 10_000 })
    const box0 = await lab.boundingBox()
    expect(box0).not.toBeNull()
    const vp = page.viewportSize()!
    const cx = Math.round(vp.width / 2)
    const cy = Math.round(vp.height / 2)
    const dx = 100
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.move(cx + dx, cy, { steps: 10 })
    // Mid-gesture: кнопка ещё нажата — лейбл уже должен следовать.
    await page.waitForTimeout(200)
    const box1 = await lab.boundingBox()
    expect(box1).not.toBeNull()
    expect(Math.abs(box1!.x - box0!.x - dx)).toBeLessThanOrEqual(30)
    expect(Math.abs(box1!.y - box0!.y)).toBeLessThanOrEqual(30)
    await page.mouse.up()
    // После жеста (moveend) — позиция та же (проекция не «прыгает»).
    await page.waitForTimeout(300)
    const box2 = await lab.boundingBox()
    expect(box2).not.toBeNull()
    expect(Math.abs(box2!.x - box1!.x)).toBeLessThanOrEqual(2)
    expect(Math.abs(box2!.y - box1!.y)).toBeLessThanOrEqual(2)
  })

  // R2: zoom out/in — лейбл репроецируется (дельта > порога); при
  // zoom-out состав лейблов растёт (кулинг реагирует на зум), при
  // zoom-in обратно — сокращается.
  test('PB26-R2: лейбл репроецируется при zoom out и zoom in', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META7)
    // Ústí nad Labem виден во всех трёх вьюпортах на z7 и не лежит в
    // центре карты (дельта репроекции заметна).
    const lab = cityLabel(page, 'Ústí nad Labem')
    await expect(lab).toHaveCount(1, { timeout: 10_000 })
    const box0 = await lab.boundingBox()
    const cnt0 = await page.locator('.map-city-label').count()
    const vp = page.viewportSize()!
    const cx = Math.round(vp.width / 2)
    const cy = Math.round(vp.height / 2)
    await page.mouse.move(cx, cy)
    await page.mouse.wheel(0, 240)
    await page.mouse.wheel(0, 240)
    await page.waitForTimeout(700)
    const box1 = await lab.boundingBox()
    expect(box1).not.toBeNull()
    expect(Math.abs(box1!.x - box0!.x) + Math.abs(box1!.y - box0!.y)).toBeGreaterThan(30)
    const cnt1 = await page.locator('.map-city-label').count()
    expect(cnt1).toBeGreaterThan(cnt0)
    await page.mouse.wheel(0, -240)
    await page.mouse.wheel(0, -240)
    await page.waitForTimeout(700)
    const box2 = await lab.boundingBox()
    expect(box2).not.toBeNull()
    expect(Math.abs(box2!.x - box1!.x) + Math.abs(box2!.y - box1!.y)).toBeGreaterThan(30)
    const cnt2 = await page.locator('.map-city-label').count()
    expect(cnt2).toBeLessThan(cnt1)
  })

  // R3: клик по fill-полигону района — боковая панель зоны (PB-58:
  // полноэкранного перехода #/zones/<id> нет; карта остаётся видимой):
  // реакция клика по региону есть и сравнивается с Valuo в таблице
  // фазы 1 отчёта. PB-29: заливка municipal видна до z14 включительно
  // — клик проверяется на z14.
  test('PB26-R3: клик по району открывает боковую панель зоны', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META14)
    const vp = page.viewportSize()!
    // Центр вьюпорта = центр карты [14.43, 50.08] — внутри полигона
    // зоны 11 (50.078…50.084); на z14 полигон занимает y ≈ 349–458 при
    // центре 422 — смещение +20px вниз остаётся внутри и не зависит от
    // ширины вьюпорта (пинов на z14 нет — смещение косметично).
    await page.mouse.click(Math.round(vp.width / 2), Math.round(vp.height / 2) + 20)
    await expect(page.locator('.map-sidebar')).toBeVisible({ timeout: 10_000 })
    await expect(page).toHaveURL(/zone=\d+/)
    await expect(page).not.toHaveURL(/#\/zones\//)
  })

  // B: фасеты сайдбара (аддендум владельца): Typ — cz-лексика Valuo
  // («Byt», не русизм «квартира» ни в одной локали); Objektů — голое
  // число; Medián — символ «Kč» (не код «CZK»).
  test('PB26-B: сайдбар — Typ=Byt, Objektů=голоe число, Medián=Kč', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await expect(page.locator('.map-pin-estimate')).toHaveCount(2, { timeout: 20_000 })
    // Крыло чипа: per-object-кольцо (z-index 3) стоит на точке зоны и
    // накрывает центр estimate-пина (PB-60 z-index-стек).
    const pin = page.locator('.map-pin-estimate').first()
    const pinBox = (await pin.boundingBox())!
    await pin.click({ position: { x: Math.max(4, pinBox.width / 2 - 30), y: pinBox.height / 2 } })
    const sidebar = page.locator('.map-sidebar')
    await expect(sidebar).toBeVisible({ timeout: 10_000 })
    // B1: «Typ» — Byt (лексика фиксирована вне локали).
    const typVal = sidebar
      .locator('span.map-sidebar-k', { hasText: /^Typ$/ })
      .locator('xpath=following-sibling::span[1]')
    await expect(typVal).toHaveText('Byt')
    // B2/B3: строкиStatisticsy зоны.
    const statK = await sidebar.locator('.map-sidebar-card--grey .map-sidebar-k').allTextContents()
    const statV = await sidebar.locator('.map-sidebar-card--grey .map-sidebar-v').allTextContents()
    expect(statK).toContain('Objektů')
    expect(statV[statK.indexOf('Objektů')]).toBe('120')
    expect(statK).toContain('Medián')
    // Медиана мока 7 500 000 000 minor = 75 000 000 Kč (×100-шкала
    // фикстур PB-25); разделитель разрядов лок-зависим.
    expect(statV[statK.indexOf('Medián')]).toMatch(/^75[\s,]000[\s,]000 Kč$/)
  })
})