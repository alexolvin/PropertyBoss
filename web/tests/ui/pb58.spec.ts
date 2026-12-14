// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-14
// PB-58 — приёмочные тесты директивы владельца (14.12): открытие
// района/объекта с карты НЕ закрывает карту полноэкранным видом — все
// свойства выводятся в боковую панель (зона/объект) или mid-шторку
// (mobile), карта остаётся видимой и интерактивной; свойства
// показываются ПОЛНОСТЬЮ, без «Podrobnosti»/обрезки (свёрнутые
// характеристики, ссылка на полноэкранный объект/зону).
// Директива владельца 14.12 (уточнение): тесты дополнительно фиксируют
//  (а) ассерты полей из API-модели — значения makeObjItem/ZONE11
//      (цена, отклонение, площадь, комнаты, продавец, модель, статус,
//      адрес, зона; статистика зоны: медиана/средняя/цена-м²/объекты/
//      тренд) рендерятся в панели, а не заглушки;
//  (б) отсутствие полноэкранного покрытия: ни один видимый элемент с
//      position:fixed не накрывает ≥90% вьюпорта, и верхний элемент в
//      открытой точке карты — сама карта (elementFromPoint ∈ .map-canvas);
//  (в) отсутствие «Podrobnosti»/«Zobrazit více».
// Приёмка:
// 1. пин объекта (mobile): mid-шторка с панелью полных свойств — все
//    секции objectDetails.tsx, без controls-обрезки; модала/scrim нет,
//    карта видна; URL без #/objects/…;
// 2. полигон района (z14 — PB-29: municipal-заливка видна, пинов нет):
//    боковая панель зоны — полная статистика («Průměrná cena»), без
//    ссылки «Podrobnosti»; панель additive (уже вьюпорта), карта видна;
//    URL — additive zone=…, без #/zones/…;
// 3. пин объекта (desktop xl): колонка 464px — карта видна справа от
//    колонки, scrim нет; полные свойства внутри; URL без #/objects/…;
// 4. строка списка (mobile): строка — button, открывает mid-шторку с
//    панелью полных свойств; перехода к полноэкранному объекту нет.
// Мок-слой — как в PB-21/PB-26/PB-46 (перехват **/api/** и tiles;
// municipal-полигоны вокруг центра Праги; z16 — пины зон + per-object
// круг; z14 — только заливка полигонов).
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

// PB-10 (пункт 2): нижняя панель opt-in — включаем чекбоксом «Panel
// seznamu» в поповере «Vrstvy» перед сценариями со шторкой.
async function enableSheet(page: Page) {
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.locator('.map-layers').getByLabel('Panel seznamu').check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
}

// Нормализация текста для ассертов полей, независимых от локали:
// разделители разрядов (ru «7 500 000», en «7,500,000») и десятичная
// точка/запятая (процент «+28,9 %»/«+28.9%») — снятие даёт последовательность
// цифр; значение поля модели (750000000 minor → 7 500 000) опознаётся в
// любом локальном оформлении.
const digitsOf = (s: string) => s.replace(/[\s\u00a0,.]/g, '')

// Директива 14.12 «карта видна и интерактивна»: в сценарии с открытой
// панелью ни один видимый элемент с position:fixed не накрывает ≥90%
// вьюпорта. Холст карты — absolute (PB-6 full-bleed), колонка 464px
// (PB-46), шторка ≤42dvh — ни один не даёт full-screen-оверхлей;
// onboarding-диалог и filter-backdrop в сценарии закрыты.
async function expectNoFullscreenCover(page: Page) {
  const covers = await page.evaluate(() => {
    const vw = window.innerWidth
    const vh = window.innerHeight
    const bad: string[] = []
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el)
      if (cs.position !== 'fixed') continue
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) continue
      const r = el.getBoundingClientRect()
      if (r.width >= vw * 0.9 && r.height >= vh * 0.9) bad.push(el.tagName)
    }
    return bad
  })
  expect(covers, 'нет fixed-элемента, накрывающего ≥90% вьюпорта').toEqual([])
}

// Директива 14.12 «карта видна и интерактивна» (mobile-шторка): открытая
// точка карты вычисляется из фактических rect'ов — полоса под хромом
// (низ шапки/легенды) и над открытой панелью (шторка; pill «Hledat v této
// oblasti» после движения карты сидит поверх шторки — его верх граница
// полосы). Пустая полоса = карта целиком закрыта = нарушение директивы.
// x — середина левого поля (pill mx-auto; правые контролы у правого края).
// Легитимный чром (pointer-events-none легенда, pill) покрытием не считается.
async function expectMapTopInOpenBand(page: Page) {
  const info = await page.evaluate(() => {
    const vw = window.innerWidth
    const rect = (sel: string): DOMRect | null => {
      const el = document.querySelector(sel)
      return el ? el.getBoundingClientRect() : null
    }
    const header = rect('.map-header-panel')
    const legend = rect('.map-grad-pill')
    const pill =
      [...document.querySelectorAll('button')].find((b) =>
        (b.textContent ?? '').includes('Hledat v této oblasti'),
      )?.getBoundingClientRect() ?? null
    const sheet = rect('.map-sheet')
    const yTop = Math.max(header?.bottom ?? 0, legend?.bottom ?? 0) + 4
    const yBot = Math.min(pill?.top ?? Infinity, sheet?.top ?? Infinity) - 4
    if (yBot <= yTop) {
      return { inMap: false, desc: `открытая полоса пуста: yTop=${yTop}, yBot=${yBot}` }
    }
    const x = pill ? pill.left / 2 : vw / 2
    const y = (yTop + yBot) / 2
    const el = document.elementFromPoint(x, y)
    if (!el) return { inMap: false, desc: 'null' }
    const r = el.getBoundingClientRect()
    const cls = typeof el.className === 'string' ? el.className.split(' ').slice(0, 3).join('.') : ''
    return {
      inMap: !!el.closest('.map-canvas'),
      desc: `${el.tagName}.${cls} @ [${Math.round(r.x)};${Math.round(r.y)};${Math.round(r.width)}×${Math.round(r.height)}]`,
    }
  })
  expect(info.inMap, `карта верхний элемент в открытой полосе; верхний: ${info.desc}`).toBe(true)
}

// Карта видна и интерактивна: верхний элемент (elementFromPoint) в
// открытой точке карты — карта сама (внутри .map-canvas); любой оверлей
// (модал/scrim/вуаль) сделал бы closest('.map-canvas') ложным.
// Точка задаётся явно (desktop-колонка; полоса правее контролов зоны).
async function expectMapTopAt(page: Page, fx: number, fy: number) {
  const info = await page.evaluate(
    ({ fx, fy }) => {
      const el = document.elementFromPoint(window.innerWidth * fx, window.innerHeight * fy)
      if (!el) return { inMap: false, desc: 'null' }
      const r = el.getBoundingClientRect()
      const cls = typeof el.className === 'string' ? el.className.split(' ').slice(0, 3).join('.') : ''
      return {
        inMap: !!el.closest('.map-canvas'),
        desc: `${el.tagName}.${cls} @ [${Math.round(r.x)};${Math.round(r.y)};${Math.round(r.width)}×${Math.round(r.height)}]`,
      }
    },
    { fx, fy },
  )
  expect(
    info.inMap,
    `верхний элемент в точке (${fx};${fy}) — карта (.map-canvas); верхний: ${info.desc}`,
  ).toBe(true)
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
// пинов нет (ZONE_PIN_MIN_ZOOM = 15) — клик по fill-полигону (PB58-2).
const META14 = {
  ...META16,
  map: { ...META16.map, default_zoom: 14 },
}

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

const DISTS16 = [
  { zone_id: 11, count: 120, dev_class: 'above', mixed: false, ppsm_minor: 15000000, avg_price_minor: null },
  { zone_id: 12, count: 3, dev_class: 'near', mixed: false, ppsm_minor: 9000000, avg_price_minor: null },
  { zone_id: 13, count: 0, dev_class: null, mixed: false, ppsm_minor: null, avg_price_minor: null },
]

// Муниципальная геометрия: три маленьких полигона вокруг центра
// (прецедент PB-21/PB-26R): центроид зоны 11 = (14.43, 50.081).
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

// Карточка зоны 11 (боковая панель PB58-2): полная статистика —
// медиана + средняя цена рядом (PB-58), тренд, количество.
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

// Полная карточка объекта (GET /api/objects/<id>): панель PB-58
// рендерит все секции objectDetails.tsx (оценка, цена, статус, уход с
// рынка, характеристики, расположение, продавец, объявления, служебные
// — без описания и фото секция «Описание» не рендерится).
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

function mockPB58(page: Page, meta: typeof META16) {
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
  mockPB58(page, meta)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

// Ассерты полей API-модели объекта 201 в панели (PB58-1/PB58-3/PB58-4 —
// один и тот же ObjectDetailSections): значения из makeObjItem, а не
// заглушки. Локаль-независимые: цифры — после digitsOf, лексика — точная.
async function expectObjectModelFields(panel: import('@playwright/test').Locator) {
  const text = (await panel.textContent()) ?? ''
  const flat = digitsOf(text)
  // Цена: price_minor 750 000 000 → 7 500 000 (любая локальная группировка).
  expect(flat, 'цена из модели (7 500 000)').toContain('7500000')
  // Отклонение оценки: valuation.price_deviation 0.289 → «+28,9 %»/«+28.9%».
  expect(flat, 'отклонение из модели (+28,9 %)').toContain('+289')
  // Площадь: area_sqm 62 (рубрика м²/m² по локали).
  expect(text, 'площадь из модели (62 м²/m²)').toMatch(/62\s?(м²|m²)/)
  // Комнаты: rooms 3 («3 комн.»/«3 rooms»).
  expect(text, 'комнаты из модели (3)').toMatch(/3\s?(комн\.|rooms)/)
  // Год постройки: attributes.year_built 1978.
  await expect(panel.getByText('1978')).toBeVisible()
  // Продавец: seller_name (в связке с seller_type).
  await expect(panel.getByText('Test Reality')).toBeVisible()
  // Модель оценки: valuation.model_version.
  await expect(panel.getByText('hedonic-ridge-v5')).toBeVisible()
  // Статус: status 'active' → «Aktivní» (cz-фикс StatusSection).
  await expect(panel.getByText('Aktivní', { exact: true })).toBeVisible()
  // Адрес: address (шапка панели, cleanAddress).
  await expect(panel.locator('h4')).toContainText('Výstaviště 391')
  // Зона: zone_name (LocationSection, без ссылки — zoneLink=false).
  await expect(panel.getByText('Praha 5', { exact: true })).toBeVisible()
}

test.describe('PB-58 — свойства без полноэкранного покрытия карты', () => {
  // Пункт 1: пин объекта (mobile) — mid-шторка с панелью полных
  // свойств; модала/scrim нет, карта видна и интерактивна; обрезки
  // («Podrobnosti», «Zobrazit více») нет; URL без полноэкранного перехода.
  test('PB58-1: mobile — пин → mid-шторка с полными свойствами', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await expect(page.locator('.map-pin-round')).toHaveCount(1, { timeout: 20_000 })
    await page.locator('.map-pin-round').first().click()
    await expect(page.locator('.map-sheet')).toBeVisible({ timeout: 10_000 })
    const panel = page.locator('.map-sheet-obj')
    await expect(panel).toBeVisible()
    // Свойства ПОЛНОСТЬЮ: все секции objectDetails.tsx (оценка, цена,
    // статус, уход с рынка, характеристики, расположение, продавец,
    // объявления, служебные).
    expect((await panel.locator('h2').allTextContents()).length).toBeGreaterThanOrEqual(8)
    await expect(panel.locator('.price-now')).toBeVisible()
    await expect(panel.getByText('Stav', { exact: true })).toBeVisible()
    // Поля API-модели (директива 14.12: свойства из модели, не заглушки).
    await expectObjectModelFields(panel)
    // Без «подробнее»/обрезки: ни ссылки «Podrobnosti», ни controls
    // «Zobrazit více».
    await expect(panel.getByText('Podrobnosti', { exact: true })).toHaveCount(0)
    await expect(panel.locator('.map-sidebar-btn-more')).toHaveCount(0)
    // Карта остаётся видимой: полноэкранного покрытия (модал/scrim) нет.
    await expect(page.locator('.map-obj-modal')).toHaveCount(0)
    await expect(page.locator('.map-obj-scrim')).toHaveCount(0)
    await expect(page.locator('.map-canvas')).toBeVisible()
    // Директива 14.12: карта видна и интерактивна — нет fixed-оверхлея
    // на вьюпорт; верхний элемент в открытой полосе (под хромом и
    // легендой, над шторкой) — карта.
    await expectNoFullscreenCover(page)
    await expectMapTopInOpenBand(page)
    // URL-честность: перехода к полноэкранному объекту нет.
    await expect(page).not.toHaveURL(/#\/objects\//)
  })

  // Пункт 4: строка списка — button (PB-58): открывает mid-шторку с
  // панелью полных свойств; перехода к #/objects/<id> нет.
  test('PB58-4: mobile — строка списка → mid-шторка с панелью', async ({ page }, testInfo) => {
    pinLocale(page, testInfo)
    mockPB58(page, META16)
    await page.goto('/')
    await page.waitForSelector('.map-search input', { timeout: 20_000 })
    // PB-10 (пункт 2): шторка opt-in — включаем чекбоксом в поповере.
    await enableSheet(page)
    await page.waitForSelector('.sheet-handle', { timeout: 20_000 })
    await page.locator('.sheet-handle').click() // collapsed → mid
    await page.locator('.sheet-handle').click() // mid → expanded
    await page.waitForSelector('.sheet-list button.row', { timeout: 20_000 })
    await page.locator('.sheet-list button.row').first().click()
    // Строка — button: mid-шторка с панелью полных свойств.
    await expect(page.locator('.map-sheet')).toHaveClass(/mid/)
    const panel = page.locator('.map-sheet-obj')
    await expect(panel).toBeVisible()
    expect((await panel.locator('h2').allTextContents()).length).toBeGreaterThanOrEqual(8)
    // Поля API-модели в панели шторки.
    await expectObjectModelFields(panel)
    await expect(page.locator('.map-obj-modal')).toHaveCount(0)
    // Карта видна и интерактивна (та же проверка, что PB58-1): после
    // flyTo над шторкой появляется pill «Hledat v této oblasti» —
    // открытая полоса пересчитывается из фактических rect'ов.
    await expectNoFullscreenCover(page)
    await expectMapTopInOpenBand(page)
    await expect(page).not.toHaveURL(/#\/objects\//)
  })
})

test.describe('PB-58 — район (клик по полигону)', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  // Пункт 2: клик по fill-полигону района (z14 — PB-29: заливка
  // municipal видна, пинов нет) — боковая панель зоны: полная
  // статистика, без «Podrobnosti»; панель additive (карта видна);
  // URL — additive zone=…, без #/zones/….
  test('PB58-2: полигон → боковая панель зоны, карта видна', async ({ page }, testInfo) => {
    pinLocale(page, testInfo)
    mockPB58(page, META14)
    await page.goto('/')
    await page.waitForSelector('.map-canvas', { timeout: 20_000 })
    await page.waitForTimeout(2000)
    const vp = page.viewportSize()!
    // Центр вьюпорта = центр карты [14.43, 50.08] — внутри полигона
    // зоны 11 (50.078…50.084); смещение +20px вниз — внутри (прецедент
    // PB26-R3).
    await page.mouse.click(Math.round(vp.width / 2), Math.round(vp.height / 2) + 20)
    const sidebar = page.locator('.map-sidebar')
    await expect(sidebar).toBeVisible({ timeout: 10_000 })
    // Статистика полна: средняя цена рядом с медианой (PB-58).
    await expect(sidebar).toContainText('Průměrná cena')
    // Поля API-модели зоны 11 (ZONE11): название, медиана, средняя,
    // цена/м², количество, тренд — значения из модели, не заглушки.
    await expect(sidebar.locator('h4')).toContainText('Praha 5')
    const sbText = digitsOf((await sidebar.textContent()) ?? '')
    expect(sbText, 'медиана из модели (75 000 000)').toContain('75000000')
    expect(sbText, 'средняя из модели (90 000 000)').toContain('90000000')
    expect(sbText, 'объектов из модели (120)').toContain('120')
    await expect(sidebar).toContainText(/150\s?tis\./)
    await expect(sidebar).toContainText('↓ 25 %')
    // Ссылки «Podrobnosti» и controls «Zobrazit více» нет — перехода к
    // полноэкранной зоне нет, обрезки нет.
    await expect(sidebar.locator('.map-sidebar-link')).toHaveCount(0)
    await expect(sidebar.locator('.map-sidebar-btn-more')).toHaveCount(0)
    // Карта остаётся видимой: панель additive (уже вьюпорта), canvas
    // на месте.
    const sb = await sidebar.boundingBox()
    expect(sb).not.toBeNull()
    expect(sb!.width).toBeLessThan(vp.width)
    await expect(page.locator('.map-canvas')).toBeVisible()
    // Директива 14.12: карта видна и интерактивна — нет fixed-оверхлея;
    // верхний элемент в открытой точке (полоса между поиском и верхом
    // панели, слева от legend-пилюли) — карта.
    await expectNoFullscreenCover(page)
    await expectMapTopAt(page, 0.25, (sb!.y - 24) / vp.height)
    // URL: additive-параметр зоны; полноэкранного перехода #/zones/… нет.
    await expect(page).toHaveURL(/zone=11/)
    await expect(page).not.toHaveURL(/#\/zones\//)
  })
})

test.describe('PB-58 — объект на desktop (колонка)', () => {
  // Пункт 3: пин объекта на xl — колонка 464px; карта видна справа от
  // колонки (canvas шире колонки), scrim/модал нет; свойства полные.
  test('PB58-3: desktop — колонка: карта видна справа, scrim нет', async ({ page }, testInfo) => {
    await openMap(page, testInfo, META16)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.waitForTimeout(300)
    await page.locator('.map-pin-round').first().click()
    const col = page.locator('.map-obj-column')
    await expect(col).toBeVisible({ timeout: 10_000 })
    const cb = await col.boundingBox()
    expect(cb).not.toBeNull()
    expect(Math.round(cb!.x)).toBe(0)
    expect(Math.round(cb!.width)).toBe(464)
    // Карта видна справа от колонки: canvas простирается шире колонки.
    const vb = await page.locator('.map-canvas').boundingBox()
    expect(vb).not.toBeNull()
    expect(vb!.width).toBeGreaterThan(464)
    // Полноэкранного покрытия нет: scrim/модал закрыты (PB-58).
    await expect(page.locator('.map-obj-scrim')).toHaveCount(0)
    await expect(page.locator('.map-obj-modal')).toHaveCount(0)
    // Свойства ПОЛНОСТЬЮ: все секции; без «Podrobnosti».
    expect((await col.locator('h2').allTextContents()).length).toBeGreaterThanOrEqual(8)
    await expect(col.getByText('Podrobnosti', { exact: true })).toHaveCount(0)
    // Поля API-модели в колонке.
    await expectObjectModelFields(col)
    // Директива 14.12: карта видна и интерактивна — нет fixed-оверхлея
    // на вьюпорт (колонка fixed, но 464px), верхний элемент в открытой
    // точке справа от колонки — карта.
    await expectNoFullscreenCover(page)
    await expectMapTopAt(page, 0.66, 0.5)
    // URL-честность: перехода к полноэкранному объекту нет.
    await expect(page).not.toHaveURL(/#\/objects\//)
  })
})