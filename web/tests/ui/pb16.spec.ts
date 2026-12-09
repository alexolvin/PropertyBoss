// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-09
// PB-16 — приёмочные тесты четырёх пунктов:
// 1. слитность: соседние high/low raw-зоны (900000/100000) крашутся
//    ПЛАВНО — пиксели соседних полос без скачка (ΔE ≤ 8, RGB-euclid);
//    ядро R=60 км с гауссовым весом и своим ×0.5 тянет low-зону к
//    high-соседу; без сглаживания корзины различались бы радикально;
// 2. дырки: зона count=0 крашится C0 рампы (CHORO_NODATA = нижняя
//    корзина шкалы) — светлых «дырок» внутри страны нет; choropleth
//    читает districts_all (все муниципалитеты, включая count=0);
// 3. обводки: на границе соседних полос нет серого ghost-контурa —
//    seam-штрих цветом заливки (PB-16 пункт 3): пиксели границы =
//    цвет заливки (near C2 blend), ghost (0.35*muted+0.65*fill)
//    отличается на ~38 и fails-ается;
// 4. легенда: .map-grad = multi-stop рампа CHORO_COLORS (4 стопа,
//    точное совпадение), доминанта холодного green-gray, тёплый
//    штрих только в верхнем стопе (hue 15–45°).
// Пиксельные проверки — canvas-скриншот + минимальный PNG-декодер
// (прецедент PB-6/PB-13/PB-15: WebGL-canvas не читается из DOM);
// геометрия полос и строки сэмплов — эмпирические замеры PB-6
// (≈5000 CSS px/deg lat, центр 390×844 = (50.05), сэмплы y
// 169/338/506/674; граница полос 50.085 → y ≈ 194.5).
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

const GEO = {
  results: [
    { display_name: 'Václavské náměstí, Praha', lat: 50.081, lng: 14.427, type: 'square' },
    { display_name: 'Pařížská 15, Praha', lat: 50.09, lng: 14.42, type: 'street' },
  ],
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

// Рампа PB-16 (пункт 4) — как CHORO_COLORS/CHORO_NODATA в MapPage:
// доминанта холодного green-gray, тёплый штрих только в верхнем стопе
// C3 (hue ~29°, rose-gray — ограничение PB-15 сохранено).
const RAMP_RGB: Array<[number, number, number]> = [
  [201, 211, 198], // C0 #c9d3c6
  [157, 180, 156], // C1 #9db49c
  [127, 154, 134], // C2 #7f9a86
  [165, 151, 138], // C3 #a5978a (верхний стоп — warm gray)
]
// PB-16 (пункт 2): nodata = C0 рампы — зоны count=0 неотличимы от
// самых дешёвых (светлых «дырок» нет).
const NODATA_RGB: [number, number, number] = [201, 211, 198] // #c9d3c6

// Ожидаемый пиксель = fill (fill-opacity 0.75) поверх фона стиля
// #f4f5f7 (0.25): 0.75*stop + 0.25*bg.
const BLEND16 = {
  c0: [212, 220, 210],
  c1: [179, 196, 179],
  c2: [156, 177, 162],
  c3: [185, 175, 165],
} as const

// PB-16: непрерывный interpolate (вместо step-корзин PB-15) — цвет
// полосы может лежать МЕЖДУ стопами (lerp между соседними стопами);
// инвариант вместо точного near(): пиксель в hull рампы (≤28 от
// ближайшего стопа blend; max половина диффа соседних стопов ≈26).
const RAMP_BLENDS: Array<readonly number[]> = [BLEND16.c0, BLEND16.c1, BLEND16.c2, BLEND16.c3]

// --- Минимальный декодер PNG (прецедент PB-6/PB-13/PB-15).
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

// ΔE между двумя rgb-кортежами — RGB-euclid (метрика слитности PB-16
// пункт 1: соседние полосы без скачка цвета).
const dE = (a: readonly number[], b: readonly number[]): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

function inRampHull(s: readonly number[], tol = 28): boolean {
  return RAMP_BLENDS.some((w) => near(s, w, tol))
}

// HSL-насыщенность (S) и тон (H) для rgb-кортежа — проверка десатурации
// рампы (цель PB-15: ~12–20% sat).
function hslS([r, g, b]: readonly number[]): number {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (l === 0) return 0
  const d = max - min
  return l <= 127.5 ? d / (max + min) : d / (510 - max - min)
}
function hslH([r, g, b]: readonly number[]): number {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  if (d === 0) return 0
  let h = max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  if (h < 0) h += 6
  return h * 60
}

interface Fixture {
  map: Record<string, unknown>
  gj: { type: string; features: Array<{ type: string; properties: { id: number }; geometry: unknown }> }
}

function bandsFixture(bands: Array<{ id: number; y0: number; y1: number }>): Fixture['gj'] {
  return {
    type: 'FeatureCollection',
    features: bands.map((b) => ({
      type: 'Feature',
      properties: { id: b.id },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [14.0, b.y0],
          [14.8, b.y0],
          [14.8, b.y1],
          [14.0, b.y1],
          [14.0, b.y0],
        ]],
      },
    })),
  }
}

function mockPB16(page: Page, fx: Fixture) {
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
    if (p.endsWith('/api/geocode')) return json(GEO)
    if (p.endsWith('/api/objects/map')) return json(fx.map)
    if (p.includes('/api/zones/geojson')) return json(fx.gj)
    return route.fulfill({ status: 404, body: 'no' })
  })
}

// --- Фикстура FA (пункты 1+3): две ВИДИМЫЕ соседние полосы z1/z2 с
// РАЗНЫМИ raw-ценами (900000 против 100000 — без сглаживания high/low
// рядом). Ядро (w·count, своё ×0.5, R=60 км, гауссово) тянет z2 к z1:
// ppsm_smooth z1 ≈ 898k, z2 ≈ 899k. Остальные 4 зоны — за кадром (юг,
// шаг 0.6° ≈ 67 км > R: изолированы) и дают квантили [300,400,480,898,
// 899,950]: b75 ≈ 924 — обе видимые ≥ b50 (≈689) → лерп в C1..C2 с
// t ≈ 0.89 → обе ≈ C2 blend, пиксель без скачка (ΔE ≤ 8).
const BANDS_FA = [
  { id: 1, y0: 50.085, y1: 50.13 },
  { id: 2, y0: 50.05, y1: 50.085 },
  { id: 3, y0: 47.0, y1: 47.1 },
  { id: 4, y0: 47.6, y1: 47.7 },
  { id: 5, y0: 48.2, y1: 48.3 },
  { id: 6, y0: 48.8, y1: 48.9 },
]
const DISTS_FA = [
  { zone_id: 1, count: 400, dev_class: 'above', mixed: false, ppsm_minor: 900000, avg_price_minor: 9000000 },
  { zone_id: 2, count: 1, dev_class: 'above', mixed: false, ppsm_minor: 100000, avg_price_minor: 9000000 },
  { zone_id: 3, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 300000, avg_price_minor: 9000000 },
  { zone_id: 4, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 400000, avg_price_minor: 9000000 },
  { zone_id: 5, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 950000, avg_price_minor: 9000000 },
  { zone_id: 6, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 480000, avg_price_minor: 9000000 },
]
const FXA: Fixture = {
  map: {
    mode: 'points',
    total: 1,
    points: [],
    cells: [],
    areas: [],
    districts: [],
    regions: [],
    districts_all: DISTS_FA,
    ppsm_stats: PPSM,
  },
  gj: bandsFixture(BANDS_FA),
}

// --- Фикстура FB (пункт 2): 4 видимые полосы + 5-я зона за кадром
// (юг, даёт 4-е+ значения квантилей). z4 — count=0 (ppsm null): крашется
// CHORO_NODATA = C0. Старый ряд districts — БЕЗ z4/z5: если фронт
// откатится на districts, квантилей будет 3 (<4 → fallback dev_class)
// и пиксели не совпадут с рампой — тест ловит регрессию.
// Сглаживание (R=60 км): z1 ≈ 609k, z2 ≈ 591k, z3 ≈ 633k, z5 ≈ 363k —
// квантили b25/b50/b75/bmax расщеплены.
const BANDS_FB = [
  { id: 1, y0: 50.085, y1: 50.13 },
  { id: 2, y0: 50.05, y1: 50.085 },
  { id: 3, y0: 50.015, y1: 50.05 },
  { id: 4, y0: 49.95, y1: 50.015 },
  { id: 5, y0: 49.6, y1: 49.7 },
]
const DISTS_FB = [
  { zone_id: 1, count: 400, dev_class: 'above', mixed: false, ppsm_minor: 900000, avg_price_minor: 9000000 },
  { zone_id: 2, count: 5, dev_class: 'above', mixed: false, ppsm_minor: 400000, avg_price_minor: 9000000 },
  { zone_id: 3, count: 200, dev_class: 'above', mixed: false, ppsm_minor: 200000, avg_price_minor: 9000000 },
  { zone_id: 4, count: 0, dev_class: null, mixed: false, ppsm_minor: null, avg_price_minor: null },
  { zone_id: 5, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 100000, avg_price_minor: 9000000 },
]
const FXB: Fixture = {
  map: {
    mode: 'points',
    total: 1,
    points: [],
    cells: [],
    areas: [],
    districts: DISTS_FB.slice(0, 3),
    regions: [],
    districts_all: DISTS_FB,
    ppsm_stats: PPSM,
  },
  gj: bandsFixture(BANDS_FB),
}

test.describe('PB-16 слитность, дырки, обводки', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  // Скриншот canvas с спрятанным chrome (прецедент PB6-1/PB13-1/PB15-2):
  // сэмплы — чистый полигон, не blended chrome.
  async function canvasShot(page: Page): Promise<{
    px: (cssX: number, cssY: number) => [number, number, number]
  }> {
    const box = await page.locator('.map-canvas').boundingBox()
    expect(box).not.toBeNull()
    const shot = await page.screenshot({
      clip: { x: box!.x, y: box!.y, width: box!.width, height: box!.height },
    })
    const img = decodePNG(Buffer.from(shot))
    const rx = img.width / box!.width
    const ry = img.height / box!.height
    return { px: (cssX, cssY) => img.px(Math.floor(cssX * rx), Math.floor(cssY * ry)) }
  }

  async function openMap(page: Page, testInfo: TestInfo, fx: Fixture, ids: number[]): Promise<Array<number>> {
    pinLocale(page, testInfo)
    mockPB16(page, fx)
    // ids-перехват ПОСЛЕ mockPB16 (Playwright: последняя зарегистрированная
    // route побеждает — прецедент PB13-1).
    const got: number[] = []
    void page.route('**/api/zones/geojson*', (route) => {
      const raw = new URL(route.request().url()).searchParams.get('ids') ?? ''
      got.push(...raw.split(',').filter(Boolean).map(Number))
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fx.gj) })
    })
    await page.goto('/')
    await page.waitForSelector('.map-canvas', { timeout: 20_000 })
    await page.waitForTimeout(2000)
    await page.addStyleTag({
      content:
        '.map-header-panel,.map-kpi,.map-grad-pill,.map-legend,.map-sheet,.tabbar,.map-ctrl{display:none!important}',
    })
    await page.waitForTimeout(500)
    expect([...ids].sort((a, b) => a - b)).toEqual([...got].sort((a, b) => a - b))
    return got
  }

  // Пункт 1: слитность — соседние high/low raw-зоны крашутся плавно:
  // пиксели полос 1 и 2 (raw 900000/100000) без скачка (ΔE ≤ 8); обе
  // в рампе (не basemap, sat < 0.20, hull).
  test('PB16-1: слитность — соседние high/low raw-зоны без скачка (ΔE ≤ 8)', async ({ page }, testInfo) => {
    await openMap(page, testInfo, FXA, [1, 2, 3, 4, 5, 6])
    const shot = await canvasShot(page)
    const b1 = shot.px(195, 169)
    const b2 = shot.px(195, 338)
    expect(dE(b1, b2), `ΔE соседних полос ${dE(b1, b2).toFixed(1)} ≤ 8 — без скачка`).toBeLessThanOrEqual(8)
    for (const [name, s] of [['band1', b1], ['band2', b2]] as const) {
      expect(near(s, [244, 245, 247], 8), `заливка ${name} НЕ голый basemap`).toBe(false)
      expect(hslS(s), `заливка ${name} десатурирована (sat < 0.20)`).toBeLessThan(0.2)
      expect(inRampHull(s), `заливка ${name} в hull рампы (≤28 от ближайшего стопа)`).toBe(true)
    }
    // Ядро тянет low-зону к high-соседу: обе ≈ C2 (t ≈ 0.89 в C1..C2);
    // без сглаживания z2 был бы C0 — другой конец рампы.
    expect(near(b2, BLEND16.c2, 12), 'полоса 2 (low raw) — сглажена соседями (≈C2)').toBe(true)
    expect(near(b2, BLEND16.c0, 8), 'полоса 2 НЕ C0 (raw-корзина без сглаживания)').toBe(false)
  })

  // Пункт 2: зона count=0 — C0 рампы (CHORO_NODATA = нижняя корзина);
  // ids geojson = districts_all (1..5), не districts (1..3).
  test('PB16-2: зона count=0 — C0 tint; choropleth читает districts_all', async ({ page }, testInfo) => {
    await openMap(page, testInfo, FXB, [1, 2, 3, 4, 5])
    const shot = await canvasShot(page)
    const b4 = shot.px(195, 674)
    expect(near(b4, BLEND16.c0, 4), 'полоса 4 (count=0) — CHORO_NODATA = C0').toBe(true)
    expect(near(b4, [244, 245, 247], 8), 'полоса 4 НЕ голый basemap (нет белой дырки)').toBe(false)
    expect(hslS(b4), 'tint светлый и десатурированный').toBeLessThan(0.2)
  })

  // Пункт 3: обводки — на границе соседних полос (50.085 → CSS y ≈
  // 194.5) нет серого ghost-контура: seam-штрих цветом заливки.
  // Пиксели границы = цвет заливки (≈C2); ghost (0.35*muted +
  // 0.65*fill) отличается на ~38 и fails-ается near(C2, 12).
  test('PB16-3: обводки ~0 — seam-штрих цветом заливки, ghost-контура нет', async ({ page }, testInfo) => {
    await openMap(page, testInfo, FXA, [1, 2, 3, 4, 5, 6])
    const shot = await canvasShot(page)
    for (const y of [193, 194, 195, 196]) {
      const s = shot.px(195, y)
      expect(near(s, BLEND16.c2, 12), `граница y=${y} — цвет заливки (≈C2), не ghost-контур`).toBe(true)
      expect(inRampHull(s), `граница y=${y} в hull рампы`).toBe(true)
    }
  })
})

// Пункт 4: legend-градиент — multi-stop рампа CHORO_COLORS: computed
// background-image = 4 стопа RAMP_RGB (точное совпадение); каждая
// sat < 0.20; верхний стоп — тёплый rose-gray (hue 15–45°), НЕ
// красный/розовый (ограничение PB-15 сохранено).
test('PB16-4: legend-градиент = multi-stop рампа (4 стопа, тёплый верх)', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB16(page, FXB)
  await page.goto('/')
  await page.waitForSelector('.map-grad', { timeout: 20_000 })
  const bg = await page.locator('.map-grad').evaluate((el) => getComputedStyle(el).backgroundImage)
  const stops = [...bg.matchAll(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*[\d.]+)?\)/g)].map((m) => [
    Number(m[1]),
    Number(m[2]),
    Number(m[3]),
  ])
  expect(stops.length, `градиент должен иметь 4 стопа, получено ${stops.length} (${bg})`).toBe(4)
  stops.forEach((s, i) => {
    expect(near(s, RAMP_RGB[i], 0), `стопа ${i} legend-градиента = CHORO_COLORS`).toBe(true)
    expect(hslS(s), `стопа ${i} десатурирована (sat < 0.20)`).toBeLessThan(0.2)
  })
  const top = stops[3]
  const h = hslH(top)
  expect(h, `верхний стоп hue ${h}° — тёплый rose-gray, НЕ красный/розовый`).toBeGreaterThanOrEqual(15)
  expect(h).toBeLessThanOrEqual(45)
  expect(hslS(NODATA_RGB), 'tint count=0 светлый и десатурированный').toBeLessThan(0.2)
})