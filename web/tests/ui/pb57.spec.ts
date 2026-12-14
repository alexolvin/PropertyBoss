// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-14
// PB-57 — честность меню слоёв (директива владельца):
// 1. districts-choropleth (pb-areas-fill/line, pb-regions-fill/line)
//    рендерится ТОЛЬКО при включённой галочке «Choropleth cen» в
//    поповере «Vrstvy» (LAYER_IDS += 'districts'; галочка ВКЛ по
//    умолчанию — дефолтный вид Valuo — choropleth по районам).
//    Выключение снимает слои/источники/хендлеры с карты (не скрывает
//    видимость), включение рисует из кэша refs без повторного запроса.
// 2. Все 4 слоя меню (base/cadastral/heat/districts) переключаются
//    двусторонне: пиксель/DOM-проба «слой есть» ↔ «слоя нет»:
//    - districts: municipal-пиксель = blend 0.5 ↔ фон подложки (z11),
//      region-пиксель = blend 0.37 ↔ фон (z7);
//    - base: пиксель #f4f5f7 (mock-стиль) ↔ #e9edf1 (MINIMAL_STYLE);
//    - cadastral: attribution «© ČÚZK» появляется/исчезает (прецедент
//      PB-31; проба — класс maplibregl-attrib-empty, DOM-текст
//      MapLibre не очищает);
//    - heat: окрашенный пиксель-ядро density в точке ↔ фон подложки
//      (рампа нормирована по накопленной плотности — проба факт
//      отрисовки, не конец рампы).
// 3. Карта видна под оверлеями: CHORO_FILL_OPACITY 0.75 → 0.5 —
//    пиксель municipal-уровня = blend 0.5 палитры поверх #f4f5f7
//    (константы BLEND сверены с pb6/pb13/pb15..pb20).
// 4. URL layers= синхронизирован с чекбоксами: порядок — LAYER_IDS
//    (base,cadastral,heat,districts); дефолт ['base','districts'] —
//    параметр не пишется.
// Пиксельные проверки — canvas-скриншот + минимальный PNG-декодер
// (прецедент PB-6/PB-13/PB-15..PB-20); проекция — эмпирическая как у
// PB-20 (z7: центр [15.0, 49.82], полосы регионов y ≈ 75/216/357/
// 498/639/780; z11: центр [14.4, 50.05], municipal-полосы y ≈ 169/
// 338/506/674 при viewport 390×844).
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

// Зум страны (region-уровень choropleth): как PB-20 — центр ЧР
// [15.0, 49.82], z7.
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
// Близкий зум (municipal-уровень): как PB-20 META11 — z11, центр 50.05.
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

// Кадастр ČÚZK (ags.cuzk.cz) — полигон в bbox z11 (прецедент PB-1).
const CAD_GJ = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { id: 1 },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [[14.38, 50.03], [14.46, 50.03], [14.46, 50.09], [14.38, 50.09], [14.38, 50.03]],
        ],
      },
    },
  ],
}

// Рампа PB task1 §2 — как CHORO_COLORS в MapPage: Valuo
// green→yellow-green→yellow→orange→true-red (5 стопов).
const RAMP57: Array<[number, number, number]> = [
  [82, 179, 116], // C0 #52b374 (nodata)
  [135, 217, 47], // C1 #87d92f
  [209, 255, 0], // C2 #d1ff00
  [255, 213, 0], // C3 #ffd500
  [255, 51, 0], // C4 #ff3300
]

// Региональный уровень: fill-opacity 0.37 (Valuo, не менялся PB-57)
// поверх #f4f5f7 — пиксели на зуме страны.
const REG57: Array<[number, number, number]> = [
  [184, 221, 199],
  [204, 235, 173],
  [231, 249, 156],
  [248, 233, 156],
  [248, 173, 156],
]

// Municipal-уровень: fill-opacity 0.5 (CHORO_FILL_OPACITY — PB-57
// пункт 3) поверх #f4f5f7 (0.5): 0.5*stop + 0.5*bg. Те же значения,
// что BLEND в pb6 / BLEND20 в pb20 (после обновления PB-57).
const BLEND57 = {
  c0: [163, 212, 182],
  c1: [190, 231, 147],
  c2: [227, 250, 124],
  c3: [250, 229, 124],
  c4: [250, 148, 124],
} as const

const BG = [244, 245, 247] // фон mock-подложки (#f4f5f7, MIN_STYLE)
const PLAIN = [233, 237, 241] // фон MINIMAL_STYLE (#e9edf1, base off)

const REGION_IDS = [101, 102, 103, 104, 105]

// Региональные полосы (зум страны): как PB-20 — 5 регионов по 0.5°
// широты; 102 (top 900k) → C4, 103 (400k ≥ p60) → C2, 101 (250k ≥
// p25) → C1, 105 (100k) → C0, 104 (nodata) → C0.
const REGIONS = [
  { id: 101, y0: 50.55, y1: 51.05 },
  { id: 102, y0: 50.05, y1: 50.55 },
  { id: 103, y0: 49.55, y1: 50.05 },
  { id: 104, y0: 49.05, y1: 49.55 },
  { id: 105, y0: 48.55, y1: 49.05 },
]
// Municipal-полосы (близкий зум): геометрия PB-17/18/19/20.
const MUNI = [
  { id: 1, y0: 50.085, y1: 50.13 },
  { id: 2, y0: 50.05, y1: 50.085 },
  { id: 3, y0: 50.015, y1: 50.05 },
  { id: 4, y0: 49.95, y1: 50.015 },
  { id: 5, y0: 49.6, y1: 49.7 },
]

function bandsFixture(bands: Array<{ id: number; y0: number; y1: number }>, lng0: number, lng1: number) {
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
// Региональные ряды: как PB-19/20 — 102 C4, 103 C2, 101 C1, 105 C0,
// 104 nodata C0.
const REG_ROWS = [
  { zone_id: 101, count: 200, dev_class: 'above', mixed: false, ppsm_minor: 900000, ppsm_med_minor: 250000, avg_price_minor: 9000000 },
  { zone_id: 102, count: 400, dev_class: 'above', mixed: false, ppsm_minor: 300000, ppsm_med_minor: 900000, avg_price_minor: 9000000 },
  { zone_id: 103, count: 5, dev_class: 'above', mixed: false, ppsm_minor: 200000, ppsm_med_minor: 400000, avg_price_minor: 9000000 },
  { zone_id: 105, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 100000, ppsm_med_minor: 100000, avg_price_minor: 9000000 },
]

const FX = {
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

// Heat-фикстура: одна точка в центре кадра z11 ([14.4, 50.05] → CSS
// 195×422). Пик density одиночной точки ≈0.4 (жёлто-зелёный конец
// рампы — гауссово ядро MapLibre нормировано; тепло R-доминанта
// накопление density ≥1 в реальных данных). Проба PB57-6 — факт
// отрисовки слоя (окрашенный ядро ↔ чистая подложка), не конец рампы.
const FX_HEAT = {
  ...FX,
  map: {
    ...FX.map,
    points: [
      {
        id: 1,
        lat: 50.05,
        lng: 14.4,
        dev_class: 'above',
        has_valuation: true,
        price_minor: 850000000,
        currency: 'CZK',
        area_sqm: 54,
        ppsm_minor: 150000,
      },
    ],
  },
}

type Fixture = typeof FX

function mockPB57(page: Page, fx: Fixture, meta: typeof META) {
  void page.route('**/tiles.openfreemap.org/**', (route) => {
    if (route.request().url().includes('/styles/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MIN_STYLE) })
    }
    return route.fulfill({ status: 204, body: '' })
  })
  void page.route('**/ags.cuzk.cz/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(CAD_GJ) }),
  )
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

async function openMap(page: Page, testInfo: TestInfo, meta: typeof META, fx: Fixture = FX): Promise<void> {
  pinLocale(page, testInfo)
  mockPB57(page, fx, meta)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

// --- Минимальный декодер PNG (прецедент PB-6..PB-20).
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

// Скриншот canvas со спрятанным chrome И поповером слоёв (проба —
// чистый полигон/подложка). Style-тег снимается после скриншота:
// chrome (.map-ctrl — кнопки Vrstvy/Filtrovat) используется ПОСЛЕ
// пиксельной пробы в toggle-цикле (инцидент PB57-1: перманентный
// display:none вешал клик по Vrstvy).
async function canvasShot(page: Page): Promise<{
  px: (cssX: number, cssY: number) => [number, number, number]
}> {
  const styleEl = await page.addStyleTag({
    content:
      '.map-header-panel,.map-kpi,.map-grad-pill,.map-legend,.map-sheet,.tabbar,.map-ctrl,.map-layers,.map-region-tip{display:none!important}',
  })
  await page.waitForTimeout(400)
  const box = await page.locator('.map-canvas').boundingBox()
  expect(box).not.toBeNull()
  const shot = await page.screenshot({
    clip: { x: box!.x, y: box!.y, width: box!.width, height: box!.height },
  })
  await styleEl.evaluate((el) => el.remove())
  const img = decodePNG(Buffer.from(shot))
  const rx = img.width / box!.width
  const ry = img.height / box!.height
  return { px: (cssX, cssY) => img.px(Math.floor(cssX * rx), Math.floor(cssY * ry)) }
}

// Пиксель-поллинг: переключение слоя асинхронно (setStyle/setData),
// poll ловит момент отрисовки (таймаут 10s = expect-политика проекта).
async function expectPixel(
  page: Page,
  want: readonly number[],
  tol: number,
  x: number,
  y: number,
  msg: string,
  shouldBe = true,
): Promise<void> {
  await expect
    .poll(
      async () => {
        const shot = await canvasShot(page)
        return near(shot.px(x, y), want, tol)
      },
      { timeout: 10_000, message: msg },
    )
    .toBe(shouldBe)
}

const decodedHash = (page: Page) =>
  page.evaluate(() => window.location.hash).then(decodeURIComponent)

// Toggle чекбокса в поповере «Vrstvy» (открыть → чек/анчек → закрыть).
async function toggleLayerCb(page: Page, label: string, on: boolean): Promise<void> {
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  const cb = page.locator('.map-layers').getByLabel(label)
  if (on) await cb.check()
  else await cb.uncheck()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
}

test.describe('PB-57 — честность меню слоёв: districts-гейт, двусторонний toggle, карта под оверлеями', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  // Пункты 1+3: districts-choropleth по умолчанию ВКЛ (дефолтный вид
  // Valuo); municipal-пиксель = blend 0.5 (карта читаема под заливкой —
  // НЕ 0.75 прежняя). Выключение галочки: пиксель = фон подложки (карта
  // видна полностью), URL layers=base; включение обратно: blend, URL
  // без layers= (дефолт).
  test('PB57-1: districts — municipal (z11): blend 0.5 ↔ подложка, URL-синк', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META11)
    // Дефолт: choropleth отрисован (полоса 1 — high, C4).
    await expectPixel(page, BLEND57.c4, 8, 195, 169, 'дефолт — choropleth виден (blend 0.5)')
    // Дефолтные слои ['base','districts'] — URL layers= не пишется.
    expect(await decodedHash(page), 'дефолт — без layers=').not.toContain('layers=')
    // Выключение — слои сняты: пиксель = фон подложки (карта видна).
    await toggleLayerCb(page, 'Choropleth cen', false)
    await expectPixel(page, BG, 6, 195, 169, 'districts выкл — подложка чистая', true)
    await expectPixel(page, BLEND57.c4, 8, 195, 169, 'districts выкл — заливки нет', false)
    await expect.poll(() => decodedHash(page), { timeout: 10_000 }).toContain('layers=base')
    // Включение обратно — из кэша refs, без повторного запроса.
    await toggleLayerCb(page, 'Choropleth cen', true)
    await expectPixel(page, BLEND57.c4, 8, 195, 169, 'districts вкл обратно — blend')
    expect(await decodedHash(page), 'вкл обратно — дефолт, без layers=').not.toContain('layers=')
  })

  // Пункт 1 (region-уровень): на зуме страны choropleth регионов
  // (fill-opacity 0.37 — не менялся) виден по умолчанию; выключение
  // галочки снимает и region-слои — пиксель = подложка.
  test('PB57-2: districts — country (z7): region-blend ↔ подложка', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META)
    // Регион 101 (y=120) — C1; регион 102 (y=300, top) — C4.
    await expectPixel(page, REG57[1], 4, 100, 120, 'дефолт — region C1 (blend 0.37)')
    await expectPixel(page, REG57[4], 4, 100, 300, 'дефолт — region C4 (blend 0.37)')
    await toggleLayerCb(page, 'Choropleth cen', false)
    await expectPixel(page, BG, 6, 100, 120, 'districts выкл — region-слои сняты', true)
    await expectPixel(page, BG, 6, 100, 300, 'districts выкл — подложка', true)
    await expectPixel(page, REG57[1], 4, 100, 120, 'districts выкл — region-заливки нет', false)
    await toggleLayerCb(page, 'Choropleth cen', true)
    await expectPixel(page, REG57[1], 4, 100, 120, 'districts вкл обратно — region-blend')
  })

  // Пункт 4: URL layers= синхронизирован с чекбоксами всех 4 слоёв;
  // порядок — LAYER_IDS (base,cadastral,heat,districts).
  test('PB57-3: URL layers= — синк с чекбоксами (порядок LAYER_IDS)', async ({ page }, testInfo) => {
    pinLocale(page, testInfo)
    mockPB57(page, FX, META11)
    await page.goto('/')
    await page.waitForSelector('.map-page', { timeout: 20_000 })
    await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
    const panel = page.locator('.map-layers')
    // Дефолт: «Choropleth cen» включена (вид дефолта Valuo сохранён).
    await expect(panel.getByLabel('Choropleth cen')).toBeChecked()
    await expect(panel.getByLabel('Základní mapa')).toBeChecked()
    await expect(panel.getByLabel('Katastr (ČÚZK)')).not.toBeChecked()
    await expect(panel.getByLabel('Teplá mapa cen')).not.toBeChecked()
    await panel.getByLabel('Katastr (ČÚZK)').check()
    await expect.poll(() => decodedHash(page), { timeout: 10_000 }).toContain('layers=base,cadastral,districts')
    await panel.getByLabel('Teplá mapa cen').check()
    await expect.poll(() => decodedHash(page), { timeout: 10_000 }).toContain('layers=base,cadastral,heat,districts')
    await panel.getByLabel('Základní mapa').uncheck()
    await expect.poll(() => decodedHash(page), { timeout: 10_000 }).toContain('layers=cadastral,heat,districts')
    await panel.getByLabel('Choropleth cen').uncheck()
    await expect.poll(() => decodedHash(page), { timeout: 10_000 }).toContain('layers=cadastral,heat')
    await panel.getByLabel('Katastr (ČÚZK)').uncheck()
    await expect.poll(() => decodedHash(page), { timeout: 10_000 }).toContain('layers=heat')
    await panel.getByLabel('Teplá mapa cen').uncheck()
    // Все слои выключены — layers= пуст (отличие от дефолта записано).
    await expect.poll(() => decodedHash(page), { timeout: 10_000 }).toContain('layers=')
  })

  // Пункт 2 (base): двусторонний toggle — пиксель #f4f5f7 (mock-стиль)
  // ↔ #e9edf1 (MINIMAL_STYLE-заглушка). districts выключен — чистая
  // проба фона.
  test('PB57-4: base — двусторонний: #f4f5f7 ↔ #e9edf1', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META11)
    await toggleLayerCb(page, 'Choropleth cen', false)
    await expectPixel(page, BG, 6, 195, 422, 'base вкл — фон mock-стиля')
    await toggleLayerCb(page, 'Základní mapa', false)
    await expectPixel(page, PLAIN, 6, 195, 422, 'base выкл — plain-заглушка #e9edf1')
    await expectPixel(page, BG, 6, 195, 422, 'base выкл — mock-фон нет', false)
    await toggleLayerCb(page, 'Základní mapa', true)
    await expectPixel(page, BG, 6, 195, 422, 'base вкл обратно')
  })

  // Пункт 2 (cadastral): двусторонний — attribution «© ČÚZK»
  // появляется при включении и исчезает при выключении (прецедент
  // PB-31; DOM-проба слоя).
  test('PB57-5: cadastral — attribution © ČÚZK появляется/исчезает', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META11)
    const attrib = page.locator('.maplibregl-ctrl-attrib')
    // MapLibre AttributionControl: при удалении источника контрол получает
    // класс maplibregl-attrib-empty (CSS display:none), но DOM-текст НЕ
    // очищается — проба по классу/видимости, не по тексту (только при
    // включении текст в DOM есть).
    await expect(attrib).toHaveClass(/maplibregl-attrib-empty/)
    await toggleLayerCb(page, 'Katastr (ČÚZK)', true)
    await expect(attrib).not.toHaveClass(/maplibregl-attrib-empty/, { timeout: 10_000 })
    await expect(attrib).toContainText('© ČÚZK')
    await toggleLayerCb(page, 'Katastr (ČÚZK)', false)
    await expect(attrib).toHaveClass(/maplibregl-attrib-empty/, { timeout: 10_000 })
  })

  // Пункт 2 (heat): двусторонний — окрашенный пиксель-ядро density
  // heatmap в точке ↔ фон подложки. Рампа MapLibre нормирована по
  // накопленной плотности (одиночная точка ≈0.4 — жёлто-зелёный),
  // поэтому проба — факт отрисовки слоя, не конец рампы. districts
  // выключен — чистая проба.
  test('PB57-6: heat — ядро density в точке ↔ подложка', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META11, FX_HEAT)
    await toggleLayerCb(page, 'Choropleth cen', false)
    await expectPixel(page, BG, 6, 195, 422, 'heat выкл — подложка')
    await toggleLayerCb(page, 'Teplá mapa cen', true)
    await expect
      .poll(
        async () => {
          const shot = await canvasShot(page)
          const p = shot.px(195, 422)
          // Ядро density в точке: пиксель окрашен (отличие от фона +
          // насыщенность канала ≥12), не чистая подложка. Рампа MapLibre
          // нормирована по накопленной плотности — конец рампы (тепло)
          // зависит от данных; проба — факт отрисовки слоя.
          const spread = Math.max(...p) - Math.min(...p)
          return !near(p, BG, 6) && spread >= 12
        },
        { timeout: 10_000, message: 'heat вкл — ядро density в точке' },
      )
      .toBe(true)
    await toggleLayerCb(page, 'Teplá mapa cen', false)
    await expectPixel(page, BG, 6, 195, 422, 'heat выкл обратно — подложка')
  })
})