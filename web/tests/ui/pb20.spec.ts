// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-09
// PB-20 — приёмочные тесты vision-parity доводки (additive к pb19):
// 1. hue C0/C1: нижний стоп C0 — зелёно-lime (#b2d8a0, hue ≈101°,
//    диапазон 90–115°), БЕЗ бирюзы (в RGB нет доминанты синего:
//    B < R; hue вне старого диапазона 130–175°); C1 — как в PB-19
//    (60–80°); верхние стопы C2/C3 не тронуты; направление
//    green→yellow→orange→red сохранено (hue C0 > hue C1);
// 2. обводки регионов — нейтрально-серый #757575 (R≈G≈B, spread
//    ≤10, hslS < 0.10), width 3 (≥2 CSS-ряда точного стопа);
// 3. подписи: «Česko» жирнее и крупнее меток городов (extrabold 800
//    vs semibold 600; 24px (text-2xl) vs 10px — PB-24 пункт 2);
//    плотность на зуме страны ≥28
//    городов (CITY_LABELS — 32, все в кадре 1440×900 при z7);
// 4. municipal-уровень на z11 не задет: country-подписи скрыты,
//    полосы = blend 0.75 палитры (верхний стоп C3 — без изменений,
//    nodata — новый C0).
// Пиксельные проверки — canvas-скриншот + минимальный PNG-декодер
// (прецедент PB-6..PB-19); проекция — эмпирическая (z7, worldSize
// 512·2^z: 0.005493° lng/px, 0.003545° lat/px при φ≈49.8; центр
// [15.0, 49.82]: границы регионов 51.05/50.55/50.05/49.55/49.05/
// 48.55 → CSS y ≈ 75/216/357/498/639/780).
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

// Зум страны (mock-meta): как PB-19 — центр ЧР [15.0, 49.82], z7.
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
// Близкий зум (municipal-уровень): как PB-19 META11 — z11, центр 50.05.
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

// Рампа PB-20 — как CHORO_COLORS/CHORO_NODATA в MapPage: C0 —
// зелёно-lime (нижние стопы сдвинуты из бирюзы PB-19), C1/C2/C3 —
// как в PB-19; направление green→yellow→orange→red сохранено.
const RAMP20: Array<[number, number, number]> = [
  [178, 216, 160], // C0 #b2d8a0 (PB-20: светлый зелёно-lime)
  [216, 230, 140], // C1 #d8e68c (PB-19: светло-жёлто-зелёный)
  [233, 167, 107], // C2 #e9a76b (PB-19: мягкий песочный оранжевый)
  [217, 79, 110], // C3 #d94f6e (верхний стоп — розово-красный)
]

// Ожидаемый пиксель municipal-уровня = fill (opacity 0.75, близкий
// зум) поверх фона #f4f5f7 (0.25). Зум страны — точные стопы
// RAMP20 (PB-19 пункт 4: fill непрозрачен).
const BLEND20 = {
  c0: [195, 223, 182],
  c1: [223, 234, 167],
  c2: [236, 187, 142],
  c3: [224, 121, 144],
} as const

// PB-20 (пункт 2): граница регионов — нейтрально-серый #757575
// (без синего оттенка #6b7280) width 3.
const REGION_BORDER_RGB: [number, number, number] = [117, 117, 117]

// --- Минимальный декодер PNG (прецедент PB-6..PB-19).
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
  muniGj: { type: string; features: Array<{ type: string; properties: { id: number }; geometry: unknown }> }
  regionGj: { type: string; features: Array<{ type: string; properties: { id: number }; geometry: unknown }> }
}

const REGION_IDS = [101, 102, 103, 104, 105]

// Региональные полосы (зум страны): как PB-19 — 5 регионов по 0.5°
// широты; значения — медиана (winsorized-ядро PB-19): top 900k (102)
// → C3, second 400k (103) → C2, 250k (101) → C1, 100k (105) → C0,
// nodata (104) → C0.
const REGIONS = [
  { id: 101, y0: 50.55, y1: 51.05 },
  { id: 102, y0: 50.05, y1: 50.55 },
  { id: 103, y0: 49.55, y1: 50.05 },
  { id: 104, y0: 49.05, y1: 49.55 },
  { id: 105, y0: 48.55, y1: 49.05 },
]
// Municipal-полосы (близкий зум): геометрия PB-17/18/19 (lng 14–14.8).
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
// Региональные ряды: медиана vs взвешенное среднее расходится (PB-19):
// vals(med) = 100k/250k/400k/900k → 102 C3, 103 C2, 101 C1, 105 C0,
// 104 nodata C0.
const REG_ROWS = [
  { zone_id: 101, count: 200, dev_class: 'above', mixed: false, ppsm_minor: 900000, ppsm_med_minor: 250000, avg_price_minor: 9000000 },
  { zone_id: 102, count: 400, dev_class: 'above', mixed: false, ppsm_minor: 300000, ppsm_med_minor: 900000, avg_price_minor: 9000000 },
  { zone_id: 103, count: 5, dev_class: 'above', mixed: false, ppsm_minor: 200000, ppsm_med_minor: 400000, avg_price_minor: 9000000 },
  { zone_id: 105, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 100000, ppsm_med_minor: 100000, avg_price_minor: 9000000 },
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

function mockPB20(page: Page, fx: Fixture, meta: typeof META) {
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
      const ids = u.searchParams.get('ids') ?? ''
      if (ids.split(',').some((s) => REGION_IDS.includes(Number(s)))) return json(fx.regionGj)
      return json(fx.muniGj)
    }
    return route.fulfill({ status: 404, body: 'no' })
  })
}

async function openMap(page: Page, testInfo: TestInfo, meta: typeof META): Promise<void> {
  pinLocale(page, testInfo)
  mockPB20(page, FX, meta)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

test.describe('PB-20 vision-parity — hue C0/C1, нейтральные обводки, подписи', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  // Скриншот canvas со спрятанным chrome (прецедент PB17-1/PB-18/19).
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

  // Пункт 1: hue C0/C1 — зелёно-lime без бирюзы. Зум страны (fill
  // непрозрачен → точные стопы): C1-регион (101, y=120) — 60–80°,
  // C0-nodata (104, y=600) — 90–115°; в RGB обоих стопов нет
  // доминанты синего (B < R — бирюза #7fd1c0 имеет B > R);
  // направление сохранено (hue C0 > hue C1); стоп C3 — без изменений
  // (330–360°). PB-24 (пункт 1): регион 103 (y=450, ratio 0.44)
  // понижен в C1 — country-зум этой фикстуры больше не рендерит C2
  // (C2-пиксель — PB27-1 near-top-контроль; hue C2 — legend pb15-1).
  test('PB20-1: hue C0/C1 — зелёно-lime, нет бирюзы (B < R)', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META)
    const shot = await canvasShot(page)
    const sC1 = shot.px(100, 120) // регион 101 — C1
    const sC0 = shot.px(100, 600) // регион 104 (nodata) — C0
    const sDem = shot.px(100, 450) // регион 103 — C1 (PB-24: second понижен)
    const sC3 = shot.px(100, 300) // регион 102 — C3
    expect(near(sC1, RAMP20[1], 4), 'сэмпл y=120 — точный стоп C1').toBe(true)
    expect(near(sC0, RAMP20[0], 4), 'сэмпл y=600 — точный стоп C0 (новый зелёно-lime)').toBe(true)
    expect(near(sDem, RAMP20[1], 4), 'сэмпл y=450 — стоп C1 (PB-24: second понижен)').toBe(true)
    expect(near(sC3, RAMP20[3], 4), 'сэмпл y=300 — стоп C3 (без изменений)').toBe(true)
    expect(hslH(sC1), 'C1 hue — жёлто-зелёный 60–80°').toBeGreaterThanOrEqual(60)
    expect(hslH(sC1)).toBeLessThanOrEqual(80)
    expect(hslH(sC0), 'C0 hue — зелёно-lime 90–115°').toBeGreaterThanOrEqual(90)
    expect(hslH(sC0)).toBeLessThanOrEqual(115)
    // Нет бирюзы/синего доминанта: у стопов нижнего диапазона B < R
    // (старая бирюза #7fd1c0: R=127 < B=192 — проверка бы упала).
    expect(sC0[2], 'C0: синий НЕ доминирует (B < R)').toBeLessThan(sC0[0])
    expect(sC1[2], 'C1: синий НЕ доминирует (B < R)').toBeLessThan(sC1[0])
    // Направление радуги: green→yellow (hue C0 > hue C1).
    expect(hslH(sC0), 'направление green→yellow сохранено (hue C0 > C1)').toBeGreaterThan(hslH(sC1))
    // Верхний стоп C3 не тронут (PB-20: меняются ТОЛЬКО нижние);
    // hue C2 сверяется в legend-градиенте (pb15-1/pb16-4/pb27-4).
    expect(hslH(sC3), 'C3 hue — розово-красный 330–360°').toBeGreaterThanOrEqual(330)
    expect(hslH(sC3)).toBeLessThanOrEqual(360)
  })

  // Пункт 2: обводки регионов — нейтрально-серый #757575 (R≈G≈B):
  // граница региона 50.55 (→ CSS y ≈ 216) даёт кластер точного стопа
  // (width 3 → ≥2 CSS-ряда), spread каналов ≤10 (серый без синего
  // оттенка #6b7280: spread 21 — проверка бы упала).
  test('PB20-2: обводки регионов нейтрально-серые (#757575, R≈G≈B)', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META)
    const shot = await canvasShot(page)
    let rows = 0
    let last = -10
    for (let y = 208; y <= 224; y++) {
      const s = shot.px(195, y)
      if (hslS(s) < 0.1 && near(s, REGION_BORDER_RGB, 30)) {
        const spread = Math.max(s[0], s[1], s[2]) - Math.min(s[0], s[1], s[2])
        expect(spread, `ряд y=${y}: граница нейтральна (R≈G≈B, spread ≤10)`).toBeLessThanOrEqual(10)
        if (y - last > 2) rows++
        last = y
      }
    }
    expect(rows, 'кластер нейтрально-серой границы (width 3 → ≥2 ряда)').toBeGreaterThanOrEqual(1)
    let thickness = 0
    for (let y = 208; y <= 224; y++) {
      if (near(shot.px(195, y), REGION_BORDER_RGB, 2)) thickness++
    }
    expect(thickness, 'толщина контура ≥2 CSS-ряда (width 3 сохранён)').toBeGreaterThanOrEqual(2)
  })

  // Пункт 3: подписи — «Česko» жирнее и крупнее меток городов;
  // плотность ≥28 городов на зуме страны. Вьюпорт 1440×900: при z7
  // центр [15.0,49.82] весь диапазон ЧР в кадре (lng 11.0–19.0,
  // lat 48.2–51.4) → все 32 города CITY_LABELS подписаны.
  test('PB20-3: подписи — «Česko» жирнее меток городов, плотность ≥28', async ({ page }, testInfo) => {
    pinLocale(page, testInfo)
    await page.setViewportSize({ width: 1440, height: 900 })
    mockPB20(page, FX, META)
    await page.goto('/')
    await page.waitForSelector('.map-canvas', { timeout: 20_000 })
    await page.waitForTimeout(2000)
    const cesko = page.getByText('Česko', { exact: true })
    await expect(cesko).toBeVisible({ timeout: 10_000 })
    const ceskoStyle = await cesko.evaluate((el) => {
      const cs = getComputedStyle(el)
      return { weight: Number(cs.fontWeight), size: parseFloat(cs.fontSize) }
    })
    expect(ceskoStyle.weight, '«Česko» — extrabold (800)').toBe(800)
    expect(ceskoStyle.size, '«Česko» — text-2xl (24px; PB-24 пункт 2)').toBe(24)
    const cityCount = await page.locator('.map-city-label').count()
    expect(cityCount, `плотность подписей городов (≥28 из 32 в кадре)`).toBeGreaterThanOrEqual(28)
    const cityStyle = await page.locator('.map-city-label').first().evaluate((el) => {
      const cs = getComputedStyle(el)
      return { weight: Number(cs.fontWeight), size: parseFloat(cs.fontSize) }
    })
    expect(cityStyle.size, 'метка города — 10px (мельче базовой)').toBe(10)
    expect(cityStyle.weight, 'метка города — semibold (600)').toBe(600)
    expect(ceskoStyle.weight, '«Česko» жирнее меток городов').toBeGreaterThan(cityStyle.weight)
    expect(ceskoStyle.size, '«Česko» крупнее меток городов').toBeGreaterThan(cityStyle.size)
  })

  // Пункт 4: municipal-уровень на z11 не задет — country-подписи
  // скрыты; полосы = blend 0.75 палитры: верхний стоп C3 — без
  // изменений, nodata-полоса — новый C0 (зелёно-lime).
  test('PB20-4: municipal на z11 не задет (blend, country-подписи скрыты)', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META11)
    await expect(page.getByText('Česko', { exact: true })).toBeHidden({ timeout: 10_000 })
    expect(await page.locator('.map-city-label').count(), 'метки городов скрыты на municipal-зуме').toBe(0)
    const shot = await canvasShot(page)
    expect(near(shot.px(195, 169), BLEND20.c3, 8), 'полоса 1 (high) — C3 (стоп без изменений)').toBe(true)
    expect(near(shot.px(195, 338), BLEND20.c2, 8), 'полоса 2 — C2').toBe(true)
    expect(near(shot.px(195, 674), BLEND20.c0, 8), 'полоса 4 (count=0) — C0 nodata (новая палитра)').toBe(true)
    // Полупрозрачность близкого зума (0.75) сохранена: пиксель НЕ
    // равен точному стопу (blend ≠ exact).
    expect(near(shot.px(195, 169), RAMP20[3], 8), 'близкий зум — fill НЕ непрозрачен (0.75 сохранён)').toBe(false)
  })
})