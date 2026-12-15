// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-15
// PB-29 — городской зум как у Valuo: объекты вместо закрашенных
// областей. При z ≥ 15 (порог mapa.valuo.cz — пины появляются с z15):
// 1. пины зон (estimate + count) и per-object пины ВИДНЫ на z15
//    (ZONE_PIN_MIN_ZOOM 16 → 15);
// 2. municipal-choropleth скрыт выше z14 (CHORO_CITY_ZOOM_MAX = 14):
//    пиксель внутри полигона на z15 = фон базовой подложки; на z14
//    заливка ещё видна (сатурный пиксель);
// 3. клик по зон-пину на z15 открывает левую боковую панель свойств
//    (.map-sidebar) — поведение PB-21 на новом пороге.
// Пиксельные проверки — canvas-скриншот + минимальный PNG-декодер
// (прецедент PB-6/PB-13/PB-15..PB-18); сэмпл (195, 430) — внутри
// полигона зоны 11 и на z14, и на z15 (пересчёт WebMercator: центр
// [14.43, 50.08], viewport 390×844).
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import zlib from 'node:zlib'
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

// z15 — порог Valuo/ZONE_PIN_MIN_ZOOM: пины видны, заливки municipal
// уже скрыты (CHORO_CITY_ZOOM_MAX = 14).
const META15 = {
  ...META16,
  map: { ...META16.map, default_zoom: 15 },
}

// z14 — заливка municipal ещё видна, пинов нет ( Valuo z14: босая
// подложка — ни заливок districts, ни пинов; здесь заливка принята до
// z14 включительно).
const META14 = {
  ...META16,
  map: { ...META16.map, default_zoom: 14 },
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
  {
    id: 202,
    lat: 50.076,
    lng: 14.428,
    price_minor: 1250000000,
    currency: 'CZK',
    area_sqm: 88,
    ppsm_minor: 14204500,
    address: 'Milotická 12, Praha 6',
  },
  {
    id: 203,
    lat: 50.084,
    lng: 14.432,
    price_minor: 420000000,
    currency: 'CZK',
    area_sqm: 45,
    ppsm_minor: 9333300,
    address: 'Litovolská 3, Praha 5',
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
})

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

function mockPB29(page: Page, meta: typeof META16) {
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
    if (m) return json({ ...objBase, id: Number(m[1]), zone_id: 11, zone_name: 'Praha 5' })
    if (p.endsWith('/api/objects')) return json(makeObjs())
    return route.fulfill({ status: 404, body: 'no' })
  })
}

async function openMap(page: Page, testInfo: TestInfo, meta: typeof META16): Promise<void> {
  pinLocale(page, testInfo)
  mockPB29(page, meta)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

// --- Минимальный декодер PNG (прецедент PB-6..PB-18).
function decodePNG(buf: Buffer): {
  width: number
  height: number
  px: (x: number, y: number) => [number, number, number]
} {
  expect(buf.readUInt32BE(0)).toBe(0x89504e47)
  let off = 8
  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  const idat: Buffer[] = []
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off)
    const type = buf.toString('latin1', off + 4, off + 8)
    const data = buf.subarray(off + 8, off + 8 + len)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      bitDepth = data[8]
      colorType = data[9]
    } else if (type === 'IDAT') {
      idat.push(Buffer.from(data))
    } else if (type === 'IEND') {
      break
    }
    off += 12 + len
  }
  expect(bitDepth).toBe(8)
  expect([2, 6]).toContain(colorType)
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const bpp = colorType === 6 ? 4 : 3
  const stride = width * bpp
  const out = Buffer.alloc(height * stride)
  let pos = 0
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++]
    const base = pos
    const row = y * stride
    const prev = (y - 1) * stride
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[row + x - bpp] : 0
      const b = y > 0 ? out[prev + x] : 0
      const c = x >= bpp && y > 0 ? out[prev + x - bpp] : 0
      let v = raw[base + x]
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      out[row + x] = v & 0xff
    }
    pos = base + stride
  }
  return {
    width,
    height,
    px: (x, y) => {
      const i = y * stride + x * bpp
      return [out[i], out[i + 1], out[i + 2]]
    },
  }
}

const near = (got: readonly number[], want: readonly number[], tol = 8): boolean =>
  want.every((w, i) => Math.abs(got[i] - w) <= tol)

function hslS([r, g, b]: readonly number[]): number {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (l === 0) return 0
  const d = max - min
  return l <= 127.5 ? d / (max + min) : d / (510 - max - min)
}

// Скриншот canvas с спрятанным chrome и маркерами (прецедент PB17-1/
// PB-18): сэмплы — чистый полигон/подложка, не blended chrome и не пины.
async function canvasShot(page: Page): Promise<{
  px: (cssX: number, cssY: number) => [number, number, number]
}> {
  await page.addStyleTag({
    content:
      '.map-header-panel,.map-kpi,.map-grad-pill,.map-legend,.map-sheet,.tabbar,.map-ctrl,.map-pin-estimate,.map-pin-zone-count,.map-pin-zone-sale,.map-pin-round{display:none!important}',
  })
  await page.waitForTimeout(500)
  const shot = await page.screenshot({ type: 'png' })
  const img = decodePNG(shot)
  const rx = 390 / img.width
  const ry = 844 / img.height
  return {
    px: (cssX: number, cssY: number) =>
      img.px(Math.round(cssX / rx), Math.round(cssY / ry)),
  }
}

const BG = [244, 245, 247] // фон базовой подложки (#f4f5f7, MIN_STYLE)

test.describe('PB-29 — городской зум: объекты (пины) вместо закрашенных областей', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  // Пункт 1: на z15 видны пины зон (estimate + count — зоны с
  // непустым рядом) и per-object пины (порог 16 → 15; Valuo: пины
  // объектов появляются с z15).
  test('PB29-1: z15 — пины зон и объектов видны', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META15)
    // Зоны 11 (count 120) и 12 (count 3) — непустые ряды → estimate-пины;
    // count-пины — все зоны с рядом (zone 13 count 0 — без пина).
    await expect(page.locator('.map-pin-estimate').first()).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('.map-pin-zone-count').first()).toBeVisible()
    // Per-object круги PB-37 (OBJ_POINTS — 3 шт.).
    await expect(page.locator('.map-pin-round')).toHaveCount(3, { timeout: 20_000 })
  })

  // Пункт 2 (pixel): municipal-заливка скрыта на z15 (Valuo: полигонов
  // нет — подложка), но видна на z14 (порой CHORO_CITY_ZOOM_MAX = 14
  // включительно; пинов на z14 ещё нет).
  test('PB29-2: pixel — заливка municipal скрыта на z15 и видна на z14', async ({ page }, testInfo) => {
    // z15: сэмпл внутри полигона зоны 11 = фон подложки (заливки нет).
    await openMap(page, testInfo, META15)
    await expect(page.locator('.map-pin-round').first()).toBeVisible({ timeout: 20_000 })
    const s15 = await canvasShot(page)
    const p15 = s15.px(195, 430)
    expect(near(p15, BG)).toBe(true)

    // z14: тот же сэмпл — закрашенный полигон (сатурный пиксель ≠ фона).
    await page.goto('/')
    await page.waitForTimeout(1500)
    await openMap(page, testInfo, META14)
    const s14 = await canvasShot(page)
    const p14 = s14.px(195, 430)
    expect(near(p14, BG)).toBe(false)
    expect(hslS(p14)).toBeGreaterThan(0.1)
  })

  // Пункт 3: клик по зон-пину на z15 открывает левую боковую панель
  // свойств (.map-sidebar) — поведение PB-21 на новом пороге.
  test('PB29-3: клик по зон-пину на z15 — левая панель свойств', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META15)
    await expect(page.locator('.map-pin-zone-count').first()).toBeVisible({ timeout: 20_000 })
    // Крыло чипа: per-object-кольцо (z-index 3) стоит на точке зоны и
    // накрывает центр count-пина (PB-60 z-index-стек).
    const pin = page.locator('.map-pin-zone-count').first()
    const pinBox = (await pin.boundingBox())!
    await pin.click({ position: { x: Math.max(4, pinBox.width / 2 - 30), y: pinBox.height / 2 } })
    await expect(page.locator('.map-sidebar')).toBeVisible({ timeout: 10_000 })
    // Заголовок панели — имя зоны (карточка /api/zones/11).
    await expect(page.locator('.map-sidebar-title').first()).toContainText('Praha 5', {
      timeout: 10_000,
    })
  })
})