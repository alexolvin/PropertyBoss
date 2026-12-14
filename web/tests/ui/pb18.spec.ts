// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-09
// PB-18 — приёмочные тесты zoom-dependent агрегации choropleth:
// 1. зум страны (≤7.6): уровень регионов — крупные плоские пятна
//    (пиксели = точные стопы радужной рампы, flat-цвет на регион),
//    municipal-слой скрыт (нет его серых границ);
// 2. близкий зум (z11): municipal-рендер сохранён (пиксели полос =
//    стопы, как PB17-1), уровень регионов скрыт;
// 3. покрытие сплошное на зуме страны (нет белых «дырок», nodata-
//    регион = C0 рампы);
// 4. подписи крупных городов (Praha/Liberec) видны на зуме страны,
//    скрыты на городском;
// 5. обводки регионов толстые (линия width 3 → ≥2 CSS-ряда
//    нейтрально-серого #838383, PB-20 пункт 2; заливки насыщенные).
// Пиксельные проверки — canvas-скриншот + минимальный PNG-декодер
// (прецедент PB-6/PB-13/PB-15/PB-16/PB-17); проекция — эмпирическая
// (z7, worldSize 512·2^z: 0.005493° lng/px, 0.003545° lat/px при
// φ≈49.8; центр [15.0, 49.82]: границы регионов 51.05/50.55/50.05/
// 49.55/49.05/48.55 → CSS y ≈ 75/216/357/498/639/780; municipal-
// границы z7 — y ≈ 335–364 в полосе x 13–159).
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

// Зум страны (mock-meta): центр ЧР [15.0, 49.82], z7 ≤ 7.6 — уровень
// регионов + подписи городов + «Česko». lng 15.0 — Praha и Liberec
// попадают в 390-px viewport при z7 (lng-охват 2.14°).
const META = {
  currencies: [{ code: 'CZK', exponent: 2 }],
  countries: ['CZ'],
  market_currencies: { CZ: 'CZK' },
  deal_types: ['sale', 'rent'],
  fx_last_rate_date: null,
  map: {
    style_url: 'https://tiles.openfreemap.org/styles/positron',
    points_max: 500,
    default_lng: 15.0,
    default_lat: 49.82,
    default_zoom: 7,
    zone_color_min_n: 30,
  },
}
// Близкий зум ( municipal-уровень): как PB-17 META — z11, центр 50.05.
const META11 = {
  ...META,
  map: { ...META.map, default_lng: 14.4, default_lat: 50.05, default_zoom: 11 },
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

// Рампа PB task1 §2 — как CHORO_COLORS/CHORO_NODATA в MapPage
// (палитра Valuo: green→yellow-green→yellow→orange→true-red, 5 стопов).
const RAMP_RGB: Array<[number, number, number]> = [
  [82, 179, 116], // C0 #52b374 (зелёный; nodata)
  [135, 217, 47], // C1 #87d92f (лайм)
  [209, 255, 0], // C2 #d1ff00 (жёлто-жёлтый)
  [255, 213, 0], // C3 #ffd500 (жёлтый)
  [255, 51, 0], // C4 #ff3300 (истинно-красное ядро)
]

// Ожидаемый пиксель municipal-уровня = fill (opacity 0.5 — PB-57
// пункт 3, близкий зум PB-17/18) поверх фона #f4f5f7 (0.5). Зум
// страны — точные стопы RAMP_RGB (PB-19, пункт 4: fill непрозрачен).
const BLEND18 = {
  c0: [163, 212, 182],
  c1: [190, 231, 147],
  c2: [227, 250, 124],
  c3: [250, 229, 124],
  c4: [250, 148, 124],
} as const

// PB-18 (пункт 2): серая граница municipal-уровня CHORO_BORDER
// #9aa2ac (сохранена); PB-19 (пункт 3): граница регионов темнее и
// толще — CHORO_REGION_BORDER; PB-20 (пункт 2): тон — нейтрально-
// серый #838383 width 3.
const BORDER_RGB: [number, number, number] = [154, 162, 172]
const REGION_BORDER_RGB: [number, number, number] = [131, 131, 131]

// Региональный уровень: fill-opacity 0.37 (Valuo) поверх #f4f5f7 —
// пиксели на зуме страны = эти blend-значения точных стопов.
const REG18: Array<[number, number, number]> = [
  [184, 221, 199],
  [204, 235, 173],
  [231, 249, 156],
  [248, 233, 156],
  [248, 173, 156],
]

// --- Минимальный декодер PNG (прецедент PB-6..PB-17).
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

interface Fixture {
  map: Record<string, unknown>
  muniGj: { type: string; features: Array<{ type: string; properties: { id: number }; geometry: unknown }> }
  regionGj: { type: string; features: Array<{ type: string; properties: { id: number }; geometry: unknown }> }
}

const REGION_IDS = [101, 102, 103, 104, 105]

// Региональные полосы (зум страны): 5 регионов по 0.5° широты —
// реальный широтный охват ЧР 48.55–51.05 (вся ЧР в кадре при z7);
// значения — как municipal-корзины PB-17 (900k/400k/200k/0/100k) →
// vals [100k,200k,400k,900k]: p25=175k, p60=360k, nearTop=675k
// (PB task1 §2: 5 стопов — C4 top, C3 near-top, C2 ≥ p60).
const REGIONS = [
  { id: 101, y0: 50.55, y1: 51.05 },
  { id: 102, y0: 50.05, y1: 50.55 },
  { id: 103, y0: 49.55, y1: 50.05 },
  { id: 104, y0: 49.05, y1: 49.55 },
  { id: 105, y0: 48.55, y1: 49.05 },
]
// Municipal-полосы (близкий зум): геометрия PB-17 (lng 14–14.8).
const MUNI = [
  { id: 1, y0: 50.085, y1: 50.13 },
  { id: 2, y0: 50.05, y1: 50.085 },
  { id: 3, y0: 50.015, y1: 50.05 },
  { id: 4, y0: 49.95, y1: 50.015 },
  { id: 5, y0: 49.6, y1: 49.7 },
]

function bandsFixture(bands: Array<{ id: number; y0: number; y1: number }>, lng0: number, lng1: number): Fixture['muniGj'] {
  return {
    type: 'FeatureCollection',
    features: bands.map((b) => ({
      type: 'Feature',
      properties: { id: b.id },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [lng0, b.y0],
          [lng1, b.y0],
          [lng1, b.y1],
          [lng0, b.y1],
          [lng0, b.y0],
        ]],
      },
    })),
  }
}

const DISTS = [
  { zone_id: 1, count: 400, dev_class: 'above', mixed: false, ppsm_minor: 900000, avg_price_minor: 9000000 },
  { zone_id: 2, count: 5, dev_class: 'above', mixed: false, ppsm_minor: 400000, avg_price_minor: 9000000 },
  { zone_id: 3, count: 200, dev_class: 'above', mixed: false, ppsm_minor: 200000, avg_price_minor: 9000000 },
  { zone_id: 4, count: 0, dev_class: null, mixed: false, ppsm_minor: null, avg_price_minor: null },
  { zone_id: 5, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 100000, avg_price_minor: 9000000 },
]
// Региональные ряды: 104 (nodata) отсутствует в regions — покрытие
// через regions_all (паттерн districts_all PB-15).
const REG_ROWS = [
  { zone_id: 101, count: 200, dev_class: 'above', mixed: false, ppsm_minor: 200000, avg_price_minor: 9000000 },
  { zone_id: 102, count: 400, dev_class: 'above', mixed: false, ppsm_minor: 900000, avg_price_minor: 9000000 },
  { zone_id: 103, count: 5, dev_class: 'above', mixed: false, ppsm_minor: 400000, avg_price_minor: 9000000 },
  { zone_id: 105, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 100000, avg_price_minor: 9000000 },
]

const FX: Fixture = {
  map: {
    mode: 'points',
    total: 1,
    points: [],
    cells: [],
    areas: [],
    districts: DISTS.slice(0, 3),
    regions: REG_ROWS,
    districts_all: DISTS,
    regions_all: REGION_IDS.map((zone_id) => ({ zone_id })),
    ppsm_stats: PPSM,
  },
  muniGj: bandsFixture(MUNI, 14.0, 14.8),
  regionGj: bandsFixture(REGIONS, 12.0, 18.0),
}

function mockPB18(page: Page, fx: Fixture, meta: typeof META) {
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
    if (p.endsWith('/api/meta')) return json(meta)
    if (p.endsWith('/api/geocode')) return json(GEO)
    if (p.endsWith('/api/objects/map')) return json(fx.map)
    if (p.includes('/api/zones/geojson')) {
      // Геометрия по ids: ids регионов → региональные полосы, иначе
      // municipal-полосы (фронт делает два запроса к одному эндпоинту).
      const ids = u.searchParams.get('ids') ?? ''
      if (ids.split(',').some((s) => REGION_IDS.includes(Number(s)))) return json(fx.regionGj)
      return json(fx.muniGj)
    }
    return route.fulfill({ status: 404, body: 'no' })
  })
}

async function openMap(page: Page, testInfo: TestInfo, meta: typeof META): Promise<void> {
  pinLocale(page, testInfo)
  mockPB18(page, FX, meta)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

test.describe('PB-18 choropleth — агрегация до уровня регионов на зуме страны', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  // Скриншот canvas с спрятанным chrome (прецедент PB17-1): сэмплы —
  // чистый полигон, не blended chrome.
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

  // Пункт 1: зум страны — крупные плоские пятна регионов: пиксели
  // полос = точные стопы рампы (C4/C2/C1/C0-nodata; PB task1 §2:
  // жёлтый C2 — ≥ p60, orange/red зарезервированы за near-top/top);
  // flat-цвет на регион (сэмплы x 100/195/300 равны — нет
  // municipal-шума); municipal-слой скрыт (в окне его границ x=100
  // нет серых рядов).
  test('PB18-1: зум страны — уровень регионов, municipal скрыт', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META)
    const shot = await canvasShot(page)
    // y 120/300/450/600 — вдали от подписей городов (Liberec ≈ y148–162
    // при x≈185–230) и региональных границ (75/216/357/498/639).
    // PB-19 (пункт 4): fill непрозрачен → пиксели = точные стопы
    // рампы. Binning PB task1 §2 (nearTop 75%·top = 675k, p60 360k,
    // p25 175k; vals 100k/200k/400k/900k): 101 (200k ≥ p25) — C1,
    // 102 (900k = top) — C4, 103 (400k ≥ p60 360k, < nearTop) — C2,
    // 104 — C0 nodata.
    const bands: Array<[number, readonly number[], string]> = [
      [120, REG18[1], 'регион 101 — C1 (blend 0.37)'],
      [300, REG18[4], 'регион 102 (Praha/high) — C4 ядро (blend)'],
      [450, REG18[2], 'регион 103 — C2 (≥ p60, < nearTop, blend)'],
      [600, REG18[0], 'регион 104 (count=0) — C0 nodata (blend)'],
    ]
    for (const [y, want, label] of bands) {
      const s = shot.px(195, y)
      expect(near(s, want, 8), `сэмпл y=${y}: ${label}`).toBe(true)
      expect(near(shot.px(100, y), want, 2), `y=${y}: flat-цвет (x=100), без municipal-шума`).toBe(true)
      expect(near(shot.px(300, y), want, 2), `y=${y}: flat-цвет (x=300), без municipal-шума`).toBe(true)
    }
    // Municipal-скрыт: границы municipal z7 — y ≈ 335/348/357/364
    // (полоса x 13–159); окно y 328–352 в полосе x=40 — если слой
    // видим, там серые ряды width 1; региональная граница y≈357 вне
    // окна.
    let gray = 0
    for (let y = 328; y <= 352; y++) {
      const s = shot.px(40, y)
      if (hslS(s) < 0.15 && near(s, BORDER_RGB, 30)) gray++
    }
    expect(gray, 'municipal-границы скрыты на зуме страны (нет серых рядов y 328–352)').toBe(0)
  })

  // Пункт 2: близкий зум (z11) — municipal-рендер сохранён (полосы =
  // стопы, как PB17-1); уровень регионов скрыт: кадр straddles
  // регионы 102/103 (C4/C2) — если бы они были видимы поверх
  // municipal, сэмплы y338/y674 были бы C4/C2 вместо C3/C1.
  test('PB18-2: близкий зум — municipal сохранён, регионы скрыты', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META11)
    const shot = await canvasShot(page)
    expect(near(shot.px(195, 169), BLEND18.c4, 8), 'полоса 1 (high) — C4').toBe(true)
    expect(near(shot.px(195, 338), BLEND18.c3, 8), 'полоса 2 — C3 (регионы не видны)').toBe(true)
    expect(near(shot.px(195, 506), BLEND18.c1, 8), 'полоса 3 — C1').toBe(true)
    expect(near(shot.px(195, 674), BLEND18.c0, 8), 'полоса 4 (count=0) — C0 (регионы не видны)').toBe(true)
  })

  // Пункт 3: покрытие сплошное на зуме страны — ни один сэмпл не
  // голый basemap; nodata-регион = C0 (насыщенный зелёный).
  test('PB18-3: покрытие сплошное на зуме страны', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META)
    const shot = await canvasShot(page)
    for (const y of [100, 300, 450, 600, 750]) {
      const s = shot.px(195, y)
      expect(near(s, [244, 245, 247], 8), `сэмпл y=${y} НЕ голый basemap`).toBe(false)
      expect(hslS(s), `сэмпл y=${y} — насыщенная заливка (sat > 0.3)`).toBeGreaterThan(0.3)
    }
  })

  // Пункт 4: подписи крупных городов — видны на зуме страны, скрыты
  // после увеличения до городского зума (3× +1 → z10 > 7.6).
  test('PB18-4: подписи городов на зуме страны, скрыты на городском', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META)
    await expect(page.getByText('Praha', { exact: true })).toBeVisible({ timeout: 10_000 })
    await expect(page.getByText('Liberec', { exact: true })).toBeVisible({ timeout: 10_000 })
    for (let i = 0; i < 3; i++) {
      await page.getByRole('button', { name: 'Přiblížit', exact: true }).click()
      await page.waitForTimeout(400)
    }
    await expect(page.getByText('Praha', { exact: true })).toBeHidden({ timeout: 10_000 })
    await expect(page.getByText('Liberec', { exact: true })).toBeHidden({ timeout: 10_000 })
  })

  // Пункт 5: обводки регионов толстые — граница региона 50.55
  // (→ CSS y ≈ 216) даёт серый кластер (width 3), точный стоп
  // #838383 (PB-20); заливки по sides (C1/C4) насыщенные.
  test('PB18-5: обводки регионов толстые (серый контур)', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META)
    const shot = await canvasShot(page)
    let rows = 0
    let last = -10
    for (let y = 208; y <= 224; y++) {
      const s = shot.px(195, y)
      if (hslS(s) < 0.15 && near(s, REGION_BORDER_RGB, 30)) {
        if (y - last > 2) rows++
        last = y
      }
    }
    expect(rows, 'граница региона — серый кластер (width 3 → ≥2 ряда)').toBeGreaterThanOrEqual(1)
    let exact = false
    let thickness = 0
    for (let y = 208; y <= 224; y++) {
      if (near(shot.px(195, y), REGION_BORDER_RGB, 2)) {
        exact = true
        thickness++
      }
    }
    expect(exact, 'пиксель границы — точный #838383').toBe(true)
    expect(thickness, 'толщина контура ≥2 CSS-ряда (Valuo: толстые)').toBeGreaterThanOrEqual(2)
    expect(hslS(shot.px(195, 210)), 'заливка above границы (C1) — насыщенная').toBeGreaterThan(0.3)
    expect(hslS(shot.px(195, 222)), 'заливка below границы (C4) — насыщенная').toBeGreaterThan(0.3)
  })
})