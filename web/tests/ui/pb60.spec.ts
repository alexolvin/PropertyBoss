// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-15
// PB-60 — batch B приёмка (реестр .a/reports/pb59_defects_register.md,
// D-06…D-10):
// D-06 — tap-таргеты ≥44 на mobile: строки подсказок поиска и кнопки
//   правого верха сайдбара зоны (fav/share/close); desktop — прежний вид;
// D-07 — hover/active-фидбек ROUND_CTRL ≥sm (bg-accent — единственный
//   hover-токен проекта) + клавиатурное focus-кольцо цело;
// D-08 — при открытой колонке объекта (≥xl) сайдбар зоны смещается
//   правее колонки (464px + 24px зазор) — оба видны, наложения нет;
// D-09 — hit-area пинов/чипов ≥44 на mobile (::before-extend): визуальная
//   геометрия не меняется (кольцо 40×40, чипы h=28);
// D-10 — layers-поповер ограничен ≤400px на ≥sm (на 1280 не ~1200px);
//   mobile — прежняя полная ширина (left-3/right-16).
// Мок-слой — прецедент PB-58 (перехват **/api/** и tiles; municipal-
// полигоны вокруг центра Праги; z16 — estimate-пины зон 11/12 + count-пин
// зоны 13 + per-object круг объекта 201; z14 — только заливка полигонов).
// Все гейт-проекты mobile (320/390/430 < sm) — desktop-половины D-07/D-08/
// D-10 задают вьюпорт явно внутри теста (прецедент PB58-3).
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

if (!fs.existsSync(path.join(process.cwd(), 'playwright.config.ts'))) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

const isRu = (testInfo: TestInfo) => testInfo.project.name.endsWith('-ru')
function pinLocale(page: Page, testInfo: TestInfo) {
  page.addInitScript((l) => localStorage.setItem('pb.locale', l), isRu(testInfo) ? 'ru' : 'en')
}

async function cssOf(page: Page, selector: string, prop: string): Promise<string> {
  return page
    .locator(selector)
    .first()
    .evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop)
}

const META16 = {
  currencies: [{ code: 'CZK', exponent: 2 }],
  countries: ['CZ'],
  market_currencies: { CZ: 'CZK' },
  deal_types: ['sale', 'rent'],
  fx_last_rate_date: null,
  map: {
    style_url: 'https://tiles.openfreemap.org/styles/positron',
    points_max: 500,
    default_lng: 14.43,
    default_lat: 50.08,
    default_zoom: 16,
    zone_color_min_n: 30,
  },
}

// z14 — municipal-заливка ещё видна (PB-29: CHORO_CITY_ZOOM_MAX = 14),
// пинов нет (ZONE_PIN_MIN_ZOOM = 15) — клик по fill-полигону (D-08).
const META14 = { ...META16, map: { ...META16.map, default_zoom: 14 } }

const GEO = {
  results: [{ display_name: 'Václavské náměstí, Praha', lat: 50.081, lng: 14.427, type: 'square' }],
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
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

// Зона 11/12 — estimate-пины (ppsm есть); зона 13 — count-пин (ppsm null,
// count > 0) — D-09 проверяет hit-area обоих семейств чипов.
const DISTS16 = [
  { zone_id: 11, count: 120, dev_class: 'above', mixed: false, ppsm_minor: 15000000, avg_price_minor: null },
  { zone_id: 12, count: 3, dev_class: 'near', mixed: false, ppsm_minor: 9000000, avg_price_minor: null },
  { zone_id: 13, count: 8, dev_class: null, mixed: false, ppsm_minor: null, avg_price_minor: null },
]

// Муниципальная геометрия: три маленьких полигона вокруг центра
// (прецедент PB-21/PB-26R/PB-58): центроид зоны 11 = (14.43, 50.081).
const MUNI16 = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { id: 11, name: 'Praha 5' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [14.425, 50.078],
          [14.435, 50.078],
          [14.435, 50.084],
          [14.425, 50.084],
          [14.425, 50.078],
        ]],
      },
    },
    {
      type: 'Feature',
      properties: { id: 12, name: 'Praha 6' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [14.425, 50.072],
          [14.435, 50.072],
          [14.435, 50.078],
          [14.425, 50.078],
          [14.425, 50.072],
        ]],
      },
    },
    {
      type: 'Feature',
      properties: { id: 13, name: 'Praha 1' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [14.425, 50.084],
          [14.435, 50.084],
          [14.435, 50.09],
          [14.425, 50.09],
          [14.425, 50.084],
        ]],
      },
    },
  ],
}

// Карточка зоны 11 (сайдбар): полная статистика (прецедент PB-58).
const ZONE11 = {
  zone: {
    id: 11,
    country: 'CZ',
    level: 'municipality',
    name: 'Praha 5',
    external_code: null,
    parent_name: null,
    source: 'test',
  },
  n_objects: 120,
  median_price_minor: 7500000000,
  avg_price_minor: 9000000000,
  avg_ppsm_minor: 15000000,
  currency: 'CZK',
  trend_down_share: 0.25,
  trend_reason: null,
  trend_n: 40,
  zone_color_min_n: 30,
}

const OBJ_POINTS = [
  {
    id: 201,
    lat: 50.081,
    lng: 14.43,
    price_minor: 750000000,
    currency: 'CZK',
    area_sqm: 62,
    ppsm_minor: 12096800,
    address: 'Výstaviště 391, Praha 7 - Bubeneč',
  },
]

const makeObjItem = (id: number) => {
  const op = OBJ_POINTS.find((o) => o.id === id)
  return {
    id,
    country: 'CZ',
    deal_type: 'sale',
    zone_id: 11,
    zone_name: 'Praha 5',
    zone_level: 'municipality',
    zone_source: 'test',
    title: null,
    address: op?.address ?? null,
    attributes: { floor: '3', condition: 'good', year_built: '1978' },
    attributes_unmapped: null,
    area_sqm: op?.area_sqm ?? null,
    rooms: 3,
    property_type: 'flat',
    seller_type: 'agency',
    seller_name: 'Test Reality',
    price_minor: op?.price_minor ?? null,
    currency: 'CZK',
    price_display: null,
    valuation: {
      price_deviation: 0.289,
      interval_low_minor: 600000000,
      interval_high_minor: 900000000,
      model_version: 'hedonic-ridge-v5',
      sample_size: 5170,
      r_squared: 0.466,
      zone_fallback: false,
      null_reason: null,
    },
    not_modeled: false,
    hazard: null,
    status: 'active',
    delisted_reason: null,
    first_seen_at: '2026-12-01T00:00:00Z',
    last_seen_at: '2026-12-08T00:00:00Z',
    delisted_at: null,
    price_trend: null,
    price_history: [],
    listings: [],
    description_original: null,
    cover_photo: null,
    photos: [],
    lat: op?.lat ?? null,
    lng: op?.lng ?? null,
    geo_confidence: 'street',
    geom_kind: 'point',
  }
}

const makeObjs = () => ({
  total: 1,
  page: 1,
  per_page: 200,
  objects: [makeObjItem(201)],
})

const FX = {
  map: {
    mode: 'cells',
    total: 596,
    points: [],
    cells: [{ lat: 50.08, lng: 14.43, count: 596, dev_class: 'near', mixed: false }],
    areas: [],
    districts: DISTS16,
    districts_all: DISTS16,
    regions: [],
    regions_all: [],
    ppsm_stats: PPSM,
    object_points: OBJ_POINTS,
  },
}

function mockPB60(page: Page, meta: typeof META16) {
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
    if (p.endsWith('/api/objects/map')) return json(FX.map)
    if (p.includes('/api/zones/geojson')) return json(MUNI16)
    if (/^\/api\/zones\/\d+$/.test(p)) return json(ZONE11)
    const m = /^\/api\/objects\/(\d+)$/.exec(p)
    if (m) return json(makeObjItem(Number(m[1])))
    if (p.endsWith('/api/objects')) return json(makeObjs())
    return route.fulfill({ status: 404, body: 'no' })
  })
}

async function openMap(page: Page, testInfo: TestInfo, meta: typeof META16): Promise<void> {
  pinLocale(page, testInfo)
  mockPB60(page, meta)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

// Открыть сайдбар зоны кликом по estimate-пину (прецедент PB23: стабильность
// пина — два равных boundingBox подряд — до клика; ретretry — страховка).
async function openSidebar(page: Page): Promise<void> {
  await expect(page.locator('.map-pin-estimate').first()).toBeVisible({ timeout: 20_000 })
  const pin = page.locator('.map-pin-estimate').first()
  await expect
    .poll(
      async () => {
        const a = await pin.boundingBox()
        await page.waitForTimeout(150)
        const b = await pin.boundingBox()
        return !!a && !!b && Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1
      },
      { timeout: 15_000, message: 'пин estimate не стабилен (анимация карты не завершилась)' },
    )
    .toBe(true)
  // Клик — крылом чипа (не центр): per-object-кольцо (z-index 3) стоит
  // на точке зоны, а estimate-пин смещён на 18px вверх (offset [0,-18])
  // — центр чипа попадает под кольцо и hit-testing ловит кольцо
  // (регрессия z-index PB-60); крылья чипа шире кольца 40×40 и его
  // ::before 44×44 — точка за (center - 30px) ловит сам чип.
  let opened = false
  for (let attempt = 1; attempt <= 3 && !opened; attempt++) {
    const box = (await pin.boundingBox())!
    await pin.click({
      force: true,
      position: { x: Math.max(4, box.width / 2 - 30), y: box.height / 2 },
      timeout: 5_000,
    })
    opened = await page
      .locator('.map-sidebar')
      .waitFor({ state: 'visible', timeout: attempt === 1 ? 10_000 : 5_000 })
      .then(() => true)
      .catch(() => false)
  }
  expect(opened, 'сайдбар не открылся после клика по estimate-пину').toBe(true)
  await expect(page.locator('.map-sidebar-title')).toHaveText('Praha 5', { timeout: 10_000 })
}

// Диагностика пина для D-09: видимая геометрия + ::before-extend +
// hit-пробы elementFromPoint за пределами видимой площади. Пробы
// считаются только когда их не перекрывают видимые боксы соседних
// пинов — hasProbes (у stacked-пинов пробы легитимно пусты), и когда
// точка в вьюпорте (на z16 пины зон 12/13 — за краем: elementFromPoint
// вне вьюпорта = null). probesOk — ЛЮБАЯ проба из
// extension-зоны ловит сам чип: у чипов одной зоны extension-зоны
// перекрываются (центры в 36px < 44px), поэтому «все пробы» —
// слишком строго для семейства estimate.
type PinDiag = {
  w: number
  h: number
  pseudoPos: string
  pseudoMinW: string
  pseudoMinH: string
  hasProbes: boolean
  probesOk: boolean
}
async function pinDiags(page: Page, sel: string): Promise<PinDiag[]> {
  return page.locator(sel).evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect()
      const cx = r.left + r.width / 2
      const cy = r.top + r.height / 2
      const probes: Array<[number, number]> = []
      if (r.width < 44) probes.push([cx - 21, cy], [cx + 21, cy])
      if (r.height < 44) probes.push([cx, cy - 21], [cx, cy + 21])
      const others = els
        .filter((o) => o !== el)
        .map((o) => o.getBoundingClientRect())
      const hasProbes =
        probes.length > 0 &&
        probes.every(([x, y]) =>
          others.every((o) => x < o.left - 2 || x > o.right + 2 || y < o.top - 2 || y > o.bottom + 2),
        )
      const before = getComputedStyle(el, '::before')
      return {
        w: r.width,
        h: r.height,
        pseudoPos: before.position,
        pseudoMinW: before.minWidth,
        pseudoMinH: before.minHeight,
        hasProbes,
        probesOk:
          hasProbes &&
          probes.some(
            ([x, y]) =>
              x >= 0 &&
              y >= 0 &&
              x < window.innerWidth &&
              y < window.innerHeight &&
              document.elementFromPoint(x, y) === el,
          ),
      }
    }),
  )
}

test.describe('PB-60 batch B — реестр D-06…D-10', () => {
  // D-06: строки подсказок поиска и кнопки fav/share/close сайдбара
  // ≥44 по меньшей стороне на mobile; desktop-вид не деградирует
  // (max-sm-гейт — вне mobile-проектов).
  test('PB60-1: D-06 — подсказки и кнопки сайдбара ≥44 на mobile', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    // A: подсказки поиска — каждая строка ≥44 по меньшей стороне.
    await page.locator('.map-search input').fill('Praha')
    const opts = page.locator('#pb-ac-list [role="option"]')
    await expect(opts.first()).toBeVisible({ timeout: 10_000 })
    const boxes = await opts.evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect()
        return { w: r.width, h: r.height }
      }),
    )
    expect(boxes.length, 'подсказки отрендерились').toBeGreaterThanOrEqual(1)
    for (const b of boxes) {
      expect(Math.min(b.w, b.h), JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    }
    await page.locator('.map-search input').press('Escape')
    // B: кнопки правого верха сайдбара ≥44 (max-sm:h-11/w-11).
    await openSidebar(page)
    for (const sel of ['.map-sidebar-fav', '.map-sidebar-share', '.map-sidebar-close']) {
      const b = await page.locator(sel).first().boundingBox()
      expect(b, sel).not.toBeNull()
      expect(Math.min(b!.width, b!.height), sel).toBeGreaterThanOrEqual(44)
    }
  })

  // D-07: hover/active-фидбек ROUND_CTRL ≥sm — bg меняется на --accent
  // (токен светлой/тёмной схемы); клавиатурный focus-кольцо 2px цело.
  test('PB60-2: D-07 — hover-фидбек ROUND_CTRL ≥sm + focus-кольцо', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.waitForTimeout(300)
    // Tailwind v4 оборачивает hover-вариант в @media (hover:hover);
    // контекст гейта — touch (hasTouch), поэтому sm:hover:bg-accent
    // мертво даже на 1440, и CDP Emulation.setEmulatedMedia hover/
    // pointer не перекрывает touch-контекст (probe 15.12). Фидбек —
    // raw-правило .map-ctrl:hover/:active в index.css под
    // @media (min-width: 40rem): работает в любом указательном
    // контексте, sm-гейт сохранён.
    const zoomIn = page.locator('[aria-label="Přiblížit"]')
    // Focus-кольцо до hover (клавиатурная модальность → :focus-visible).
    let focused = false
    for (let i = 0; i < 40 && !focused; i++) {
      await page.keyboard.press('Tab')
      focused = await zoomIn.evaluate((el) => el === document.activeElement)
    }
    expect(focused, 'клавиатурный Tab доходит до кнопки «Přiblížit»').toBe(true)
    expect(await cssOf(page, '[aria-label="Přiblížit"]', 'outline-width')).toBe('2px')
    // Hover: bg-card → --accent (raw-правило .map-ctrl:hover).
    const before = await zoomIn.evaluate((el) => getComputedStyle(el).backgroundColor)
    await zoomIn.hover()
    const [after, accent] = await zoomIn.evaluate(() => {
      const el = document.querySelector('[aria-label="Přiblížit"]') as HTMLElement
      const tok = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
      const m = /^#([0-9a-f]{6})$/i.exec(tok)
      const rgb = m
        ? `rgb(${parseInt(m[1].slice(0, 2), 16)}, ${parseInt(m[1].slice(2, 4), 16)}, ${parseInt(m[1].slice(4, 6), 16)})`
        : tok
      return [getComputedStyle(el).backgroundColor, rgb] as const
    })
    expect(after, 'hover-bg отличается от card-bg').not.toBe(before)
    expect(after, 'hover-bg = --accent токена схемы').toBe(accent)
  })

  // D-08: при открытой колонке объекта (≥xl — единственное место, где
  // колонка fixed-слева 464px) сайдбар зоны смещается правее колонки —
  // оба видны; без колонки сайдбар на месте (left-3).
  test('PB60-3: D-08 — сайдбар зоны и колонка объекта оба видны', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META14)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.waitForTimeout(300)
    // Клик по полигону зоны 11 (прецедент PB58-2) — сайдбар зоны.
    const vp = page.viewportSize()!
    await page.mouse.click(Math.round(vp.width / 2), Math.round(vp.height / 2) + 20)
    const sidebar = page.locator('.map-sidebar')
    await expect(sidebar).toBeVisible({ timeout: 10_000 })
    const sb0 = await sidebar.boundingBox()
    expect(sb0).not.toBeNull()
    expect(Math.round(sb0!.x), 'без колонки сайдбар на left-3').toBe(12)
    // Zoom до z16 (пины) и клик по per-object-кругу — колонка объекта.
    const zoomIn = page.locator('[aria-label="Přiblížit"]')
    await zoomIn.click()
    await zoomIn.click()
    await expect(page.locator('.map-pin-round')).toHaveCount(1, { timeout: 10_000 })
    await page.locator('.map-pin-round').first().click()
    const col = page.locator('.map-obj-column')
    await expect(col).toBeVisible({ timeout: 10_000 })
    await expect(sidebar).toBeVisible()
    const sb = await sidebar.boundingBox()
    const cb = await col.boundingBox()
    expect(sb).not.toBeNull()
    expect(cb).not.toBeNull()
    expect(Math.round(cb!.x), 'колонка fixed слева').toBe(0)
    expect(Math.round(cb!.width), 'колонка 464px').toBe(464)
    // Сайдбар не под колонкой: смещён правее её правого края (464+24).
    expect(Math.round(sb!.x), 'сайдбар правее колонки').toBeGreaterThanOrEqual(464)
    expect(Math.round(sb!.x), 'сайдбар = колонка + 24px зазор').toBe(488)
    // Оба в вьюпорте: сайдбар целиком в границах.
    expect(sb!.x + sb!.width).toBeLessThanOrEqual(1440)
  })

  // D-09: hit-area пинов/чипов ≥44 на mobile (::before-extend,
  // width<40rem) — визуальная геометрия не меняется (кольцо 40×40,
  // чипы h=28); ≥1 чип семейства ловит hit-пробу в extension-зоне.
  // Зум z15: на z16 пины зон 12/13 — за краем вьюпорта 320×568
  // (±435px от центра), пробы elementFromPoint пусты; на z15 все
  // пины в вьюпорте (±217px).
  test('PB60-4: D-09 — hit-area пинов ≥44 на mobile, визуал цел', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await page.locator('[aria-label="Oddálit"]').click()
    await page.waitForTimeout(1200)
    await expect(page.locator('.map-pin-round')).toHaveCount(1, { timeout: 20_000 })
    await expect(page.locator('.map-pin-estimate').first()).toBeVisible({ timeout: 20_000 })
    // Визуал не меняется: кольцо 40×40, чипы h=28.
    const round = await pinDiags(page, '.map-pin-round')
    expect(round).toHaveLength(1)
    expect(Math.round(round[0].w), 'кольцо 40×40').toBe(40)
    expect(Math.round(round[0].h), 'кольцо 40×40').toBe(40)
    expect(round[0].pseudoPos, '::before absolute').toBe('absolute')
    expect(round[0].pseudoMinW, 'hit-width ≥44').toBe('44px')
    expect(round[0].pseudoMinH, 'hit-height ≥44').toBe('44px')
    for (const sel of ['.map-pin-estimate', '.map-pin-zone-count']) {
      const diags = await pinDiags(page, sel)
      expect(diags.length, sel).toBeGreaterThanOrEqual(1)
      for (const d of diags) {
        expect(Math.round(d.h), `${sel} h=28`).toBe(28)
        expect(d.pseudoPos, sel).toBe('absolute')
        expect(d.pseudoMinH, sel).toBe('44px')
      }
      // elementFromPoint за видимой площадью (±21px от центра чипа
      // h=28) — сам чип (хотя бы одна проба; см. comment pinDiags).
      const hit = diags.find((d) => d.probesOk)
      expect(hit, `${sel}: hit-пробы за пределами видимой площади`).toBeTruthy()
    }
  })

  // D-10: layers-поповер ≤400px на ≥sm (cap sm:max-w-[25rem]); mobile —
  // прежнее поведение (left-3/right-16: на 390 ширина = 314px).
  test('PB60-5: D-10 — layers-поповер ограничен на ≥sm, mobile прежний', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.waitForTimeout(300)
    await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
    const layers = page.locator('.map-layers')
    await expect(layers).toBeVisible({ timeout: 10_000 })
    const d = await layers.boundingBox()
    expect(d).not.toBeNull()
    expect(d!.width, 'desktop: поповер не ~1200px').toBeLessThanOrEqual(420)
    expect(d!.width, 'desktop: поповер читаем').toBeGreaterThanOrEqual(250)
    // Mobile: прежнее поведение — полная ширина (left-3/right-16).
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(300)
    const m = await layers.boundingBox()
    expect(m).not.toBeNull()
    expect(Math.round(m!.width), 'mobile: left-3/right-16 без изменения').toBe(314)
  })
})