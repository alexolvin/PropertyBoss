// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-09
// PB-15 — приёмочные тесты четырёх пунктов:
// 1. палитра: заливка data-зон — в десатурированной рампе CHORO_COLORS
//    (HSL-насыщенность стоп < 0.20; верхний стоп — тёплый rose-gray,
//    НЕ красный/розовый); legend-градиент (.map-grad) = та же рампа;
// 2. покрытие: зона count=0 крашена самым светлым tint CHORO_NODATA
//    (белые «дырки» закрыты); choropleth читает districts_all (ВСЕ
//    CZ-муниципалитеты, включая count=0), старый ряд districts —
//    fallback (моки без districts_all работают как в PB-14);
// 3. сглаживание: цвет — от ppsm_smooth (kernel по соседям); соседние
//    зоны с РАЗНЫМИ raw-ценами (high/low рядом) крашутся плавно —
//    без резкого скачка цвета между ними.
// Пиксельные проверки — canvas-скриншот + минимальный PNG-декодер
// (прецедент PB-6/PB-13: WebGL-canvas не читается из DOM); геометрия
// полос и строки сэмплов — эмпирические замеры PB-6 (≈5000 CSS px/deg
// lat, центр 390×844 = (50.05), сэмплы y 169/338/506/674).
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

// Рампа PB-17 (пункт 1) — как CHORO_COLORS/CHORO_NODATA в MapPage:
// радужная шкала green→yellow→orange→red-розовый (истинный Valuo;
// hue-позиции из Valuo-рампы PB-6, верхний стоп — розово-красный).
const RAMP_RGB: Array<[number, number, number]> = [
  [178, 216, 160], // C0 #b2d8a0 (PB-20: светлый зелёно-lime)
  [216, 230, 140], // C1 #d8e68c (PB-19: светло-жёлто-зелёный)
  [233, 167, 107], // C2 #e9a76b (PB-19: мягкий песочный оранжевый)
  [217, 79, 110], // C3 #d94f6e (верхний стоп — розово-красный)
]
// PB-16 (пункт 2) сохранён: nodata = C0 рампы — зоны count=0 неотличимы
// от самых дешёвых (белых «дырок» нет); C0 — нижний стоп рампы (PB-20:
// светлый зелёно-lime).
const NODATA_RGB: [number, number, number] = [178, 216, 160] // #b2d8a0

// Ожидаемый пиксель = fill (fill-opacity 0.75) поверх фона стиля
// #f4f5f7 (0.25): 0.75*stop + 0.25*bg.
const BLEND15 = {
  c0: [195, 223, 182],
  c1: [223, 234, 167],
  c2: [236, 187, 142],
  c3: [224, 121, 144],
  nodata: [195, 223, 182],
} as const

// PB-17: step по квантильным корзинам — пиксель полосы = точный стоп
// рампы (blend); инвариант hull сохранён как страховка.
const RAMP_BLENDS: Array<readonly number[]> = [BLEND15.c0, BLEND15.c1, BLEND15.c2, BLEND15.c3]
function inRampHull(s: readonly number[], tol = 28): boolean {
  return RAMP_BLENDS.some((w) => near(s, w, tol))
}

// --- Минимальный декодер PNG (прецедент PB-6/PB-13).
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

// HSL-насыщенность (S) и тон (H) для rgb-кортежа — проверка hue-семейств
// радужной рампы PB-17 (зелёный/жёлтый/оранжевый/розово-красный).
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

function mockPB15(page: Page, fx: Fixture) {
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

// --- Фикстура F1 (пункты 1+2): 4 видимые полосы + 5-я зона за кадром
// (юг, даёт 4-е значение квантилей). z4 — count=0 (ppsm null): крашется
// CHORO_NODATA. Старый ряд districts — БЕЗ z4/z5: если фронт откатится
// на districts, квантилей будет 3 (<4 → fallback dev_class) и пиксели
// не совпадут с рампой — тест ловит регрессию.
// Сглаживание (ядро PB-15/PB-16, R=60 км) сохраняет порядок цен:
// z1 900000→~609k, z2 400000→~591k, z3 200000→~633k, z5 100000→~363k —
// квантили b25/b50/b75/bmax расщеплены; PB-16 interpolate: полосы
// лежат где-то в рампе (lerp), z4 (count=0) — C0.
const BANDS_F1 = [
  { id: 1, y0: 50.085, y1: 50.13 },
  { id: 2, y0: 50.05, y1: 50.085 },
  { id: 3, y0: 50.015, y1: 50.05 },
  { id: 4, y0: 49.95, y1: 50.015 },
  { id: 5, y0: 49.6, y1: 49.7 },
]
const DISTS_F1 = [
  { zone_id: 1, count: 400, dev_class: 'above', mixed: false, ppsm_minor: 900000, avg_price_minor: 9000000 },
  { zone_id: 2, count: 5, dev_class: 'above', mixed: false, ppsm_minor: 400000, avg_price_minor: 9000000 },
  { zone_id: 3, count: 200, dev_class: 'above', mixed: false, ppsm_minor: 200000, avg_price_minor: 9000000 },
  { zone_id: 4, count: 0, dev_class: null, mixed: false, ppsm_minor: null, avg_price_minor: null },
  { zone_id: 5, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 100000, avg_price_minor: 9000000 },
]
const FX1: Fixture = {
  map: {
    mode: 'points',
    total: 1,
    points: [],
    cells: [],
    areas: [],
    districts: DISTS_F1.slice(0, 3),
    regions: [],
    districts_all: DISTS_F1,
    ppsm_stats: PPSM,
  },
  gj: bandsFixture(BANDS_F1),
}

// --- Фикстура F2 (пункт 3): соседние видимые полосы z1/z2 с РАЗНЫМИ
// raw-ценами (900000 против 100000 — без сглаживания это high/low рядом,
// разные квартильные корзины). z2 — count=1, z1 — count=400: ядро
// (w·count, своё ×0.5, R=60 км) тянет z2 к цене z1: ppsm_smooth
// z1 ≈ 898k, z2 ≈ 899k — обе ≥ b75 (≈720k) → обе ≈ C3, пиксель без
// скачка. Остальные 6 зон — за кадром (юг); соседние южные пары
// (шаг 0.4° ≈ 44.5 км < R) взаимодействуют слабо (w ≈ 0.33), квантили
// расщеплены.
const BANDS_F2 = [
  { id: 1, y0: 50.085, y1: 50.13 },
  { id: 2, y0: 50.05, y1: 50.085 },
  { id: 3, y0: 48.3, y1: 48.4 },
  { id: 4, y0: 48.7, y1: 48.8 },
  { id: 5, y0: 49.1, y1: 49.2 },
  { id: 6, y0: 49.5, y1: 49.6 },
  { id: 7, y0: 47.9, y1: 48.0 },
  { id: 8, y0: 47.5, y1: 47.6 },
]
const DISTS_F2 = [
  { zone_id: 1, count: 400, dev_class: 'above', mixed: false, ppsm_minor: 900000, avg_price_minor: 9000000 },
  { zone_id: 2, count: 1, dev_class: 'above', mixed: false, ppsm_minor: 100000, avg_price_minor: 9000000 },
  { zone_id: 3, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 200000, avg_price_minor: 9000000 },
  { zone_id: 4, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 300000, avg_price_minor: 9000000 },
  { zone_id: 5, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 400000, avg_price_minor: 9000000 },
  { zone_id: 6, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 500000, avg_price_minor: 9000000 },
  { zone_id: 7, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 600000, avg_price_minor: 9000000 },
  { zone_id: 8, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 700000, avg_price_minor: 9000000 },
]
const FX2: Fixture = {
  map: {
    mode: 'points',
    total: 1,
    points: [],
    cells: [],
    areas: [],
    districts: [],
    regions: [],
    districts_all: DISTS_F2,
    ppsm_stats: PPSM,
  },
  gj: bandsFixture(BANDS_F2),
}

// Пиксельные сценарии — фиксированный вьюпорт 390×844 (геометрия полос
// и строки сэмплов PB-6); на всех 12 проектах отличаются схемой/локалью.
test.describe('PB-15 choropleth palette, coverage, smoothing', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  // Скриншот canvas с спрятанным chrome (прецедент PB6-1/PB13-1):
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
    mockPB15(page, fx)
    // ids-перехват ПОСЛЕ mockPB15 (Playwright: последняя зарегистрированная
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

  // Пункт 1 (a): заливка data-зон — радужная рампа (PB-17): пиксель
  // каждой видимой data-полосы = точный стоп рампы (step per-
  // municipality): полоса 1 (high) — C3 розово-красный, 2 — C2
  // оранжевый, 3 — C1 жёлтый.
  test('PB15-2: заливка data-зон — радужная рампа (точные стопы)', async ({ page }, testInfo) => {
    await openMap(page, testInfo, FX1, [1, 2, 3, 4, 5])
    const shot = await canvasShot(page)
    const x = 195
    const b1 = shot.px(x, 169)
    const b2 = shot.px(x, 338)
    const b3 = shot.px(x, 506)
    for (const [name, s] of [['band1', b1], ['band2', b2], ['band3', b3]] as const) {
      expect(near(s, [244, 245, 247], 8), `заливка ${name} НЕ голый basemap`).toBe(false)
      expect(inRampHull(s), `заливка ${name} в hull рампы (≤28 от ближайшего стопа)`).toBe(true)
    }
    expect(near(b1, BLEND15.c3, 8), 'полоса 1 (high) — C3 розово-красный').toBe(true)
    expect(near(b2, BLEND15.c2, 8), 'полоса 2 — C2 оранжевый').toBe(true)
    expect(near(b3, BLEND15.c1, 8), 'полоса 3 — C1 жёлтый').toBe(true)
    expect(hslH(b1), 'C3 hue — розово-красный 330–360°').toBeGreaterThanOrEqual(330)
    expect(hslH(b1)).toBeLessThanOrEqual(360)
    expect(hslH(b2), 'C2 hue — оранжевый 15–35°').toBeGreaterThanOrEqual(15)
    expect(hslH(b2)).toBeLessThanOrEqual(35)
    // PB-19 (пункт 2): C1 — светло-жёлто-зелёный стоп (≈69°),
    // диапазон hue расширен под новые стопы.
    expect(hslH(b3), 'C1 hue — жёлто-зелёный 60–80°').toBeGreaterThanOrEqual(60)
    expect(hslH(b3)).toBeLessThanOrEqual(80)
  })

  // Пункт 2: зона count=0 — C0 зелёный конец рампы (без белых
  // «дырок»); ids geojson = districts_all (1..5), не districts (1..3).
  test('PB15-3: зона count=0 — C0 зелёный; choropleth читает districts_all', async ({ page }, testInfo) => {
    await openMap(page, testInfo, FX1, [1, 2, 3, 4, 5])
    const shot = await canvasShot(page)
    const b4 = shot.px(195, 674)
    // PB-16 (пункт 2) сохранён: nodata = C0 рампы — точный стоп
    // (case-враппер, без lerp): near с tol 4 (рендер-раундинг ±2).
    expect(near(b4, BLEND15.nodata, 4), 'полоса 4 (count=0) — CHORO_NODATA = C0').toBe(true)
    expect(near(b4, [244, 245, 247], 8), 'полоса 4 НЕ голый basemap (нет белой дырки)').toBe(false)
    expect(hslH(b4), 'C0 hue — зелёно-lime 90–115°').toBeGreaterThanOrEqual(90)
    expect(hslH(b4)).toBeLessThanOrEqual(115)
  })

  // Пункт 3 (PB-17 пункт 2): лёгкое сглаживание (своё ×10) — соседние
  // high/low raw-зоны крашутся ПО СВОИМ корзинам: полоса 1 (high) — C3,
  // полоса 2 (low raw) — C0; шаг между соседями видим (Valuo красит
  // per-municipality, «слитная поверхность» не цель).
  test('PB15-4: лёгкое сглаживание — шаг high/low по собственным корзинам', async ({ page }, testInfo) => {
    await openMap(page, testInfo, FX2, [1, 2, 3, 4, 5, 6, 7, 8])
    const shot = await canvasShot(page)
    const b1 = shot.px(195, 169)
    const b2 = shot.px(195, 338)
    expect(near(b1, BLEND15.c3), 'полоса 1 (high) — C3').toBe(true)
    expect(near(b2, BLEND15.c0), 'полоса 2 (low raw) — C0: своё значение сохранено').toBe(true)
    const step = Math.hypot(b1[0] - b2[0], b1[1] - b2[1], b1[2] - b2[2])
    expect(step, 'шаг между соседними полосами видим (>50)').toBeGreaterThan(50)
  })
})

// Пункты 1 (d) + 1 (a): legend-градиент — та же радужная рампа (PB-17):
// computed background-image = 4 стопы RAMP_RGB (точное совпадение);
// каждая saturated (sat > 0.4); порядок hue green→yellow→orange→
// red-розовый; верхний стоп — розово-красный (hue 330–360°).
test('PB15-1: legend-градиент = радужная рампа (4 стопа, розово-красный верх)', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB15(page, FX1)
  await page.goto('/')
  await page.waitForSelector('.map-grad', { timeout: 20_000 })
  const bg = await page.locator('.map-grad').evaluate((el) => getComputedStyle(el).backgroundImage)
  const stops = [...bg.matchAll(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*[\d.]+)?\)/g)].map((m) => [
    Number(m[1]),
    Number(m[2]),
    Number(m[3]),
  ])
  expect(stops.length, `градиент должен иметь 4 стопы, получено ${stops.length} (${bg})`).toBe(4)
  stops.forEach((s, i) => {
    expect(near(s, RAMP_RGB[i], 0), `стопа ${i} legend-градиента = CHORO_COLORS`).toBe(true)
    expect(hslS(s), `стопа ${i} насыщена (sat > 0.4)`).toBeGreaterThan(0.4)
  })
  // Порядок радуги: green → yellow → orange → red-розовый.
  const hues = stops.map((s) => hslH(s))
  expect(hues[0], `C0 hue ${hues[0]}° — зелёно-lime 90–115°`).toBeGreaterThanOrEqual(90)
  expect(hues[0]).toBeLessThanOrEqual(115)
  // PB-19 (пункт 2): C1 — светло-жёлто-зелёный стоп (≈69°).
  expect(hues[1], `C1 hue ${hues[1]}° — жёлто-зелёный 60–80°`).toBeGreaterThanOrEqual(60)
  expect(hues[1]).toBeLessThanOrEqual(80)
  expect(hues[2], `C2 hue ${hues[2]}° — оранжевый 15–35°`).toBeGreaterThanOrEqual(15)
  expect(hues[2]).toBeLessThanOrEqual(35)
  const h = hues[3]
  expect(h, `верхний стоп hue ${h}° — розово-красный 330–360°`).toBeGreaterThanOrEqual(330)
  expect(h).toBeLessThanOrEqual(360)
  expect(hslS(NODATA_RGB), 'nodata C0 — насыщенный зелёный').toBeGreaterThan(0.4)
})