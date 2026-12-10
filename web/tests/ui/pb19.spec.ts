// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-09
// PB-19 — приёмочные тесты сжатия ядра + мягкой палитры + толстых
// обводок + чистоты подписей (additive к pb18):
// 1. ядро сжато: цена региона — winsorized-медиана муниципалитетов
//    (ppsm_med_minor), binning сжато: C3 только топ-регион, C2 только
//    near-top ≥75% top (PB-24: ранжированный second понижен в C1);
//    регион с завышенным ВЗВЕШЕННЫМ средним (выброс) но низкой
//    медианой — НЕ в ядре (C1, не C3);
// 2. палитра мягкая: C0/C1 светлые (luminance > 160), ядро C3 —
//    затемнённое тёплое пятно (luminance < 160); направление
//    green→yellow→orange→red сохранено;
// 3. обводки регионов толстые серые: width 3, точный стоп
//    #757575 (PB-20 пункт 2: нейтрально-серый) (≥2 CSS-ряда);
// 4. подписи: «Česko» виден на зуме страны и скрыт на городском;
//    новые города (Děčín, Znojmo, Karviná) подписаны; на зуме страны
//    под fill нет сторонних глифов (fill непрозрачен, PB-19 пункт 4);
// 5. близкий зум: municipal-рендер сохранён (полосы = blend 0.75
//    новой палитры), уровень регионов скрыт, непрозрачность близкого
//    зума (0.75) не сломана (pixel ≠ точный стоп).
// Пиксельные проверки — canvas-скриншот + минимальный PNG-декодер
// (прецедент PB-6..PB-18); проекция — эмпирическая (z7, worldSize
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

// Зум страны (mock-meta): как PB-18 — центр ЧР [15.0, 49.82], z7.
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
// Близкий зум (municipal-уровень): как PB-18 META11 — z11, центр 50.05.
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

// Рампа PB-19 — как CHORO_COLORS/CHORO_NODATA в MapPage (мягкая
// пастельная гамма; направление green→yellow→orange→red сохранено).
const RAMP_RGB: Array<[number, number, number]> = [
  [178, 216, 160], // C0 #b2d8a0 (PB-20: светлый зелёно-lime)
  [216, 230, 140], // C1 #d8e68c
  [233, 167, 107], // C2 #e9a76b
  [217, 79, 110], // C3 #d94f6e
]

// Ожидаемый пиксель municipal-уровня = fill (opacity 0.75, близкий
// зум) поверх фона #f4f5f7 (0.25). Зум страны — точные стопы
// RAMP_RGB (PB-19, пункт 4: fill непрозрачен).
const BLEND19 = {
  c0: [195, 223, 182],
  c1: [223, 234, 167],
  c2: [236, 187, 142],
  c3: [224, 121, 144],
} as const

// PB-19 (пункт 3) + PB-20 (пункт 2): граница регионов —
// нейтрально-серый #757575 width 3.
const REGION_BORDER_RGB: [number, number, number] = [117, 117, 117]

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

const lum = ([r, g, b]: readonly number[]): number => (r + g + b) / 3

interface Fixture {
  map: Record<string, unknown>
  muniGj: { type: string; features: Array<{ type: string; properties: { id: number }; geometry: unknown }> }
  regionGj: { type: string; features: Array<{ type: string; properties: { id: number }; geometry: unknown }> }
}

const REGION_IDS = [101, 102, 103, 104, 105]

// Региональные полосы (зум страны): как PB-18 — 5 регионов по 0.5°
// широты; значения PB-19: ppsm_med_minor (медиана) ОТЛИЧАЕТСЯ от
// ppsm_minor (взвешенное среднее): 101 — завышенное среднее (выброс
// дорогих объектов) при низкой медиане; 102 — наоборот (ядро).
const REGIONS = [
  { id: 101, y0: 50.55, y1: 51.05 },
  { id: 102, y0: 50.05, y1: 50.55 },
  { id: 103, y0: 49.55, y1: 50.05 },
  { id: 104, y0: 49.05, y1: 49.55 },
  { id: 105, y0: 48.55, y1: 49.05 },
]
// Municipal-полосы (близкий зум): геометрия PB-17/18 (lng 14–14.8).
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
// Региональные ряды PB-19: медиана vs взвешенное среднее расходится.
// vals(med) = 100k/250k/400k/900k → top 900k (102) C3, nearTop 675k:
// 400k (103) не дотягивает → C1 (PB-24), p25 212.5k → 101 (250k) C1,
// 105 (100k) C0, 104 nodata C0.
// Если фронт возьмёт ppsm_minor: vals 100k/200k/300k/900k → 101 стал
// бы C3 — PB19-1 это ловит.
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

function mockPB19(page: Page, fx: Fixture, meta: typeof META) {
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
  mockPB19(page, FX, meta)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

test.describe('PB-19 choropleth — сжатое ядро + мягкая палитра + обводки + подписи', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  // Скриншот canvas со спрятанным chrome (прецедент PB17-1/PB-18).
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

  // Пункт 1: ядро сжато и считается по МЕДИАНЕ: топ-регион (102) —
  // C3; регион с завышенным взвешенным средним (101, ppsm_minor 900k)
  // но медианой 250k — C1, НЕ ядро; второй максимум (103, медиана
  // 400k, ratio 0.44 < 0.75) — C1 (PB-24: orange только near-top);
  // nodata (104) — C0. Зум страны — fill непрозрачен → точные стопы.
  test('PB19-1: ядро сжато — C3 только топ-регион (медиана, не среднее)', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META)
    const shot = await canvasShot(page)
    // y 120/300/450/600 — вдали от подписей городов и региональных
    // границ (75/216/357/498/639).
    const bands: Array<[number, readonly number[], string]> = [
      [120, RAMP_RGB[1], 'регион 101 (среднее 900k, медиана 250k) — C1, НЕ ядро'],
      [300, RAMP_RGB[3], 'регион 102 (медиана 900k = top) — C3 ядро'],
      [450, RAMP_RGB[1], 'регион 103 (медиана 400k = second, ratio 0.44) — C1 (PB-24)'],
      [600, RAMP_RGB[0], 'регион 104 (count=0) — C0 nodata'],
    ]
    for (const [y, want, label] of bands) {
      const s = shot.px(195, y)
      expect(near(s, want, 8), `сэмпл y=${y}: ${label}`).toBe(true)
      expect(near(shot.px(100, y), want, 2), `y=${y}: flat-цвет (x=100)`).toBe(true)
      expect(near(shot.px(300, y), want, 2), `y=${y}: flat-цвет (x=300)`).toBe(true)
    }
    // Ядро НЕ растянуто: соседний блок (103, PB-24 — C1) отличается от C3.
    expect(near(shot.px(195, 450), RAMP_RGB[3], 8), 'блок 103 НЕ красный (ядро сжато)').toBe(false)
  })

  // Пункт 2: палитра мягкая — C0/C1 светлые пастели (luminance >
  // 160, sat > 0.3 — не серые), ядро C3 — затемнённое тёплое пятно
  // (luminance < 160): пастельная зелёно-жёлтая доминанта + красное
  // ядро (эталон Valuo).
  test('PB19-2: палитра мягкая — светлые C0/C1 + затемнённое ядро C3', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META)
    const shot = await canvasShot(page)
    const s0 = shot.px(100, 600) // C0 nodata
    const s1 = shot.px(100, 120) // C1
    const s3 = shot.px(195, 300) // C3 ядро
    expect(lum(s0), `C0 светлый пастель (lum ${lum(s0).toFixed(0)} > 160)`).toBeGreaterThan(160)
    expect(hslS(s0), 'C0 не серая (sat > 0.3)').toBeGreaterThan(0.3)
    expect(lum(s1), `C1 светлый пастель (lum ${lum(s1).toFixed(0)} > 160)`).toBeGreaterThan(160)
    expect(hslS(s1), 'C1 не серая (sat > 0.3)').toBeGreaterThan(0.3)
    expect(lum(s3), `ядро C3 затемнённое (lum ${lum(s3).toFixed(0)} < 160)`).toBeLessThan(160)
    expect(hslS(s3), 'ядро C3 тёплое насыщенное (sat > 0.4)').toBeGreaterThan(0.4)
  })

  // Пункт 3: обводки регионов толстые серые — граница региона
  // 50.55 (→ CSS y ≈ 216) даёт кластер #757575 (width 3) ≥2 CSS-рядов,
  // точный стоп на границе.
  test('PB19-3: обводки регионов толстые серые (#757575 width 3)', async ({ page }, testInfo) => {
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
    expect(rows, 'кластер серой границы (width 3 → ≥2 ряда)').toBeGreaterThanOrEqual(1)
    let thickness = 0
    for (let y = 208; y <= 224; y++) {
      if (near(shot.px(195, y), REGION_BORDER_RGB, 2)) thickness++
    }
    expect(thickness, 'толщина контура ≥2 CSS-ряда (Valuo: толстые)').toBeGreaterThanOrEqual(2)
  })

  // Пункт 4: подписи — «Česko» виден на зуме страны и скрыт на
  // городском; расширенный набор городов (Děčín, Znojmo) подписан;
  // под fill нет сторонних глифов: сэмпл в якоре basemap-подписи
  // (Mělník ≈ x99 y273 при z7) = точный цвет fill (fill непрозрачен —
  // дубли basemap+DOM структурно устранены; live-проверка дублей —
  // vision по снимку в отчёте).
  test('PB19-4: подписи — «Česko» и города на зуме страны, скрыты на городском', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META)
    await expect(page.getByText('Česko', { exact: true })).toBeVisible({ timeout: 10_000 })
    // Состав — города в кадре 390×844 при z7/center [15.0,49.82]:
    // updateCountryUI отбрасывает проекции вне viewport (Brno/Karviná
    // правее кадра); новые PB-19 города — Znojmo/Děčín.
    for (const name of ['Praha', 'Liberec', 'Hradec Králové', 'Znojmo', 'Děčín']) {
      await expect(page.getByText(name, { exact: true })).toBeVisible({ timeout: 10_000 })
    }
    const shot = await canvasShot(page)
    const anchor = shot.px(99, 273)
    expect(near(anchor, RAMP_RGB[3], 4), 'под fill нет сторонних глифов (якорь basemap-подписи = точный fill)').toBe(true)
    // Близкий зум: подписи страны скрыты.
    await openMap(page, testInfo, META11)
    await expect(page.getByText('Česko', { exact: true })).toBeHidden({ timeout: 10_000 })
    await expect(page.getByText('Praha', { exact: true })).toBeHidden({ timeout: 10_000 })
  })

  // Пункт 5: близкий зум сохранён — municipal-полосы = blend 0.75
  // новой палитры; уровень регионов скрыт; непрозрачность близкого
  // зума не сломана (пиксель ≠ точный стоп рампы).
  test('PB19-5: близкий зум — municipal сохранён (blend 0.75), регионы скрыты', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META11)
    const shot = await canvasShot(page)
    expect(near(shot.px(195, 169), BLEND19.c3, 8), 'полоса 1 (high) — C3').toBe(true)
    expect(near(shot.px(195, 338), BLEND19.c2, 8), 'полоса 2 — C2').toBe(true)
    expect(near(shot.px(195, 506), BLEND19.c1, 8), 'полоса 3 — C1').toBe(true)
    expect(near(shot.px(195, 674), BLEND19.c0, 8), 'полоса 4 (count=0) — C0 nodata').toBe(true)
    // Полупрозрачность близкого зума (0.75) сохранена: пиксель НЕ
    // равен точному стопу (blend ≠ exact).
    expect(near(shot.px(195, 169), RAMP_RGB[3], 8), 'близкий зум — fill НЕ непрозрачен (0.75 сохранён)').toBe(false)
  })
})