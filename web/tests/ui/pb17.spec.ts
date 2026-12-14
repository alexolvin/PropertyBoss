// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-09
// PB-17 — приёмочные тесты соответствия ИСТИННОМУ облику Valuo:
// 1. палитра: шкала Valuo green→yellow-green→yellow→orange→true-red
//    (PB task1 §2); пиксель каждой видимой data-полосы = точный стоп
//    рампы (step per-municipality: свои ×10, шаг между соседями видим
//    и допустим);
// 2. покрытие: сплошное — зона count=0 крашится C0 (зелёный конец
//    рампы), белых «дырок» нет;
// 3. обводки: видимые серые границы муниципалитетов (CHORO_BORDER
//    #9aa2ac) — пиксели границы нейтрально-серые, заливки по sides
//    насыщенные;
// 4. chrome (пункт 5а): подпись «Česko» по центру страны на зуме всей
//    ЧР (≤7.6) и скрыта на городском зуме;
// 5. chrome (пункт 5б): legend endpoints с разделителем тысяч
//    («1 050 Kč/m²» / «1,050 Kč/m²» — Intl.NumberFormat по локали).
// Пиксельные проверки — canvas-скриншот + минимальный PNG-декодер
// (прецедент PB-6/PB-13/PB-15/PB-16: WebGL-canvas не читается из DOM);
// геометрия полос и строки сэмплов — эмпирические замеры PB-6
// (центр 390×844 = (50.05), сэмплы y 169/338/506/674; внутренние
// границы 50.085/50.05/50.015 → y ≈ 263/422/580).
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
// PB-17 (пункт 5а): зум всей ЧР — подпись «Česko» видна. z6 портретного
// 390px: центр страны [15.475, 49.82] внутри кадра; на z7 он падает
// ровно на правую кромку вьюпорта — подпись законно скрыта off-screen.
const META7 = {
  ...META,
  map: { ...META.map, default_zoom: 6 },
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

// Рампа PB task1 §2 — как CHORO_COLORS/CHORO_NODATA в MapPage:
// палитра Valuo green→yellow-green→yellow→orange→true-red (5 стопов).
const RAMP_RGB: Array<[number, number, number]> = [
  [82, 179, 116], // C0 #52b374 (зелёный; nodata)
  [135, 217, 47], // C1 #87d92f (лайм)
  [209, 255, 0], // C2 #d1ff00 (жёлто-жёлтый)
  [255, 213, 0], // C3 #ffd500 (жёлтый)
  [255, 51, 0], // C4 #ff3300 (истинно-красное ядро)
]

// Ожидаемый пиксель = fill (fill-opacity 0.5 — PB-57 пункт 3) поверх
// фона стиля #f4f5f7 (0.5): 0.5*stop + 0.5*bg.
const BLEND17 = {
  c0: [163, 212, 182],
  c1: [190, 231, 147],
  c2: [227, 250, 124],
  c3: [250, 229, 124],
  c4: [250, 148, 124],
} as const

// PB-17 (пункт 3): видимая серая граница (CHORO_BORDER #9aa2ac).
const BORDER_RGB: [number, number, number] = [154, 162, 172]

// --- Минимальный декодер PNG (прецедент PB-6/PB-13/PB-15/PB-16).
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
// рампы Valuo (PB task1 §2: green→yellow-green→yellow→orange→true-red).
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

// Фикстура FX: 4 видимые полосы (разные корзины) + 5-я зона за кадром
// (юг). Сглаживание PB-17 (своё ×10, R=10 км): z1 ≈ 853k, z2 ≈ 417k,
// z3 ≈ 229k, z5 = 100k — квантили b20/b40/b60/b80 (177k/267k/379k/
// 591k) расщеплены: z1→C4, z2→C3, z3→C1, z5→C0; z4 (count=0) — nodata C0.
const BANDS = [
  { id: 1, y0: 50.085, y1: 50.13 },
  { id: 2, y0: 50.05, y1: 50.085 },
  { id: 3, y0: 50.015, y1: 50.05 },
  { id: 4, y0: 49.95, y1: 50.015 },
  { id: 5, y0: 49.6, y1: 49.7 },
]
const DISTS = [
  { zone_id: 1, count: 400, dev_class: 'above', mixed: false, ppsm_minor: 900000, avg_price_minor: 9000000 },
  { zone_id: 2, count: 5, dev_class: 'above', mixed: false, ppsm_minor: 400000, avg_price_minor: 9000000 },
  { zone_id: 3, count: 200, dev_class: 'above', mixed: false, ppsm_minor: 200000, avg_price_minor: 9000000 },
  { zone_id: 4, count: 0, dev_class: null, mixed: false, ppsm_minor: null, avg_price_minor: null },
  { zone_id: 5, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 100000, avg_price_minor: 9000000 },
]
const FX: Fixture = {
  map: {
    mode: 'points',
    total: 1,
    points: [],
    cells: [],
    areas: [],
    districts: DISTS.slice(0, 3),
    regions: [],
    districts_all: DISTS,
    ppsm_stats: PPSM,
  },
  gj: bandsFixture(BANDS),
}

function mockPB17(page: Page, fx: Fixture, meta: typeof META = META) {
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
    if (p.endsWith('/api/objects/map')) return json(fx.map)
    // PB-30: nationwide-эндпоинт pill — квантили из фикстуры
    // (ppsm_stats.ppsm_p02/p98; fallback min/max).
    if (p.endsWith('/api/objects/map/stats')) {
      const st = fx.map.ppsm_stats as
        | { n?: number; ppsm_p02_minor?: number | null; ppsm_p98_minor?: number | null; min_minor?: number | null; max_minor?: number | null }
        | undefined
      return json({
        n: st?.n ?? 0,
        p02_minor: st?.ppsm_p02_minor ?? st?.min_minor ?? null,
        p98_minor: st?.ppsm_p98_minor ?? st?.max_minor ?? null,
        currency: 'CZK',
      })
    }
    if (p.includes('/api/zones/geojson')) return json(fx.gj)
    return route.fulfill({ status: 404, body: 'no' })
  })
}

async function openMap(page: Page, testInfo: TestInfo, meta: typeof META = META): Promise<void> {
  pinLocale(page, testInfo)
  mockPB17(page, FX, meta)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

test.describe('PB-17 choropleth — истинный облик Valuo', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  // Скриншот canvas с спрятанным chrome (прецедент PB6-1/PB13-1/PB15-2):
  // сэмплы — чистый полигон, не blended chrome.
  async function canvasShot(page: Page): Promise<{
    px: (cssX: number, cssY: number) => [number, number, number]
  }> {
    await page.addStyleTag({
      content:
        '.map-header-panel,.map-kpi,.map-grad-pill,.map-legend,.map-sheet,.tabbar,.map-ctrl{display:none!important}',
    })
    await page.waitForTimeout(500)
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

  // Пункт 1: шкала Valuo per-municipality — пиксели полос 1..4 =
  // точные стопы C4/C3/C1/C0 (step по корзинам, свои ×10); шаг между
  // соседями видим (>50); hue-семейства по порядку палитры.
  test('PB17-1: шкала Valuo — step per-municipality (C4→C3→C1→C0)', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    const shot = await canvasShot(page)
    const b1 = shot.px(195, 169)
    const b2 = shot.px(195, 338)
    const b3 = shot.px(195, 506)
    const b4 = shot.px(195, 674)
    expect(near(b1, BLEND17.c4, 8), 'полоса 1 (high) — C4 истинно-красный').toBe(true)
    expect(near(b2, BLEND17.c3, 8), 'полоса 2 — C3 оранжевый').toBe(true)
    expect(near(b3, BLEND17.c1, 8), 'полоса 3 — C1 жёлто-зелёный').toBe(true)
    expect(near(b4, BLEND17.c0, 8), 'полоса 4 (count=0) — C0 зелёный (nodata = рампа)').toBe(true)
    const step = Math.hypot(b1[0] - b2[0], b1[1] - b2[1], b1[2] - b2[2])
    expect(step, `шаг соседних корзин видим (${step.toFixed(0)} > 50)`).toBeGreaterThan(50)
    expect(hslH(b1), 'C4 hue — истинно-красный ≤20°').toBeLessThanOrEqual(20)
    expect(hslH(b2), 'C3 hue — жёлтый 45–55°').toBeGreaterThanOrEqual(45)
    expect(hslH(b2)).toBeLessThanOrEqual(55)
    // PB task1 §2: C1 — жёлто-зелёный стоп (≈80°); C0 — зелёный (≈105°).
    expect(hslH(b3), 'C1 hue — жёлто-зелёный 70–90°').toBeGreaterThanOrEqual(70)
    expect(hslH(b3)).toBeLessThanOrEqual(90)
    expect(hslH(b4), 'C0 hue — зелёный 130–150°').toBeGreaterThanOrEqual(130)
    expect(hslH(b4)).toBeLessThanOrEqual(150)
  })

  // Пункт 2: покрытие сплошное — ни одного сэмпла в кадре не голый
  // basemap (белых «дырок» нет); count=0 — C0 зелёный.
  test('PB17-2: покрытие сплошное — нет белых дырок', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    const shot = await canvasShot(page)
    for (const y of [169, 250, 338, 420, 506, 590, 674]) {
      const s = shot.px(195, y)
      expect(near(s, [244, 245, 247], 8), `сэмпл y=${y} НЕ голый basemap (нет белой дырки)`).toBe(false)
      expect(hslS(s), `сэмпл y=${y} — насыщенная заливка (sat > 0.3)`).toBeGreaterThan(0.3)
    }
  })

  // Пункт 3: видимые серые границы — три внутренние границы (50.085/
  // 50.05/50.015 → CSS y ≈263/422/580, эмпирический пиксель-замер) дают
  // нейтрально-серые ряды (sat < 0.15 близко к #9aa2ac); линия width 1
  // растеризуется в ~1 CSS ряд → ≥3 кластера + точный стоп на первой
  // границе; заливки по sides границы насыщенные (палитра Valuo).
  test('PB17-3: обводки видимы — серая граница муниципалитета', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    const shot = await canvasShot(page)
    let clusters = 0
    let last = -10
    for (let y = 240; y <= 600; y++) {
      const s = shot.px(195, y)
      if (hslS(s) < 0.15 && near(s, BORDER_RGB, 30)) {
        if (y - last > 2) clusters++
        last = y
      }
    }
    expect(clusters, 'три границы муниципалитетов — нейтрально-серые ряды').toBeGreaterThanOrEqual(3)
    const exact = [262, 263, 264].some((y) => near(shot.px(195, y), BORDER_RGB, 2))
    expect(exact, 'пиксель границы — точный #9aa2ac').toBe(true)
    expect(hslS(shot.px(195, 257)), 'заливка above границы — насыщенная').toBeGreaterThan(0.3)
    expect(hslS(shot.px(195, 268)), 'заливка below границы — насыщенная').toBeGreaterThan(0.3)
  })

  // Пункт 4 (5а): подпись «Česko» — видна на зуме всей ЧР (z6),
  // скрыта после увеличения до городского зума (3× +1 → z9 > 7.6).
  test('PB17-4: подпись «Česko» на зуме страны, скрыта на городском', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META7)
    await expect(page.getByText('Česko', { exact: true })).toBeVisible({ timeout: 10_000 })
    for (let i = 0; i < 3; i++) {
      await page.getByRole('button', { name: 'Přiblížit', exact: true }).click()
      await page.waitForTimeout(400)
    }
    await expect(page.getByText('Česko', { exact: true })).toBeHidden({ timeout: 10_000 })
  })
})

// Пункт 5 (5б): legend endpoints — квантили p02–p98 (PB task3). У обоих
// endpoint-значений разделитель тысяч есть (Intl.NumberFormat по локали:
// «1,050»/«2,400» en, «1 050»/«2 400» ru) — слитных форм быть не должно.
test('PB17-5: legend endpoints — разделитель тысяч', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB17(page, FX)
  await page.goto('/')
  await page.waitForSelector('.map-grad-pill', { timeout: 20_000 })
  const text = await page.locator('.map-grad-pill').innerText()
  const grouped = text.match(/\d[\s,]\d{3}/g) ?? []
  // task3: разделитель гарантирован у обоих endpoint (1 050 и 2 400);
  // слитных «1050»/«2400» быть не должно.
  expect(grouped.length, `endpoints с разделителем тысяч, получено ${JSON.stringify(text)}`).toBeGreaterThanOrEqual(2)
  expect(text).not.toContain('1050')
  expect(text).not.toContain('2400')
  expect(text).toContain('Kč/m²')
})