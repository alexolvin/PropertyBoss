// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-09
// PB-6 — приёмочные тесты фазы 2 (структурное выравнивание с Valuo):
// 1. ценовой choropleth полигонов (квантильная шкала green→yellow→orange→red)
//    — проверка ПИКСЕЛЯМИ canvas-скриншота (WebGL не читается из DOM);
// 2. full-bleed: холст на весь вьюпорт, chrome плавает над картой, вкладки
//    — полупрозрачный плавающий оверлей и доступны;
// 3. поиск inline в панели шапки + сегмент-pill Koupě/Pronájem (PB task1
//    §1: сегмент переехал из шапки в диалог фильтров — пункт 3 ниже);
// 4. легенда: градиентная pill — главный элемент, KPI/%-легенда приглушены,
//    данные сохранены.
// Локаль закреплена ru (как в pb1.spec.ts): текст KPI утверждается точно.
import { test, expect, type Page } from '@playwright/test'
import zlib from 'node:zlib'
import fs from 'node:fs'
import path from 'node:path'

if (!fs.existsSync(path.join(process.cwd(), 'playwright.config.ts'))) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

function pinRu(page: Page) {
  page.addInitScript(() => localStorage.setItem('pb.locale', 'ru'))
}

// PB-10 (пункт 2): нижняя панель opt-in — включаем чекбоксом «Panel
// seznamu» в поповере «Vrstvy» перед сценариями со шторкой.
async function enableSheet(page: Page) {
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.locator('.map-layers').getByLabel('Panel seznamu').check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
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

// Choropleth-фикстура: 4 зоны с ценами за м² по одной квартильной шкале
// (PB-15 пункт 3: границы b25/b50/b75 квартили СГЛАЖЕННЫХ ppsm_smooth;
// PB-16: непрерывный interpolate по этим границам — порядок цен
// 900000→100000 сглаживанием сохраняется, цвет полосы лежит где-то
// в рампе C0..C3). Полигоны — четыре широтные полосы
// вокруг центра
// (14.4, 50.05, z11): на 390×844 каждая полоса покрывает свою четверть
// экрана, сэмплы пикселей берутся вcentre полос (см. PB6-1).
// PB-14 (пункт 1): neutral-враппер ОТМЕНЁН — каждая зона с count≥1
// красится градиентом; counts ≥ N больше не требуются (zone_color_min_n
// в API сохранён additive — код choropleth его не читает).
const AREAS = [
  { zone_id: 1, count: 35, mixed: false, dev_class: 'far_above', ppsm_minor: 900000 },
  { zone_id: 2, count: 45, mixed: false, dev_class: 'above', ppsm_minor: 400000 },
  { zone_id: 3, count: 55, mixed: false, dev_class: 'near', ppsm_minor: 200000 },
  { zone_id: 4, count: 65, mixed: false, dev_class: 'below', ppsm_minor: 100000 },
]
const MAP = {
  mode: 'cells',
  total: 26,
  points: [],
  cells: [],
  areas: AREAS,
  // PB-13 (пункт 1): choropleth читает districts (municipality-
  // агрегат); та же фикстура зон — градиентные полосы (PB-14: каждая
  // зона с count≥1 крашется, muted-порога нет).
  districts: AREAS,
  // PB-12 (пункт 1): regions в API сохранены (additive); choropleth
  // их не читает — фикстура для полноты ответа.
  regions: AREAS,
  ppsm_stats: {
    n: 120,
    avg_minor: 152000,
    median_minor: 140000,
    min_minor: 95000,
    max_minor: 260000,
    currency: 'CZK',
  },
}

// Широтные полосы [yMin, yMax] в градусах; lng — во всю ширину выборки.
// Границы подобраны ЭМПИРИЧЕСКИ (scan-замер отрисованного canvas):
// масштаб ≈ 5000 CSS px/deg lat, центр вьюпорта (195,422) = 50.05;
// сэмплы y 169/338/506/674 → широты 50.1006/50.0668/50.0332/49.9996 —
// середины полос red/orange/yellow/green с запасом ≥ 78 px до границ.
const BANDS: Array<{ id: number; y0: number; y1: number }> = [
  { id: 1, y0: 50.085, y1: 50.13 }, // red
  { id: 2, y0: 50.05, y1: 50.085 }, // orange
  { id: 3, y0: 50.015, y1: 50.05 }, // yellow
  { id: 4, y0: 49.95, y1: 50.015 }, // green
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

function mockPB6(page: Page) {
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
    if (p.endsWith('/api/objects/map')) return json(MAP)
    // PB-30: nationwide-эндпоинт pill — endpoints из фикстуры (min/max
    // как квантили; в ppsm_stats этой фикстуры квантов нет).
    if (p.endsWith('/api/objects/map/stats')) {
      const st = MAP.ppsm_stats
      return json({ n: st.n, p02_minor: st.min_minor, p98_minor: st.max_minor, currency: st.currency })
    }
    if (p.includes('/api/zones/geojson')) return json(ZONES_GJ)
    return route.fulfill({ status: 404, body: 'no' })
  })
}

// --- Минимальный декодер PNG (скриншот Playwright — RGBA 8-bit, без
// интерлейса): WebGL-canvas не читается из DOM, цвет полигонов проверяется
// пикселями. Unfilter — пять типов строк PNG (spec 4.6.2.2).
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

// Ожидаемый цвет = fill (0.5, CHORO_FILL_OPACITY — PB-57 пункт 3:
// карта читаема под оверлеями) поверх фона стиля #f4f5f7 (0.5).
// PB task1 §2: рампа CHORO_COLORS — палитра Valuo
// green→yellow-green→yellow→orange→true-red:
// C0 #52b374, C1 #87d92f, C2 #d1ff00, C3 #ffd500, C4 #ff3300.
// Значения = точный blend municipal-уровня (fill-opacity 0.5 поверх
// #f4f5f7) — те же константы, что BLEND19 в pb19.spec.ts (гейт PB19-5).
const BLEND = {
  c0: [163, 212, 182],
  c1: [190, 231, 147],
  c2: [227, 250, 124],
  c3: [250, 229, 124],
  c4: [250, 148, 124],
} as const
// PB-17: step по квантильным корзинам — пиксель полосы = точный стоп
// рампы (blend); инвариант hull сохранён как страховка.
const RAMP_BLENDS: Array<readonly number[]> = [
  BLEND.c0,
  BLEND.c1,
  BLEND.c2,
  BLEND.c3,
  BLEND.c4,
]
function inRampHull(s: readonly number[], tol = 28): boolean {
  return RAMP_BLENDS.some((w) => near(s, w, tol))
}
const near = (got: readonly number[], want: readonly number[], tol = 8): boolean =>
  want.every((w, i) => Math.abs(got[i] - w) <= tol)

test.beforeEach(async ({ page }) => {
  pinRu(page)
  mockPB6(page)
})

// --- Пункт 1: choropleth — полигоны окрашены по цене за м².
// Вьюпорт закреплён 390×844: геометрия полос (широта 2268 px/deg на z11,
// центр 50.05) даёт четыре полосы в кадре; сэмплы — device-пиксели (dsf 2).
test.describe('choropleth', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('PB6-1: полигоны окрашены квантильной шкалой; клик по зоне — боковая панель', async ({ page }) => {
    await page.goto('/')
    await page.waitForSelector('.map-canvas', { timeout: 20_000 })
    // Ждём полигоны (geojson зон + пересчёт границ) и рендер WebGL.
    await page.waitForTimeout(2000)
    // Chrome прячем ТОЛЬКО в этом тесте: скриншот canvas не должен ловить
    // плавающие панели (иначе цвет сэмпла — blended chrome, не полигон).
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
    expect(img.width).toBe(Math.round(box!.width * 2))
    expect(img.height).toBe(Math.round(box!.height * 2))
    // Сэмплы — центр каждой широтной полосы (CSS y 169/338/506/674 → ×2).
    // PB-17: step — цвета полос = точные стопы рампы; инварианты:
    // не basemap + hull рампы (≤28 от ближайшего стопа).
    const x = Math.round(box!.width) // device-pixel центр по X
    for (const [name, y] of [
      ['северная', 338],
      ['вторая', 676],
      ['третья', 1012],
      ['южная', 1348],
    ] as const) {
      const s = img.px(x, y)
      expect(near(s, [244, 245, 247], 8), `полоса ${name} НЕ голый basemap`).toBe(false)
      expect(inRampHull(s), `полоса ${name} в hull рампы`).toBe(true)
    }
    // Количество объектов не потеряно: клик по полигону — боковая панель
    // зоны (PB-58: полноэкранного перехода #/zones/{id} нет; карта
    // остаётся видимой над панелью).
    await page.mouse.click(195, 674)
    await expect(page.locator('.map-sidebar')).toBeVisible({ timeout: 10_000 })
    await expect(page).toHaveURL(/zone=4/)
    await expect(page).not.toHaveURL(/#\/zones\//)
  })
})

// --- Пункт 2: full-bleed — холст на весь вьюпорт, вкладки — плавающий
// полупрозрачный оверлей над картой (на всех 12 проектах).
test('PB6-2: карта full-bleed, chrome — оверлей, вкладки плавающие и доступные', async ({ page }) => {
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  // PB-9 (пункт 2): на карте нижняя панель opt-in (Valuo вкладок не
  // имеет) — включаем чекбоксом «Panely sekcí» в поповере «Vrstvy».
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.getByLabel('Panely sekcí').check()
  const vp = page.viewportSize()!
  const root = await page.locator('.map-page').boundingBox()
  expect(root!.height).toBe(vp.height)
  const canvas = await page.locator('.map-canvas').boundingBox()
  expect(canvas!.width).toBe(vp.width)
  expect(canvas!.height).toBeGreaterThanOrEqual(vp.height - 2)
  // Вертикальной прокрутки вьюпорта нет (root — ровно 100dvh, overflow-hidden).
  const overflow = await page.evaluate(
    () => (document.scrollingElement?.scrollHeight ?? 0) - innerHeight,
  )
  expect(overflow).toBeLessThanOrEqual(2)
  // Вкладки — фиксированный полупрозрачный оверлей, inset (не полоса во
  // всю ширину), поверх холста.
  const tab = page.locator('.tabbar')
  expect(await tab.evaluate((el) => getComputedStyle(el).position)).toBe('fixed')
  const alpha = await tab.evaluate((el) => {
    // Chromium отдаёт и legacy 'rgba(r,g,b,a)', и modern 'rgb(r g b / a)'.
    const nums = getComputedStyle(el).backgroundColor.match(/[\d.]+/g)
    return nums && nums.length >= 4 ? Number(nums[3]) : 1
  })
  expect(alpha).toBeGreaterThan(0)
  expect(alpha).toBeLessThan(1)
  const tabBox = await tab.boundingBox()
  expect(tabBox!.width).toBeLessThan(vp.width)
  expect(tabBox!.y).toBeGreaterThan(canvas!.y)
  expect(tabBox!.y + tabBox!.height).toBeLessThanOrEqual(vp.height + 1)
  // Вкладки кликабельны: переход в «Объекты» и обратно на карту.
  await page.locator('.tabbar a[href="#/list"]').click()
  await expect(page).toHaveURL(/#\/list/, { timeout: 10_000 })
  await page.locator('.tabbar a[href="#/"]').click()
  await expect(page).toHaveURL(/#\//, { timeout: 10_000 })
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
})

// --- Пункт 2 (приёмка 320px): табы/шторка/контролы доступны на 320×568.
test.describe('узкие ширины', () => {
  test.use({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true })

  test('PB6-3: 320×568 — все четыре вкладки и шторка работают', async ({ page }) => {
    await page.goto('/')
    await page.waitForSelector('.map-canvas', { timeout: 20_000 })
    // PB-9 (пункт 2): панель разделов на карте opt-in — включаем.
    await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
    await page.getByLabel('Panely sekcí').check()
    for (const href of ['#/list', '#/models', '#/settings']) {
      await page.locator(`.tabbar a[href="${href}"]`).click()
      await expect(page).toHaveURL(new RegExp(href.replace('/', '\\/')), { timeout: 10_000 })
    }
    await page.locator('.tabbar a[href="#/"]').click()
    await page.waitForSelector('.map-canvas', { timeout: 20_000 })
    // Шторка доступна: тап по ручке меняет положение.
    // PB-10 (пункт 2): шторка opt-in — включаем (после навигации: состояние
    // sheetOn — локальное состояние MapPage, переживает только монтирование).
    await enableSheet(page)
    const sheet = page.locator('.map-sheet')
    const before = (await sheet.getAttribute('class')) ?? ''
    await page.locator('.sheet-handle').click()
    await page.waitForTimeout(500)
    const after = (await sheet.getAttribute('class')) ?? ''
    expect(after).not.toBe(before)
  })
})

// --- Пункт 3: поиск inline в панели шапки и работает (автодополнение).
test('PB6-4: поиск inline в панели шапки, автодополнение живо', async ({ page }) => {
  await page.goto('/')
  await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
  const search = page.locator('.map-header-panel .map-search')
  await expect(search).toHaveCount(1)
  const input = search.locator('input')
  await expect(input).toHaveAttribute('role', 'combobox')
  await input.fill('Praha')
  const list = page.locator('#pb-ac-list')
  await expect(list).toBeVisible({ timeout: 10_000 })
  await expect(list.locator('[role="option"]')).toHaveCount(2)
})

// --- Пункт 3: сегмент-pill Koupě/Pronájem (aria-pressed + URL deal_type).
// PB task1 §1: сегмент переехал из шапки в диалог фильтров — открывается
// кнопкой Filtrovat, утверждения внутри диалога.
test('PB6-5: сегмент-pill в диалоге: активное состояние и deal_type в URL', async ({ page }) => {
  await page.goto('/')
  await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg).toBeVisible()
  const rent = dlg.getByRole('button', { name: 'Pronájem', exact: true })
  const sale = dlg.getByRole('button', { name: 'Koupě', exact: true })
  await expect(rent).toHaveAttribute('aria-pressed', 'false')
  await rent.click()
  await expect(rent).toHaveAttribute('aria-pressed', 'true')
  await expect(sale).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(async () => decodeURIComponent((await page.evaluate(() => location.hash)).toString()), {
    timeout: 10_000,
  }).toContain('deal_type=rent')
  // Тап по активному сегменту — сброс (второе репрезентирование фильтра).
  await rent.click()
  await expect(rent).toHaveAttribute('aria-pressed', 'false')
  await expect
    .poll(async () => decodeURIComponent((await page.evaluate(() => location.hash)).toString()), {
      timeout: 10_000,
    })
    .not.toContain('deal_type')
})

// --- Пункт 4: легенда — pill главная, KPI/%-легенда приглушены, данные
// KPI сохранены полностью.
test('PB6-6: градиентная pill — главная легенда; KPI приглушён, но данные на месте', async ({ page }) => {
  await page.goto('/')
  await page.waitForSelector('.map-page', { timeout: 20_000 })
  const pill = page.locator('.map-grad-pill')
  // PB-9 (пункт 2): KPI-полоса — opt-in (Valuo статистики не имеет);
  // включаем чекбоксом и закрываем поповер (ниже он открывается
  // заново для легенды отклонений).
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.getByLabel('Panel statistik').check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await expect(pill).toBeVisible({ timeout: 10_000 })
  await expect(pill.locator('.map-grad')).toBeVisible()
  expect(await pill.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
  const kpi = page.locator('.map-kpi')
  await expect(kpi).toBeVisible()
  expect(await kpi.evaluate((el) => getComputedStyle(el).opacity)).toBe('0.8')
  const kpiTxt = (await kpi.textContent()) ?? ''
  // PB-10 (пункт 1): подписи KPI — чешская лексика Valuo вне локали
  // (prům./medián/rozpětí), как в остальном chrome карты.
  expect(kpiTxt).toContain('prům.')
  expect(kpiTxt).toContain('medián')
  expect(kpiTxt).toContain('rozpětí')
  expect(kpiTxt).toContain('n=120')
  // PB-8 (пункт 2): легенда отклонений скрыта по умолчанию (опциональный
  // слой) — включаем чекбоксом в поповере «Слои» и утверждаем приглушение.
  const legend = page.locator('.map-legend')
  await expect(legend).toHaveCount(0)
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.getByLabel('Legenda odchylek').check()
  await expect(legend).toBeVisible()
  expect(await legend.evaluate((el) => getComputedStyle(el).opacity)).toBe('0.8')
})