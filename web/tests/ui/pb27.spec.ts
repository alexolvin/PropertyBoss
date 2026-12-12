// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-10
// PB-24 — приёмочные тесты palette-polish choropleth country
// (рычаг country 8→9), четыре пункта:
// 1. binning: красный зарезервирован за топ-регионом (C4), оранжевый —
//    за near-top (C3, ≥75% top-1); ранжированный second, далёкий от
//    top (ratio < 0.75), понижен в C1 (лайм; зафиксировано pb18-1/
//    pb19-1). Здесь зафиксирована ДРУГАЯ сторона правила: second с
//    ratio ≥ 0.75 по-прежнему получает C3 (оранжевый) — порог
//    относительный (квантилизация ранга), а не «вне top — всё лайм»;
// 2. подпись «Česko» — крупная чёрная жирная с белой обводкой
//    (.map-cesko): --foreground + 8-направленный halo --valuo-white,
//    text-2xl (24px) extrabold (800);
// 3. pill Koupě/Pronájem — активный сегмент белый highlight
//    (.map-deal-seg-active: --valuo-white + лёгкая тень), не bg-card
//    (PB task1 §1: сегмент переехал из шапки в диалог фильтров);
// 4. legend-градиент — палитра Valuo из 5 стопов на позициях
//    0/25/50/75/100%; цвета = CHORO_COLORS (pb15/pb16/pb24).
// Пиксельные проверки — canvas-скриншот + минимальный PNG-декодер
// (прецедент PB-6..PB-19); проекция эмпирическая (z7, центр
// [15.0, 49.82]: границы регионов → CSS y ≈ 75/216/357/498/639;
// сэмплы y 120/300/450/600).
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

// Зум страны (mock-meta): как PB-18/PB-19 — центр ЧР [15.0, 49.82], z7.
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

// Рампа PB task1 §2 — как CHORO_COLORS/CHORO_NODATA в MapPage:
// палитра Valuo green→yellow-green→yellow→orange→true-red (5 стопов).
const RAMP_RGB: Array<[number, number, number]> = [
  [82, 179, 116], // C0 #52b374 (зелёный; nodata)
  [135, 217, 47], // C1 #87d92f (лайм)
  [209, 255, 0], // C2 #d1ff00 (жёлто-жёлтый)
  [255, 213, 0], // C3 #ffd500 (жёлтый)
  [255, 51, 0], // C4 #ff3300 (истинно-красное ядро)
]

// Пиксель региона на зуме страны (default_zoom 7 ≤ CHORO_COUNTRY_ZOOM_MAX):
// fill-opacity 0.37 (Valuo, PB task1) поверх фона стиля #f4f5f7 (0.63) —
// те же blend-значения, что REG19 в pb19.spec.ts (гейт PB19-1).
const REG_RGB: Array<[number, number, number]> = [
  [184, 221, 199], // C0 nodata
  [204, 235, 173], // C1
  [231, 249, 156], // C2
  [248, 233, 156], // C3
  [248, 173, 156], // C4
]

// hex-токен → 'rgb(r, g, b)' (прецедент hexToRgb в pb13/pb14).
function hexToRgb(hex: string): string {
  const s = hex.trim().replace('#', '')
  const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s
  const n = parseInt(full, 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
}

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

interface Fixture {
  map: Record<string, unknown>
  muniGj: { type: string; features: Array<{ type: string; properties: { id: number }; geometry: unknown }> }
  regionGj: { type: string; features: Array<{ type: string; properties: { id: number }; geometry: unknown }> }
}

// Региональные полосы (зум страны): геометрия PB-18/PB-19 — 5 регионов
// по 0.5° широты. Значения PB-24: vals(med) = 100k/400k/700k/900k →
// top 900k (102) C4; nearTop 675k: 700k (103, ratio 0.78) — C3
// (контроль: near-top сохраняет orange); p25 325k: 400k (101,
// ratio 0.44) — C1 (понижение second); 105 (100k) — C0; 104 count=0 —
// nodata C0.
const REGIONS = [
  { id: 101, y0: 50.55, y1: 51.05 },
  { id: 102, y0: 50.05, y1: 50.55 },
  { id: 103, y0: 49.55, y1: 50.05 },
  { id: 104, y0: 49.05, y1: 49.55 },
  { id: 105, y0: 48.55, y1: 49.05 },
]
const REG_ROWS = [
  { zone_id: 101, count: 200, dev_class: 'above', mixed: false, ppsm_minor: 500000, ppsm_med_minor: 400000, avg_price_minor: 9000000 },
  { zone_id: 102, count: 400, dev_class: 'above', mixed: false, ppsm_minor: 800000, ppsm_med_minor: 900000, avg_price_minor: 9000000 },
  { zone_id: 103, count: 5, dev_class: 'above', mixed: false, ppsm_minor: 600000, ppsm_med_minor: 700000, avg_price_minor: 9000000 },
  { zone_id: 104, count: 0, dev_class: null, mixed: false, ppsm_minor: null, ppsm_med_minor: null, avg_price_minor: null },
  { zone_id: 105, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 100000, ppsm_med_minor: 100000, avg_price_minor: 9000000 },
]
const REGION_IDS = REG_ROWS.map((r) => r.zone_id)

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

function mockPB27(page: Page, fx: Fixture) {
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
    if (p.endsWith('/api/meta')) return json(META)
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
    if (p.includes('/api/zones/geojson')) {
      const ids = u.searchParams.get('ids') ?? ''
      if (ids.split(',').some((s) => REGION_IDS.includes(Number(s)))) return json(fx.regionGj)
      return json(fx.muniGj)
    }
    return route.fulfill({ status: 404, body: 'no' })
  })
}

async function openMap(page: Page, testInfo: TestInfo): Promise<void> {
  pinLocale(page, testInfo)
  mockPB27(page, FX)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

test.describe('PB-24 choropleth country — binning near-top (пункт 1)', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  // Скриншот canvas со спрятанным chrome И DOM-подписями (прецедент
  // PB17-1/PB-18): подписи — оверлеи поверх canvas, PB27-1 меряет
  // только заливку регионов (pb20-3/PB27-2 проверяют подписи в DOM).
  async function canvasShot(page: Page): Promise<{
    px: (cssX: number, cssY: number) => [number, number, number]
  }> {
    await page.addStyleTag({
      content:
        '.map-header-panel,.map-kpi,.map-grad-pill,.map-legend,.map-sheet,.tabbar,.map-ctrl,.map-cesko,.map-city-label{display:none!important}',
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

  test('PB27-1: binning — C3 только near-top; second ratio < 0.75 понижен в C1', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    const shot = await canvasShot(page)
    // vals(med) = 100k/400k/700k/900k: top 900k, nearTop 675k,
    // p60 640k, p25 325k. y 120/300/450/600 — полосы 101/102/103/104
    // (вдали от границ регионов 75/216/357/498/639).
    // Пиксели = REG_RGB (региональный fill-opacity 0.37), не чистые
    // стопы RAMP_RGB: на зуме страны fill полупрозрачен (Valuo).
    const bands: Array<[number, readonly number[], string]> = [
      [120, REG_RGB[1], 'регион 101 (400k, ratio 0.44) — C1'],
      [300, REG_RGB[4], 'регион 102 (900k = top) — C4'],
      [450, REG_RGB[3], 'регион 103 (700k, ratio 0.78 ≥ 0.75) — C3'],
      [600, REG_RGB[0], 'регион 104 (count=0) — C0 nodata'],
    ]
    for (const [y, want, label] of bands) {
      const s = shot.px(195, y)
      expect(near(s, want, 8), `сэмпл y=${y}: ${label}`).toBe(true)
      expect(near(shot.px(100, y), want, 2), `y=${y}: flat-цвет (x=100)`).toBe(true)
      expect(near(shot.px(300, y), want, 2), `y=${y}: flat-цвет (x=300)`).toBe(true)
    }
  })
})

// Пункт 2: «Česko» — крупная чёрная жирная подпись с белой обводкой.
test('PB27-2: «Česko» — text-2xl extrabold, foreground + белый halo', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  await page.setViewportSize({ width: 1440, height: 900 })
  mockPB27(page, FX)
  await page.goto('/')
  const cesko = page.getByText('Česko', { exact: true })
  await expect(cesko).toBeVisible({ timeout: 20_000 })
  await expect(cesko).toHaveClass(/map-cesko/)
  const tokens = await page.evaluate(() => ({
    foreground: getComputedStyle(document.documentElement).getPropertyValue('--foreground').trim(),
  }))
  const st = await cesko.evaluate((el) => {
    const cs = getComputedStyle(el)
    return {
      weight: Number(cs.fontWeight),
      size: parseFloat(cs.fontSize),
      color: cs.color,
      shadow: cs.textShadow,
    }
  })
  expect(st.weight, '«Česko» — extrabold (800)').toBe(800)
  expect(st.size, '«Česko» — text-2xl (24px)').toBe(24)
  expect(st.color, 'цвет = --foreground (theme-aware чёрный)').toBe(hexToRgb(tokens.foreground))
  expect(st.shadow, 'обводка присутствует (не none)').not.toBe('none')
  const halo = st.shadow.match(/255,\s*255,\s*255/g) ?? []
  expect(halo.length, 'белый halo 8-направленный (--valuo-white)').toBe(8)
})

// Пункт 3: pill Koupě/Pronájem — активный сегмент белый highlight.
// PB task1 §1: сегмент переехал из шапки в диалог фильтров —
// открываем «Filtrovat» и меряем сегмент внутри диалога.
test('PB27-3: pill — активный сегмент белый highlight (--valuo-white + тень)', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB27(page, FX)
  await page.goto('/')
  await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible({ timeout: 10_000 })
  const tokens = await page.evaluate(() => ({
    valuoWhite: getComputedStyle(document.documentElement).getPropertyValue('--valuo-white').trim(),
  }))
  const rent = dialog.getByRole('button', { name: 'Pronájem', exact: true })
  const sale = dialog.getByRole('button', { name: 'Koupě', exact: true })
  await rent.click()
  await expect(rent).toHaveAttribute('aria-pressed', 'true')
  expect(await rent.evaluate((el) => el.classList.contains('map-deal-seg-active'))).toBe(true)
  expect(await rent.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    hexToRgb(tokens.valuoWhite),
  )
  const shadow = await rent.evaluate((el) => getComputedStyle(el).boxShadow)
  expect(shadow, 'лёгкая тень highlight присутствует').not.toBe('none')
  expect(shadow).toContain('15, 40, 48')
  // Неактивный сегмент — без класса и прозрачный.
  expect(await sale.evaluate((el) => el.classList.contains('map-deal-seg-active'))).toBe(false)
  expect(await sale.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
})

// Пункт 4: legend-градиент — палитра Valuo из 5 стопов на позициях
// 0/25/50/75/100% (зелёный → жёлто-зелёный → жёлтый → оранжевый →
// истинно-красный), цвета = CHORO_COLORS.
test('PB27-4: legend-градиент — 5 стопов 0/25/50/75/100% (палитра Valuo)', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB27(page, FX)
  await page.goto('/')
  await page.waitForSelector('.map-grad', { timeout: 20_000 })
  const bg = await page.locator('.map-grad').evaluate((el) => getComputedStyle(el).backgroundImage)
  const stops = [...bg.matchAll(/(rgba?\([^)]+\))\s+([\d.]+)%/g)]
  expect(stops.length, `градиент должен иметь 5 стопов, получено ${stops.length} (${bg})`).toBe(5)
  const positions = stops.map((m) => Number(m[2]))
  expect(positions, 'позиции стопов 0/25/50/75/100 — рампа Valuo').toEqual([0, 25, 50, 75, 100])
  stops.forEach((m, i) => {
    const rgb = (m[1].match(/\d+/g) ?? []).map(Number)
    expect(near(rgb, RAMP_RGB[i], 0), `стопа ${i} legend-градиента = CHORO_COLORS`).toBe(true)
  })
})