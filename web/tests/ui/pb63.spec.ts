// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-16
// PB-63 — список объектов зоны в боковой панели района (секция «в»
// под «Počet aktivních nabídek», открытие панели — PB-58):
// 1. Состав строки (порядок ТЗ): микрофото thumbnail (первое фото
//    из API — photoSrcOf: card_url ?? list_url ?? original_url; нет
//    фото — нейтральная заглушка-глиф), адрес (полная строка /
//    ellipsis на mobile — PB-54/55 cleanAddress), конфигурация
//    комнат — kk-нотация (PB-20: disposition → 2+kk/3+kk/студия,
//    UNDEFINED — не показывается), метажд (площадь, м²), цена за м²
//    (formatPricePerSqm — human-форма, PB-50/53/56; символ валюты —
//    Intl «CZK» в обеих локалях);
// 2. Сортировка = цена за м² по возрастанию — server-side
//    listObjects({ zone_id, per_page: 200, sort: 'ppsm_asc' })
//    (ORDER BY current_price_minor/NULLIF(area_sqm,0) ASC NULLS
//    LAST); клиент сохраняет порядок API;
// 3. Клик по строке = открытие колонки объекта (openObject — общий
//    обработчик PB-46/58/62);
// 4. Пустая зона — empty-state («V zóně zatím nejsou žádné objekty»
//    / i18n zones.objects_empty);
// 5. Mobile: thumbnail ≤32px, адрес ellipsis, цена за м² справа,
//    tap-цель ≥44px (гейт-вьюпорты все <640px — mobile-модель).
// Блокер объёма (директива владельца 16.12): endpoint НЕ расширялся —
// backend и так несёт cover_photo (LATERAL object_photos),
// attributes->>'disposition' и whitelist sort ppsm_asc (кап per_page
// 200); гипотеза зафиксирована в отчёте
// .a/reports/pb63_zone_objects_list_2026-12-15.md.
// Мок-слой — прецедент PB-23/PB-62 (перехват **/api/** и tiles;
// municipal-полигоны вокруг центра Праги при z16; estimate-пин зоны
// 11 — клик открывает панель; зона 12 (count 0) — deep-link zone=12
// для empty-state).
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

// Зона 11 — estimate-пин (count > 0, ppsm > 0) в видимой полосе
// камеры (центрид ≈ 50.081, 14.43); зона 12 — count 0 → пинов нет,
// открывается deep-link'ом (empty-state).
const DISTS16 = [
  { zone_id: 11, count: 120, dev_class: 'above', mixed: false, ppsm_minor: 15000000, avg_price_minor: null },
  { zone_id: 12, count: 0, dev_class: null, mixed: false, ppsm_minor: null, avg_price_minor: null },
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
  median_ppsm_minor: 14000000,
  currency: 'CZK',
  trend_down_share: 0.25,
  trend_reason: null,
  trend_n: 40,
  zone_color_min_n: 30,
}

const ZONE12 = {
  zone: {
    id: 12,
    country: 'CZ',
    level: 'municipality',
    name: 'Praha 6',
    external_code: null,
    parent_name: null,
    source: 'test',
  },
  n_objects: 0,
  median_price_minor: null,
  avg_price_minor: null,
  avg_ppsm_minor: null,
  currency: 'CZK',
  trend_down_share: null,
  trend_reason: null,
  trend_n: 0,
  zone_color_min_n: 30,
}

const objBase = {
  country: 'CZ',
  deal_type: 'sale',
  zone_level: 'municipality',
  zone_source: 'test',
  title: null,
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

// Ряд objects зоны 11 в порядке server-сортировки ppsm_asc (цена за
// м² по возрастанию, NULLS LAST): 201 — 75 000 Kč/m² (с фото:
// card_url приоритетом над list_url/original_url; disposition 2+kk);
// 202 — 150 000 Kč/m² (без фото — заглушка-глиф; DISP_3_KK → 3+kk);
// 203 — без цены (ppsm «—»; фото только original_url — fallback
// photoSrcOf; UNDEFINED — kk не показывается); 204 — без площади
// (ppsm «—»; 0+kk → студия/studio).
const PB63_ROWS = [
  {
    ...objBase,
    id: 201,
    zone_id: 11,
    zone_name: 'Praha 5',
    address: 'Absolutní 1, Praha 5',
    area_sqm: 40,
    rooms: 2,
    price_minor: 300000000,
    attributes: { disposition: '2+kk' },
    cover_photo: {
      ord: 1,
      original_url: 'https://photos.test/201-o.jpg',
      card_url: 'https://photos.test/201-c.jpg',
      list_url: 'https://photos.test/201-l.jpg',
    },
    lat: 50.081,
    lng: 14.43,
  },
  {
    ...objBase,
    id: 202,
    zone_id: 11,
    zone_name: 'Praha 5',
    address: 'Diskrétní 9, Praha 5',
    area_sqm: 62,
    rooms: 3,
    price_minor: 930000000,
    attributes: { disposition: 'DISP_3_KK' },
    cover_photo: null,
    lat: 50.0805,
    lng: 14.4305,
  },
  {
    ...objBase,
    id: 203,
    zone_id: 11,
    zone_name: 'Praha 5',
    address: 'Třetí 12, Praha 5',
    area_sqm: 88,
    rooms: 4,
    price_minor: null,
    attributes: { disposition: 'UNDEFINED' },
    cover_photo: { ord: 1, original_url: 'https://photos.test/203-o.jpg' },
    lat: 50.08,
    lng: 14.431,
  },
  {
    ...objBase,
    id: 204,
    zone_id: 11,
    zone_name: 'Praha 5',
    address: 'Garsonní 4, Praha 5',
    area_sqm: null,
    rooms: 1,
    price_minor: 500000000,
    attributes: { disposition: '0+kk' },
    cover_photo: null,
    lat: 50.0795,
    lng: 14.4315,
  },
]

const FX = {
  map: {
    mode: 'cells',
    total: 123,
    points: [],
    cells: [],
    areas: [],
    districts: DISTS16,
    districts_all: DISTS16,
    regions: [],
    regions_all: [],
    ppsm_stats: PPSM,
  },
}

function mockPB63(page: Page, ppsmReqs: string[]) {
  void page.route('**/tiles.openfreemap.org/**', (route) => {
    if (route.request().url().includes('/styles/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MIN_STYLE) })
    }
    return route.fulfill({ status: 204, body: '' })
  })
  void page.route('**/api/**', (route) => {
    const url = new URL(route.request().url())
    const p = url.pathname.replace(/\/+$/, '')
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    if (p.endsWith('/api/meta')) return json(META16)
    if (p.endsWith('/api/geocode')) return json(GEO)
    if (p.endsWith('/api/objects/map')) return json(FX.map)
    if (p.includes('/api/zones/geojson')) return json(MUNI16)
    const zm = /^\/api\/zones\/(\d+)$/.exec(p)
    if (zm) return json(Number(zm[1]) === 12 ? ZONE12 : ZONE11)
    if (p.endsWith('/api/objects')) {
      // Запрос полного ряда зоны (PB-63) — захват URL для проверки
      // sort=ppsm_asc / per_page=200 / zone_id.
      if (url.searchParams.get('sort') === 'ppsm_asc') ppsmReqs.push(route.request().url())
      if (url.searchParams.get('zone_id') === '12') {
        return json({ total: 0, page: 1, per_page: 200, objects: [] })
      }
      return json({ total: PB63_ROWS.length, page: 1, per_page: 200, objects: PB63_ROWS })
    }
    const m = /^\/api\/objects\/(\d+)$/.exec(p)
    if (m) {
      const row = PB63_ROWS.find((o) => o.id === Number(m[1]))
      return json(row ?? { ...objBase, id: Number(m[1]), address: null, area_sqm: null })
    }
    return route.fulfill({ status: 404, body: 'no' })
  })
}

async function openMap(page: Page, testInfo: TestInfo): Promise<void> {
  pinLocale(page, testInfo)
  mockPB63(page, [])
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

// computed-style одного свойства у первого совпавшего элемента.
async function cssOf(page: Page, selector: string, prop: string): Promise<string> {
  return page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop)
}

// Открыть панель зоны кликом по estimate-пину зоны 11 (прецедент
// PB-23 openSidebar: ожидание стабильности пина + ретрай force —
// гонки начальной zoom-анимации).
async function openZonePanel(page: Page): Promise<void> {
  await expect(page.locator('.map-pin-estimate')).toHaveCount(1, { timeout: 20_000 })
  const pin = page.locator('.map-pin-estimate').first()
  await expect
    .poll(
      async () => {
        const a = await pin.boundingBox()
        await page.waitForTimeout(150)
        const b = await pin.boundingBox()
        return !!a && !!b && Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1
      },
      { timeout: 15_000, message: 'пин зоны не стабилен (анимация карты не завершилась)' },
    )
    .toBe(true)
  let opened = false
  for (let attempt = 1; attempt <= 3 && !opened; attempt++) {
    await pin.click({ force: true, timeout: 5_000 })
    opened = await page
      .locator('.map-sidebar')
      .waitFor({ state: 'visible', timeout: attempt === 1 ? 10_000 : 5_000 })
      .then(() => true)
      .catch(() => false)
  }
  expect(opened, 'панель зоны не открылась после клика по estimate-пину').toBe(true)
  await expect(page.locator('.map-sidebar-title')).toHaveText('Praha 5', { timeout: 10_000 })
}

test.describe('PB-63 — список объектов зоны в панели района', () => {
  // Ось 1: состав строки (микрофото/адрес/kk/метраж/цена за м²),
  // порядок = server-сортировка ppsm_asc, mobile-модель (thumbnail
  // 32px, адрес ellipsis, цена за м² справа, tap ≥44px) и запрос
  // sort=ppsm_asc&per_page=200&zone_id=11.
  test('PB63-1: строки списка — состав, порядок ppsm_asc, mobile-модель', async ({ page }, testInfo) => {
    const ppsmReqs: string[] = []
    pinLocale(page, testInfo)
    mockPB63(page, ppsmReqs)
    await page.goto('/')
    await page.waitForSelector('.map-canvas', { timeout: 20_000 })
    await page.waitForTimeout(2000)
    await openZonePanel(page)

    // Якорь секции «в»: счётчик активных (моки: 4 active-объекта).
    await expect(page.locator('.map-sidebar-h5').nth(0)).toHaveText('Počet aktivních nabídek: 4')

    // Список на месте; строк ровно 4 (все объекты, без капа).
    const list = page.locator('.map-zone-objects')
    await expect(list).toHaveCount(1)
    const rows = page.locator('.map-zone-object-row')
    await expect(rows).toHaveCount(4)

    // Порядок = порядок API (server ppsm_asc): клиент не пересортирует.
    const sqm = testInfo.project.name.endsWith('-ru') ? 'м²' : 'm²'
    expect(await page.locator('.map-zone-object-address').allTextContents()).toEqual([
      'Absolutní 1, Praha 5',
      'Diskrétní 9, Praha 5',
      'Třetí 12, Praha 5',
      'Garsonní 4, Praha 5',
    ])

    // Строка 1: фото = card_url (приоритет photoSrcOf); thumbnail
    // 32×32 (mobile ≤32px); kk «2+kk» (PB-20); площадь 40 м²;
    // цена за м² 75 000 (300 000 000/40; символ валюты — Intl
    // «CZK» в обеих локалях, прецедент list.spec).
    const thumb1 = rows.nth(0).locator('img.map-zone-object-thumb')
    await expect(thumb1).toHaveAttribute('src', 'https://photos.test/201-c.jpg')
    expect(await cssOf(page, '.map-zone-object-thumb', 'width')).toBe('32px')
    expect(await cssOf(page, '.map-zone-object-thumb', 'height')).toBe('32px')
    const facts1 = rows.nth(0).locator('.map-zone-object-facts')
    await expect(facts1).toContainText('2+kk')
    await expect(facts1).toContainText(new RegExp(`40\\s*${sqm}`))
    const ppsm1 = rows.nth(0).locator('.map-zone-object-ppsm')
    // Разделитель тысяч — по локали (ru: NBSP, en: запятая);
    // единица — суффикс по локали (прецедент list.spec: /\/м²|\/m²/).
    await expect(ppsm1).toContainText(/75[\s,]000/)
    await expect(ppsm1).toContainText(new RegExp(`/${sqm}$`))

    // Строка 2: без фото — заглушка-глиф (svg); DISP_3_KK → 3+kk.
    const thumb2 = rows.nth(1).locator('.map-zone-object-thumb--empty')
    await expect(thumb2).toBeVisible()
    await expect(thumb2.locator('svg')).toHaveCount(1)
    await expect(rows.nth(1).locator('.map-zone-object-facts')).toContainText('3+kk')
    await expect(rows.nth(1).locator('.map-zone-object-ppsm')).toContainText(/150[\s,]000/)

    // Строка 3: фото только original_url — fallback photoSrcOf;
    // UNDEFINED — kk не показывается; без цены — ppsm «—».
    await expect(rows.nth(2).locator('img.map-zone-object-thumb')).toHaveAttribute(
      'src',
      'https://photos.test/203-o.jpg',
    )
    await expect(rows.nth(2).locator('.map-zone-object-facts')).not.toContainText('+kk')
    await expect(rows.nth(2).locator('.map-zone-object-ppsm')).toHaveText('—')

    // Строка 4: 0+kk → локальная лексика «студия»/«studio»; без
    // площади — ppsm «—».
    await expect(rows.nth(3).locator('.map-zone-object-facts')).toContainText(
      testInfo.project.name.endsWith('-ru') ? 'студия' : 'studio',
    )
    await expect(rows.nth(3).locator('.map-zone-object-ppsm')).toHaveText('—')

    // Mobile-модель: адрес ellipsis; цена за м² справа от адресного
    // блока; tap-цель строки ≥44px.
    expect(await cssOf(page, '.map-zone-object-address', 'text-overflow')).toBe('ellipsis')
    expect(await cssOf(page, '.map-zone-object-address', 'white-space')).toBe('nowrap')
    const addrBox = await page.locator('.map-zone-object-address').first().boundingBox()
    const ppsmBox = await ppsm1.boundingBox()
    expect(addrBox && ppsmBox && ppsmBox.x).toBeGreaterThan(addrBox.x)
    const rowBox = await rows.first().boundingBox()
    expect(rowBox && rowBox.height).toBeGreaterThanOrEqual(44)

    // Запрос полного ряда: zone_id=11, per_page=200, sort=ppsm_asc.
    expect(ppsmReqs.length).toBeGreaterThanOrEqual(1)
    const q = new URL(ppsmReqs[0]).searchParams
    expect(q.get('zone_id')).toBe('11')
    expect(q.get('per_page')).toBe('200')
    expect(q.get('sort')).toBe('ppsm_asc')
  })

  // Ось 2: клик по строке — открытие колонки объекта (openObject —
  // общий обработчик PB-46/58/62: шторка объекта с адресом).
  test('PB63-2: клик по строке открывает колонку объекта', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await openZonePanel(page)
    await page.locator('.map-zone-object-row').first().click()
    await expect(page.locator('.map-sheet')).toBeVisible({ timeout: 10_000 })
    await expect(page.locator('.map-sheet-obj .map-sidebar-title')).toHaveText('Absolutní 1, Praha 5')
  })

  // Ось 3: пустая зона (зона 12 — deep-link, пинов нет) — empty-state
  // вместо списка; сам список отсутствует.
  test('PB63-3: пустая зона — empty-state', async ({ page }, testInfo) => {
    pinLocale(page, testInfo)
    mockPB63(page, [])
    await page.goto('/#/map?lat=50.08&lng=14.43&zoom=16&zone=12')
    await page.waitForSelector('.map-canvas', { timeout: 20_000 })
    await expect(page.locator('.map-sidebar')).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('.map-sidebar-title')).toHaveText('Praha 6', { timeout: 10_000 })
    await expect(page.locator('.map-zone-objects')).toHaveCount(0)
    const empty = page.locator('.map-zone-objects-empty')
    await expect(empty).toBeVisible({ timeout: 10_000 })
    await expect(empty).toContainText(
      testInfo.project.name.endsWith('-ru') ? 'В зоне пока нет объектов' : 'No objects in this zone yet',
    )
  })
})