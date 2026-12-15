// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-12
// PB-13 — приёмочные тесты трёх пунктов:
// 1. intermediate-гранулярность: choropleth читает `districts`
//    (municipality-агрегат); regions в API сохранён, но не источник.
//    PB-14 (пункт 1): полное покрытие — все зоны с count≥1 (включая
//    count < zone_color_min_n = 30) красятся ценовым step-выражением;
//    neutral-враппер (muted при count<N) ОТМЕНЁН;
// 2. белая шапка (Valuo, PB task1): панель НЕПРОЗРАЧНА — bg-card без
//    альфы и blur; пиксель в padding-зоне = сплошной card-токен
//    текущей темы (light #ffffff / dark #16191e); функционал шапки цел;
// 3. search «×» виден ВСЕГДА: при пустом input — disabled
//    (aria-disabled + cursor-default), при тексте — активная очистка.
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

// Districts-фикстура (PB-13 + PB-14): 4 зоны с разными ценами — шкала
// C0..C4 по СГЛАЖЕННЫМ ppsm_smooth (PB-15 пункт 3; PB task1 §2: 5-цветная
// палитра Valuo, step по квантилям b20/b40/b60/b80). Зона 2 —
// count 5 < N=30: PB-14 красит её градиентом (нейтрализации нет).
// regions — другие zone-id (11-14): доказательство, что choropleth
// читает districts, не regions.
const DISTRICTS = [
  { zone_id: 1, count: 400, dev_class: 'above', mixed: false, ppsm_minor: 900000, avg_price_minor: 9000000 },
  { zone_id: 2, count: 5, dev_class: 'above', mixed: false, ppsm_minor: 400000, avg_price_minor: 9000000 },
  { zone_id: 3, count: 200, dev_class: 'above', mixed: false, ppsm_minor: 200000, avg_price_minor: 9000000 },
  { zone_id: 4, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 100000, avg_price_minor: 9000000 },
]
const REGIONS = [
  { zone_id: 11, count: 405, dev_class: 'above', mixed: false, ppsm_minor: 900000, avg_price_minor: 9000000 },
  { zone_id: 12, count: 5, dev_class: 'above', mixed: false, ppsm_minor: 400000, avg_price_minor: 9000000 },
  { zone_id: 13, count: 200, dev_class: 'above', mixed: false, ppsm_minor: 200000, avg_price_minor: 9000000 },
  { zone_id: 14, count: 300, dev_class: 'above', mixed: false, ppsm_minor: 100000, avg_price_minor: 9000000 },
]

const MAP = {
  mode: 'points',
  total: 1,
  points: [],
  cells: [],
  areas: [],
  districts: DISTRICTS,
  regions: REGIONS,
  ppsm_stats: PPSM,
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

// Четыре широтные полосы вокруг центра (14.4, 50.05, z11) на 390×844
// (та же геометрия, что у PB-6): север→юг C4/C3/C2/C1. Границы —
// эмпирические скан-замеры PB-6: CSS y 169/338/506/674 — середины полос.
const BANDS = [
  { id: 1, y0: 50.085, y1: 50.13 },
  { id: 2, y0: 50.05, y1: 50.085 },
  { id: 3, y0: 50.015, y1: 50.05 },
  { id: 4, y0: 49.95, y1: 50.015 },
]
const ZONES_GJ = {
  type: 'FeatureCollection',
  features: BANDS.map((b) => ({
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

function mockPB13(page: Page) {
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
    if (p.endsWith('/api/objects/map')) return json(MAP)
    if (p.includes('/api/zones/geojson')) return json(ZONES_GJ)
    return route.fulfill({ status: 404, body: 'no' })
  })
}

// --- Минимальный декодер PNG (прецедент PB-6): WebGL-canvas не
// читается из DOM, цвет полигонов/панели проверяется пикселями.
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

const hexRGB = (hex: string): [number, number, number] => {
  // Компьютид-значение кастом-свойства может прийти шортхендом
  // (#fff — минифицированный CSS): раскрываем 3-символьный в 6.
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim())
  expect(m, `цвет должен быть hex, получено «${hex}»`).not.toBeNull()
  const s = m![1]
  const v = parseInt(s.length === 3 ? s.split('').map((c) => c + c).join('') : s, 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

// fill-opacity 0.5 (CHORO_FILL_OPACITY — PB-57 пункт 3) поверх фона
// стиля #f4f5f7 (прецедент PB-6 BLEND); PB task1 §2: рампа CHORO_COLORS
// — палитра Valuo green→yellow-green→yellow→orange→true-red:
// C0 #52b374, C1 #87d92f, C2 #d1ff00, C3 #ffd500, C4 #ff3300.
const BLEND13 = {
  c0: [163, 212, 182],
  c1: [190, 231, 147],
  c2: [227, 250, 124],
  c3: [250, 229, 124],
  c4: [250, 148, 124],
} as const

// PB-17: step по квантильным корзинам — пиксель полосы = точный стоп
// рампы (blend); инвариант hull сохранён как страховка.
const RAMP_BLENDS: Array<readonly number[]> = [
  BLEND13.c0,
  BLEND13.c1,
  BLEND13.c2,
  BLEND13.c3,
  BLEND13.c4,
]
function inRampHull(s: readonly number[], tol = 28): boolean {
  return RAMP_BLENDS.some((w) => near(s, w, tol))
}

// --- Пункт 1: choropleth читает districts; PB-14 — полное покрытие:
// все зоны с count≥1 красятся step-выражением (включая count<N);
// geojson идёт по district-id (regions 11-14 не запрашиваются).

test.describe('intermediate granularity', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('PB13-1: choropleth читает districts; полное покрытие — count<N тоже градиент (PB-14)', async ({ page }, testInfo) => {
    pinLocale(page, testInfo)
    mockPB13(page)
    const ids: number[] = []
    void page.route('**/api/zones/geojson*', (route) => {
      const raw = new URL(route.request().url()).searchParams.get('ids') ?? ''
      ids.push(...raw.split(',').filter(Boolean).map(Number))
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(ZONES_GJ),
      })
    })
    await page.goto('/')
    await page.waitForSelector('.map-canvas', { timeout: 20_000 })
    await page.waitForTimeout(2000)
    // Chrome прячем ТОЛЬКО в этом тесте (прецедент PB6-1): сэмплы —
    // чистый canvas, не blended chrome.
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
    const x = Math.floor(img.width / 2)
    // PB-14 (пункт 1): полное покрытие — все 4 зоны в градиенте
    // (zone2 count=5 < N=30 тоже крашется; neutral muted отсутствует).
    // PB-17: step — цвета полос = точные стопы рампы; инварианты:
    // не basemap + hull рампы (≤28 от ближайшего стопа).
    for (const [name, y] of [
      ['zone1', 169],
      ['zone2 count<N', 338],
      ['zone3', 506],
      ['zone4', 674],
    ] as const) {
      const s = img.px(x, Math.round(y * ry))
      expect(near(s, [244, 245, 247], 8), `заливка ${name} НЕ голый basemap`).toBe(false)
      expect(inRampHull(s), `заливка ${name} в hull рампы`).toBe(true)
    }
    // Geojson запрошен по district-id (1-4), не по region-id (11-14).
    expect([...ids].sort((a, b) => a - b)).toEqual([1, 2, 3, 4])
  })
})

// --- Пункт 2: белая шапка (Valuo) — панель НЕПРОЗРАЧНА: пиксель в
// padding-зоне = сплошной card; функционал цел.

test('PB13-2: белая шапка — панель непрозрачна (bg-card, без blur)', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB13(page)
  await page.goto('/')
  await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
  const header = page.locator('.map-header-panel')
  const styles = await header.evaluate((el) => {
    const cs = getComputedStyle(el)
    return {
      bg: cs.backgroundColor,
      blur: cs.backdropFilter || (cs as CSSStyleDeclaration & { webkitBackdropFilter?: string }).webkitBackdropFilter || '',
      card: getComputedStyle(document.documentElement).getPropertyValue('--card').trim(),
    }
  })
  // Панель непрозрачна в ЛЮБОЙ теме: фон = сплошной card-токен
  // (light #ffffff → rgb(255, 255, 255); dark #16191e → rgb(22, 25, 30)),
  // а не захардкоженный белый.
  const card = hexRGB(styles.card)
  const bgCh = (styles.bg.match(/\d+/g) ?? []).map(Number)
  expect(bgCh.length, `backgroundColor должен быть rgb-кортином, получено ${styles.bg}`).toBeGreaterThanOrEqual(3)
  expect(near(bgCh.slice(0, 3), card, 0), `backgroundColor должен быть сплошным card-токеном ${styles.card}, получено ${styles.bg}`).toBe(true)
  expect(styles.blur === '' || styles.blur === 'none').toBe(true)
  // Функциональность шапки сохранена (до пиксель-проверки: она прячет
  // панель через addStyleTag). Вордмарк — ≥md (на <md левая группа
  // свёрнута, PB-61 ось 1).
  const mq13 = await page.evaluate(() => window.matchMedia('(min-width: 768px)').matches)
  if (mq13) await expect(header.locator('text=propertyboss')).toBeVisible()
  await expect(header.locator('.map-search input')).toBeVisible()
  await expect(header.locator('.map-heart')).toBeVisible()
  await expect(header.getByRole('button', { name: 'Filtrovat', exact: true })).toBeVisible()
  // Пиксель в padding-зоне панели (px-3: x+6 CSS, вне детей) —
  // сплошной card (панель непрозрачна; card — токен светлой/тёмной темы).
  const hb = await header.boundingBox()
  expect(hb).not.toBeNull()
  const clip = { x: hb!.x, y: hb!.y, width: hb!.width, height: hb!.height }
  const shot = await page.screenshot({ clip })
  const img = decodePNG(Buffer.from(shot))
  const rx = img.width / hb!.width
  const ry = img.height / hb!.height
  const sx = Math.round(6 * rx)
  const sy = Math.round((hb!.height / 2) * ry)
  const sample = img.px(sx, sy)
  expect(near(sample, card, 2), `пиксель панели = сплошной card, получено ${sample}`).toBe(true)
})

// --- Пункт 3: «×» виден всегда — при пустом input disabled
// (aria-disabled + cursor-default), при тексте активен и очищает.

test('PB13-3: «×» виден всегда — disabled при пустом, активен при тексте', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB13(page)
  await page.goto('/')
  await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
  const search = page.locator('.map-header-panel .map-search')
  const clear = search.locator('.map-clear')
  const input = search.locator('input')
  // Пустой input: «×» видна, disabled (aria-disabled + cursor-default).
  await expect(clear).toBeVisible()
  await expect(clear).toHaveAttribute('aria-disabled', 'true')
  const cursorEmpty = await clear.evaluate((el) => getComputedStyle(el).cursor)
  expect(cursorEmpty).toBe('default')
  // Текст: «×» активна (aria-disabled false, cursor-pointer) и очищает.
  await input.fill('Praha 1')
  await expect(clear).toHaveAttribute('aria-disabled', 'false')
  const cursorText = await clear.evaluate((el) => getComputedStyle(el).cursor)
  expect(cursorText).toBe('pointer')
  await clear.click()
  await expect(input).toHaveValue('')
  // После очистки «×» остаётся видимой в disabled-состоянии.
  await expect(clear).toBeVisible()
  await expect(clear).toHaveAttribute('aria-disabled', 'true')
})