// PB-46 — модель Valuo на desktop (решение владельца 13.12): клик по
// per-object-пину открывает левую колонку (probe pb46_click5 /
// pb46_click6, live Valuo 1440×900):
//   левую колонку div.fixed inset-0 w-full xl:max-w-[464px] — white,
//   прямые углы (radius 0), без тени, полная высота, scrollable.
// PB-58 (директива 14.12): модал поверх scrim закрыт — карта остаётся
// видимой и интерактивной справа от колонки; тело колонки — ВСЕ свойства
// объекта (objectDetails.tsx: фото, оценка, цена, статус, уход с рынка,
// характеристики, описание, расположение, продавец, объявления,
// служебные сведения).
// Ниже xl (<1280) модель: пин → mid-шторка с панелью полных свойств
// (PB-58: обрезанный SheetCard-превью заменён всеми секциями); среднее
// положение шторки на desktop — чистый список (без панели). Экран
// объекта на desktop — широкая колонка (object-main, 60rem) + две
// колонки блоков на xl (.object-cols).
// Приёмка:
// 1. desktop: колонка 464×полная высота, white, radius 0, без тени,
//    полные свойства внутри; модала/scrim нет; шторка не открывается;
// 2. Escape закрывает колонку;
// 3. × колонки закрывает колонку;
// 4. mobile: пин → mid-шторка с панелью полных свойств, слои 0;
// 5. desktop: mid шторки без панели объекта (selected есть), mobile — с ней;
// 6. экран объекта: desktop main 60rem + column-count 2; mobile — 480/1.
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
  results: [{ display_name: 'Václavské náměstí, Praha', lat: 50.081, lng: 14.427, type: 'square' }],
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

const DISTS16 = [
  { zone_id: 11, count: 120, dev_class: 'above', mixed: false, ppsm_minor: 15000000, avg_price_minor: null },
  { zone_id: 12, count: 3, dev_class: 'near', mixed: false, ppsm_minor: 9000000, avg_price_minor: null },
  { zone_id: 13, count: 0, dev_class: null, mixed: false, ppsm_minor: null, avg_price_minor: null },
]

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
  {
    id: 202,
    lat: 50.076,
    lng: 14.428,
    price_minor: 1250000000,
    currency: 'CZK',
    area_sqm: 88,
    ppsm_minor: 14204500,
    address: 'Milotická 12, Praha 6',
  },
  {
    id: 203,
    lat: 50.084,
    lng: 14.432,
    price_minor: 420000000,
    currency: 'CZK',
    area_sqm: 45,
    ppsm_minor: 9333300,
    address: 'Litovolská 3, Praha 5',
  },
]

// Полная карточка объекта (GET /api/objects/<id>): колонка PB-46/mid-панель
// PB-58 рендерят все секции objectDetails.tsx (фото, оценка, цена, статус,
// характеристики, расположение, продавец, объявления, служебные).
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
    price_history: [
      { price_minor: 700000000, currency: 'CZK', change_at: '2026-11-01T00:00:00Z' },
    ],
    listings: [],
    description_original: null,
    cover_photo: null,
    photos: [{ ord: 1, original_url: 'https://example.com/p1.jpg', card_url: null, list_url: null }],
    lat: op?.lat ?? null,
    lng: op?.lng ?? null,
    geo_confidence: 'street',
    geom_kind: 'point',
  }
}

const makeObjs = () => ({
  total: 2,
  page: 1,
  per_page: 200,
  objects: [
    {
      ...makeObjItem(201),
      photos: [],
      price_history: [],
    },
  ],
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

function mockPB46(page: Page) {
  void page.route('**/tiles.openfreemap.org/**', (route) => {
    if (route.request().url().includes('/styles/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MIN_STYLE) })
    }
    return route.fulfill({ status: 204, body: '' })
  })
  void page.route('**/api/**', async (route) => {
    const p = new URL(route.request().url()).pathname.replace(/\/+$/, '')
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    if (p.endsWith('/api/meta')) return json(META16)
    if (p.endsWith('/api/geocode')) return json(GEO)
    if (p.endsWith('/api/objects/map')) return json(FX.map)
    const m = /^\/api\/objects\/(\d+)$/.exec(p)
    if (m) return json(makeObjItem(Number(m[1])))
    if (p.endsWith('/api/objects')) return json(makeObjs())
    // Choropleth-geojson: без роута — 404 и error-оверлей «Zkusit
    // znovu», который на 320 накрывает первый пин (клик по пину
    // ловил intercept оверлея вместо pin'а).
    if (p.includes('/api/zones/geojson')) {
      return json({ type: 'FeatureCollection', features: [] })
    }
    return route.fulfill({ status: 404, body: 'no' })
  })
}

async function openMap(page: Page, testInfo: TestInfo): Promise<void> {
  pinLocale(page, testInfo)
  mockPB46(page)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

async function cssOf(page: Page, selector: string, prop: string): Promise<string> {
  return page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop)
}

// Desktop-вьюпортprobe'а (live Valuo 1440×900).
async function toDesktop(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(300)
}

test.describe('PB-46 — модель Valuo на desktop (колонка с полными свойствами)', () => {
  // Пункт 1: клик по пину на xl открывает колонку 464px (white, radius 0,
  // без тени, полная высота); тело — ВСЕ свойства объекта
  // (objectDetails.tsx). PB-58: модала поверх scrim нет — карта видна
  // справа; шторка не открывается (шторка — список).
  test('PB46-1: desktop — колонка 464 с полными свойствами, без модала', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await toDesktop(page)
    await page.locator('.map-pin-round').first().click()
    const col = page.locator('.map-obj-column')
    await expect(col).toBeVisible({ timeout: 10_000 })
    const cb = await col.boundingBox()
    expect(cb).not.toBeNull()
    expect(Math.round(cb!.x)).toBe(0)
    expect(Math.round(cb!.width)).toBe(464)
    expect(Math.round(cb!.height)).toBe(900)
    // Хром Valuo: white, прямые углы, без тени.
    expect(await cssOf(page, '.map-obj-column', 'background-color')).toBe('rgb(255, 255, 255)')
    expect(await cssOf(page, '.map-obj-column', 'border-top-left-radius')).toBe('0px')
    expect(await cssOf(page, '.map-obj-column', 'box-shadow')).toBe('none')
    // PB-58: модала/scrim нет — карта остаётся видимой и интерактивной.
    await expect(page.locator('.map-obj-scrim')).toHaveCount(0)
    await expect(page.locator('.map-obj-modal')).toHaveCount(0)
    await expect(page.locator('.map-canvas')).toBeVisible()
    // Шторка не открывается (шторка — список).
    await expect(page.locator('.map-sheet')).toHaveCount(0)
    // Содержимое колонки: адрес + все секции карточки объекта.
    await expect(col.locator('.map-sidebar-title')).toHaveText('Výstaviště 391, Praha 7 - Bubeneč')
    expect((await col.locator('h2').allTextContents()).length).toBeGreaterThanOrEqual(8)
    await expect(col.locator('.photo').first()).toBeVisible()
    // Цена мока 201: 7 500 000 Kč (разделитель лок-зависим — регэксп).
    await expect(col.locator('.price-now')).toContainText(/7[\s,]?500[\s,]?000/)
    // Статус (PB-58: withStatus в панелях; лексика — чешский фикс).
    await expect(col.getByText('Stav', { exact: true })).toBeVisible()
    await expect(col.getByText('Test Reality')).toBeVisible()
    // Ссылки на полноэкранные переходы закрыты (PB-58).
    await expect(col.locator('a[href*="#/objects/"]')).toHaveCount(0)
    await expect(col.locator('a[href*="#/zones/"]')).toHaveCount(0)
  })

  // Пункт 2: Escape закрывает колонку (PB-58: модала нет — один слой).
  test('PB46-2: Escape закрывает колонку', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await toDesktop(page)
    await page.locator('.map-pin-round').first().click()
    await expect(page.locator('.map-obj-column')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.map-obj-column')).toHaveCount(0)
  })

  // Пункт 3: × колонки закрывает колонку; карта справа от колонки
  // остаётся видимой (PB-58: scrim-тапа больше нет).
  test('PB46-3: × колонки закрывает колонку', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await toDesktop(page)
    await page.locator('.map-pin-round').first().click()
    await expect(page.locator('.map-obj-column')).toBeVisible()
    await expect(page.locator('.map-canvas')).toBeVisible()
    await page.locator('.map-obj-column button[aria-label="Zavřít"]').click()
    await expect(page.locator('.map-obj-column')).toHaveCount(0)
  })

  // Пункт 4: mobile (<xl) — пин → mid-шторка с ПАНЕЛЬЮ полных свойств
  // (PB-58); слои Valuo не рендерятся (регрессия PB-23 §3).
  test('PB46-4: mobile — mid-шторка с панелью свойств, слоёв нет', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await page.locator('.map-pin-round').first().click()
    await expect(page.locator('.map-sheet')).toBeVisible({ timeout: 10_000 })
    await expect(page.locator('.map-sheet')).toHaveClass(/mid/)
    const panel = page.locator('.map-sheet-obj')
    await expect(panel).toBeVisible()
    // Полные свойства: адрес + секции карточки (objectDetails.tsx).
    await expect(panel.locator('.map-sidebar-title')).toHaveText('Výstaviště 391, Praha 7 - Bubeneč')
    expect((await panel.locator('h2').allTextContents()).length).toBeGreaterThanOrEqual(8)
    await expect(panel.locator('.price-now')).toContainText(/7[\s,]?500[\s,]?000/)
    await expect(panel.getByText('Stav', { exact: true })).toBeVisible()
    await expect(page.locator('.map-obj-column')).toHaveCount(0)
    await expect(page.locator('.map-obj-modal')).toHaveCount(0)
  })

  // Пункт 5: на desktop среднее положение шторки — чистый список:
  // панель объекта не рендерится даже при selected; на mobile —
  // рендерится (PB-58).
  test('PB46-5: desktop mid шторки без панели объекта', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await toDesktop(page)
    // selected появляется кликом по пину (открывается колонка, PB-46).
    // Ждём открытия колонки до Escape: клик по пину асинхронен (getObject),
    // Escape до монтирования колонки ушёл бы в пустоту.
    await page.locator('.map-pin-round').first().click()
    await expect(page.locator('.map-obj-column')).toBeVisible({ timeout: 10_000 })
    await page.keyboard.press('Escape')
    await expect(page.locator('.map-obj-column')).toHaveCount(0)
    // Шторка opt-in (PB-10): чекбокс «Panel seznamu» в поповере «Vrstvy».
    await page.locator('button[aria-label="Vrstvy"]').click()
    await page.locator('label', { hasText: 'Panel seznamu' }).locator('input').check()
    await page.locator('.map-sheet').waitFor({ timeout: 10_000 })
    await page.locator('.sheet-handle').click() // collapsed → mid
    await expect(page.locator('.map-sheet')).toBeVisible()
    await expect(page.locator('.sheet-card')).toHaveCount(0)
    await expect(page.locator('.map-sheet-obj')).toHaveCount(0)
    // Mobile: тот же mid с selected — панель полных свойств на месте.
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.locator('.map-sheet-obj')).toHaveCount(1)
  })

  // Пункт 6: экран объекта на desktop — широкая колонка (60rem) и две
  // колонки блоков; mobile — узкая колонка (30rem), одна колонка.
  test('PB46-6: экран объекта — wide 2-column на desktop', async ({ page }, testInfo) => {
    pinLocale(page, testInfo)
    mockPB46(page)
    await toDesktop(page)
    await page.goto('/#/objects/201')
    await expect(page.locator('.obj-head')).toBeVisible({ timeout: 10_000 })
    const mb = await page.locator('main.object-main').boundingBox()
    expect(mb).not.toBeNull()
    expect(Math.round(mb!.width)).toBe(960) // 60rem
    expect(await cssOf(page, '.object-cols', 'column-count')).toBe('2')
    // Mobile: прежняя узкая колонка и одна колонка блоков.
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(200)
    expect(await cssOf(page, 'main.object-main', 'max-width')).toBe('480px')
    // Вне xl-медиа column-count = auto (одна колонка; 2 — только на xl).
    expect(await cssOf(page, '.object-cols', 'column-count')).toBe('auto')
  })
})