// PB-23 (пункт 3) — per-object estimate-пины z16 + object-сайдбар.
// PB-37: пер-объектный пин := Valuo circle-container — white-кольцо
// 40×40 + inner 32×32 + svg-печать 20×20, без лейбла; с ценой —
// red-light + глиф red-dark (.map-pin-round-active), без цены —
// yellow-light + глиф yellow-dark (.map-pin-round-sold). Pink-rect
// .map-pin-object (PB-25) удалён — мисклассификация probe'ом PB-37
// (js-pin-flat = зон-чипы, не per-object).
// Приёмка:
// 1. На z16 видны пер-объектные круги .map-pin-round (кольцо + inner
//    + глиф); цена и точный адрес — в aria-label; текста на пине нет;
// 2. Порог зума (PB-29: z < 15, meta default_zoom 14) пер-объектных
//    пинов нет (ряд object_points непуст в моке — гейт на фронте);
// 3. Клик по пину — PB-58 (директива 14.12): mid-шторка с панелью
//    полных свойств (точный адрес + цена; getObject →
//    /api/objects/<id>); модала/полноэкранный переход закрыты.
// Мок-слой — как в PB-21/PB-22/PB-23 §3 (перехват **/api/** и tiles;
// municipal-полигоны вокруг центра Праги при z16).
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

// z14 — ниже порога ZONE_PIN_MIN_ZOOM (PB-29: порог 16 → 15; пины
// скрыты на z < 15).
const META15 = {
  ...META16,
  map: { ...META16.map, default_zoom: 14 },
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

// PB-23: пер-объектный ряд (активные building/street с ценой и
// площадью) — dense-вьюпорт Праги при z16 (mode=cells, total > 500).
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

const objBase = {
  country: 'CZ',
  deal_type: 'sale',
  zone_level: 'municipality',
  zone_source: 'test',
  title: null,
  attributes: null,
  attributes_unmapped: null,
  price_minor: null,
  currency: 'CZK',
  price_display: null,
  valuation: null,
  not_modeled: false,
  hazard: null,
  status: 'active',
  delisted_reason: null,
  first_seen_at: '2026-12-01T00:00:00Z',
  last_seen_at: '2026-12-08T00:00:00Z',
  delisted_at: null,
  geo_confidence: 'street',
  geom_kind: 'point',
}

// Список объектов (PB-21 activeZoneIds + expanded-шторка).
const makeObjs = () => ({
  total: 2,
  page: 1,
  per_page: 200,
  objects: [
    {
      ...objBase,
      id: 101,
      zone_id: 11,
      zone_name: 'Praha 5',
      address: 'Výstaviště 391, Praha 7 - Bubeneč',
      area_sqm: 62,
      rooms: 3,
      property_type: 'flat',
      lat: 50.081,
      lng: 14.43,
    },
    {
      ...objBase,
      id: 102,
      zone_id: 11,
      zone_name: 'Praha 5',
      address: 'Milotická 12, Praha 6',
      area_sqm: 88,
      rooms: 2,
      property_type: 'house',
      lat: 50.076,
      lng: 14.428,
    },
  ],
})

// Полная карточка объекта для getObject(/api/objects/<id>) — клик по
// пер-объектному пину открывает панель полных свойств (PB-58).
const makeObjItem = (id: number) => {
  const op = OBJ_POINTS.find((o) => o.id === id)
  return {
    ...objBase,
    id,
    zone_id: 11,
    zone_name: 'Praha 5',
    address: op?.address ?? null,
    area_sqm: op?.area_sqm ?? null,
    price_minor: op?.price_minor ?? null,
    lat: op?.lat ?? null,
    lng: op?.lng ?? null,
  }
}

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

function mockPB26(page: Page, meta: typeof META16) {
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

async function openMap(page: Page, testInfo: TestInfo, meta: typeof META16 = META16): Promise<void> {
  pinLocale(page, testInfo)
  mockPB26(page, meta)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

// computed-style одного свойства у первого совпавшего элемента.
async function cssOf(page: Page, selector: string, prop: string): Promise<string> {
  return page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop)
}

test.describe('PB-23 — per-object estimate-пины z16 + object-сайдбар', () => {
  // Пункт 3 (пины): на z16 видны пер-объектные круги Valuo
  // circle-container: white-кольцо 40×40 + inner red-light 32×32 +
  // глиф red-dark 20×20; текста на пине нет; цена и адрес — в
  // aria-label.
  test('PB26-1: per-object пины видны на z16 — круги Valuo', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    // Все 3 объекта мока с ценой → red-light круги (.map-pin-round-active).
    await expect(page.locator('.map-pin-round')).toHaveCount(3, { timeout: 20_000 })
    await expect(page.locator('.map-pin-round.map-pin-round-active')).toHaveCount(3)
    // Pink-rect PB-25 мёртв (PB-37: js-pin-flat = зон-чипы).
    await expect(page.locator('.map-pin-object')).toHaveCount(0)
    // Circle-container: white-кольцо 40×40 + inner red-light 32×32 +
    // глиф red-dark 20×20 (Valuo bundle: Rle/getColorClass).
    expect(await cssOf(page, '.map-pin-round', 'width')).toBe('40px')
    expect(await cssOf(page, '.map-pin-round', 'height')).toBe('40px')
    expect(await cssOf(page, '.map-pin-round', 'background-color')).toBe('rgb(255, 255, 255)')
    expect(await cssOf(page, '.map-pin-round .map-pin-round-inner', 'background-color')).toBe(
      'rgb(255, 117, 133)',
    )
    expect(await cssOf(page, '.map-pin-round .map-pin-round-inner', 'width')).toBe('32px')
    expect(await cssOf(page, '.map-pin-round .map-pin-round-inner', 'color')).toBe('rgb(163, 11, 38)')
    expect(await cssOf(page, '.map-pin-round .map-pin-round-inner svg', 'width')).toBe('20px')
    expect(await cssOf(page, '.map-pin-round .map-pin-round-inner svg', 'height')).toBe('20px')
    // Текста на пине нет (Valuo: circle без лейбла); цена + точный
    // адрес — в aria-label. Валюта — код «CZK» в обеих локалях
    // (formatMoney → Intl currency style).
    await expect(page.locator('.map-pin-round').first()).toHaveText('')
    const aria = await page.locator('.map-pin-round').first().getAttribute('aria-label')
    expect(aria).toContain('Výstaviště 391, Praha 7 - Bubeneč')
    expect(aria).toContain('CZK')
  })

  // Пункт 3 (порог; PB-29: 16 → 15): при z < 15 пер-объектных пинов
  // нет — даже когда ряд object_points непуст (гейт ZONE_PIN_MIN_ZOOM
  // на фронте; на бэке ряд пуст при z < 15 — live-тест U30_map).
  test('PB26-2: при z14 пер-объектных пинов нет (порог зума)', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META15)
    await expect(page.locator('.map-pin-round')).toHaveCount(0)
    // Зоны при z14 тоже скрыты (порог ZONE_PIN_MIN_ZOOM = 15).
    await expect(page.locator('.map-pin-estimate')).toHaveCount(0)
  })

  // Пункт 3 (сайдбар): клик по пину — PB-58 (директива 14.12): модала/
  // полноэкранный переход закрыты; ниже xl пин открывает mid-шторку с
  // панелью полных свойств (objectDetails.tsx): точный адрес + цена.
  test('PB26-3: клик по пину — панель с ценой и адресом', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await expect(page.locator('.map-pin-round')).toHaveCount(3, { timeout: 20_000 })
    await page.locator('.map-pin-round').first().click()
    // Шторка раскрыта (setSheetOn + sheet='mid') и панель на месте.
    await expect(page.locator('.map-sheet')).toBeVisible({ timeout: 10_000 })
    const panel = page.locator('.map-sheet-obj')
    await expect(panel).toBeVisible({ timeout: 10_000 })
    // Точный адрес + цена (панель: .map-sidebar-title + .price-now;
    // разделитель разрядов лок-зависим — регэксп по цифрам).
    await expect(panel.locator('.map-sidebar-title')).toHaveText('Výstaviště 391, Praha 7 - Bubeneč')
    await expect(panel.locator('.price-now')).toContainText(/7[\s,]?500[\s,]?000/)
    // PB-58: модала/scrim нет; перехода к полноэкранному объекту нет.
    await expect(page.locator('.map-obj-modal')).toHaveCount(0)
    await expect(page).not.toHaveURL(/#\/objects\//)
  })
})