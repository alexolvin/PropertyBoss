// Last modified: 2026-12-12
// PB-22 §3 — сайдбар свойств := Valuo object-структура (секции а–ж
// task-22-design §3). PB-32: «Sdílet» (копирование deep-link + toast)
// и empty-state «Historie prodejů» := формулировка Valuo с иконкой.
// PB-33: heart «Oblíbené» — первая icon-кнопка секции адреса; локальное
// избранное зон (pb.favoriteZones + aria-pressed + toast).
// PB-34: header-heart → поповер избранного (список зон + переход);
// локальный аналог login-gated heart Valuo (probe4/probe5).
// Приёмка:
// 1. Панель white #FFF + тень Valuo; адрес h4 24px/500 #0F2830 + p
//    14px/500 #728890 (grey-green); close 44×44 white radius-8 +
//    dark-teal #014751 (mobile — PB-60 D-06); footer-атрибуция
//    «PropertyBoss © 2026»
//    14px #9BB9C4 right; без атрибутов объекта — disabled
//    «Doplnit údaje»;
// 2. Chip-заголовки секций 28×28 rounded-8: red #FF7585
//    «Počet aktivních nabídek: N», yellow #FFEEB4 «Historie prodejů» +
//    empty-state card grey-light #E5EBF2, violet #D2C4FB
//    «Vlastnosti nemovitosti», grey #E5EBF2 «Statistiky»; h5
//    16px/700 #0F2830;
// 3. Skeleton «Nahrávám ...» пока карточка зоны грузится (delay-мок);
//    таблица свойств: чешские лейблы фиксированы вне локали, значения —
//    i18n (прецедент fmtExtra ObjectPage); PB-58: атрибуты ПОЛНОСТЬЮ
//    (cap 4 и «Zobrazit více/méně» закрыты директивой 14.12).
// Мок-слой — как в PB-21/PB-22 (перехват **/api/** и tiles; три
// municipal-полигона вокруг центра Праги при z16).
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
  median_price_minor: 75000000,
  avg_price_minor: 90000000,
  avg_ppsm_minor: 15000000,
  currency: 'CZK',
  trend_down_share: 0.25,
  trend_reason: null,
  trend_n: 40,
  zone_color_min_n: 30,
}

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

// Объекты зоны 11: у первого — набор атрибутов extract-пайплайна
// (ключи SIDEBAR_ATTR_KEYS): строки проходят i18n-маппинг val_*/yes/no,
// числа — passthrough.
const objAttrs = {
  building_material: 'cihlova',
  year_built: 1938,
  floors: 4,
  energy_class: 'D',
  has_elevator: 'ano',
}

const makeObjs = (withAttrs: boolean) => ({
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
      attributes: withAttrs ? objAttrs : null,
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

interface MockOpts {
  // Атрибуты у первого объекта (таблица «Vlastnosti nemovitosti»).
  withAttrs?: boolean
  // Задержка ответа /api/zones/* — для проверки skeleton «Nahrávám ...».
  zoneDelayMs?: number
}

function mockPB23(page: Page, meta: typeof META16, opts: MockOpts = {}) {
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
    if (/^\/api\/zones\/\d+$/.test(p)) {
      if (opts.zoneDelayMs) await new Promise((r) => setTimeout(r, opts.zoneDelayMs))
      return json(ZONE11)
    }
    if (p.endsWith('/api/objects')) return json(makeObjs(opts.withAttrs === true))
    return route.fulfill({ status: 404, body: 'no' })
  })
}

async function openMap(page: Page, testInfo: TestInfo, opts: MockOpts = {}): Promise<void> {
  pinLocale(page, testInfo)
  mockPB23(page, META16, opts)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

// computed-style одного свойства у первого совпавшего элемента.
async function cssOf(page: Page, selector: string, prop: string): Promise<string> {
  return page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop)
}

// Открыть сайдбар кликом по estimate-пину (первый = зона 11).
// Две гонки, обе воспроизведены трейсами (.a/reports/
// pb34_popover_overlap_2026-12-13):
// 1) Пин движется во время начальной zoom-анимации карты (box осциллирует
//    y=107↔0); под нагрузкой гейта клик (или guard-hit-target) попадает в
//    середину анимации — промах или блокировка. Фикс: ждём стабильность
//    пина (два равных boundingBox подряд, 150 мс) до клика.
// 2) На 320 px покоящийся estimate-пин ГЕОМЕТРИЧЕСКИ перекрыт поповером
//    избранного (pin 96,107,127×28 vs pop 52,60,256×94; elementFromPoint в
//    центре пина = empty-state поповера). Пока поповер открыт, «клик по пину»
//    физически бьёт в поповер — поведение продукта а11y-корректно (поповер
//    сверху), поэтому вызывающий тест закрывает поповер явным кликом вне до
//    openSidebar (закрытие по клику вне проверяется в PB34-1).
// Ретрай с force — страховка от остаточных гонок; финальные assertions
// (сайдбар видим, заголовок) — строгие.
async function openSidebar(page: Page): Promise<void> {
  await expect(page.locator('.map-pin-estimate')).toHaveCount(2, { timeout: 20_000 })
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
  let opened = false
  for (let attempt = 1; attempt <= 3 && !opened; attempt++) {
    await pin.click({ force: true, timeout: 5_000 })
    opened = await page
      .locator('.map-sidebar')
      .waitFor({ state: 'visible', timeout: attempt === 1 ? 10_000 : 5_000 })
      .then(() => true)
      .catch(() => false)
  }
  expect(opened, 'сайдбар не открылся после клика по estimate-пину (openSidebar)').toBe(true)
  await expect(page.locator('.map-sidebar-title')).toHaveText('Praha 5', { timeout: 10_000 })
}

test.describe('PB-22 §3 — сайдбар Valuo object-структура', () => {
  // Пункт 1: панель white + тень; адрес h4 24/500 #0F2830 + p 14/500
  // #728890; close 44×44 white #014751 (mobile — PB-60 D-06);
  // footer-атрибуция; без атрибутов объекта — disabled «Doplnit
  // údaje».
  test('PB23-1: структура панели — адрес, close, footer, доп. данные', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await openSidebar(page)
    // Панель: white + тень Valuo (rgba(15,40,48,…)).
    expect(await cssOf(page, '.map-sidebar', 'background-color')).toBe('rgb(255, 255, 255)')
    expect(await cssOf(page, '.map-sidebar', 'box-shadow')).toContain('rgba(15, 40, 48')
    // Адрес: h4 24px/500 #0F2830 + p 14px/500 #728890.
    expect(await cssOf(page, '.map-sidebar-title', 'font-size')).toBe('24px')
    expect(await cssOf(page, '.map-sidebar-title', 'font-weight')).toBe('500')
    expect(await cssOf(page, '.map-sidebar-title', 'color')).toBe('rgb(15, 40, 48)')
    expect(await cssOf(page, '.map-sidebar-address', 'font-size')).toBe('14px')
    expect(await cssOf(page, '.map-sidebar-address', 'font-weight')).toBe('500')
    expect(await cssOf(page, '.map-sidebar-address', 'color')).toBe('rgb(114, 136, 144)')
    // PB-58: под адресом — zoneMeta-строка (второй .map-sidebar-address);
    // адрес — первый элемент.
    await expect(page.locator('.map-sidebar-address').first()).toHaveText('Výstaviště 391, Praha 7 - Bubeneč')
    // Close: white, radius 8, dark-teal #014751 (Valuo); 44×44 на
    // mobile (PB-60 D-06 — tap-таргет ≥44; Valuo-эталон 40×40 =
    // desktop-вид, гейт-проекты все mobile).
    expect(await cssOf(page, '.map-sidebar-close', 'width')).toBe('44px')
    expect(await cssOf(page, '.map-sidebar-close', 'height')).toBe('44px')
    expect(await cssOf(page, '.map-sidebar-close', 'background-color')).toBe('rgb(255, 255, 255)')
    expect(await cssOf(page, '.map-sidebar-close', 'border-radius')).toBe('8px')
    expect(await cssOf(page, '.map-sidebar-close', 'color')).toBe('rgb(1, 71, 81)')
    await expect(page.locator('.map-sidebar-close')).toHaveAttribute('aria-label', 'Zavřít')
    // Footer-атрибуция: 14px #9BB9C4 right.
    expect(await cssOf(page, '.map-sidebar-footer', 'font-size')).toBe('14px')
    expect(await cssOf(page, '.map-sidebar-footer', 'color')).toBe('rgb(155, 185, 196)')
    expect(await cssOf(page, '.map-sidebar-footer', 'text-align')).toBe('right')
    await expect(page.locator('.map-sidebar-footer')).toHaveText('PropertyBoss © 2026')
    // Без атрибутов — disabled «Doplnit údaje» (Valuo disabled-state).
    const doplnit = page.locator('.map-sidebar-btn-link')
    await expect(doplnit).toHaveText('Doplnit údaje')
    await expect(doplnit).toBeDisabled()
  })

  // Пункт 2: chip-заголовки секций 28×28 rounded-8 — red «Počet
  // aktivních nabídek», yellow «Historie prodejů» + empty-state card,
  // violet «Vlastnosti nemovitosti», grey «Statistiky»; h5 16/700.
  test('PB23-2: chip-секции — палитра Valuo и h5-типографика', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await openSidebar(page)
    // Chip: 28×28, rounded-8 (Valuo rounded-[8px]).
    expect(await cssOf(page, '.map-sidebar-chip', 'width')).toBe('28px')
    expect(await cssOf(page, '.map-sidebar-chip', 'height')).toBe('28px')
    expect(await cssOf(page, '.map-sidebar-chip', 'border-radius')).toBe('8px')
    // h5: 16px/700 #0F2830 (Valuo font-bold 16px).
    expect(await cssOf(page, '.map-sidebar-h5', 'font-size')).toBe('16px')
    expect(await cssOf(page, '.map-sidebar-h5', 'font-weight')).toBe('700')
    expect(await cssOf(page, '.map-sidebar-h5', 'color')).toBe('rgb(15, 40, 48)')
    // в — red chip #FF7585 + white иконка; счётчик активных (моки: 2).
    expect(await cssOf(page, '.map-sidebar-chip--red', 'background-color')).toBe('rgb(255, 117, 133)')
    expect(await cssOf(page, '.map-sidebar-chip--red', 'color')).toBe('rgb(255, 255, 255)')
    await expect(page.locator('.map-sidebar-h5').nth(0)).toHaveText('Počet aktivních nabídek: 2')
    // г — yellow chip #FFEEB4 + empty-state card grey-light; PB-32:
    // формулировка и иконка := Valuo («Nebyly nalezeny žádné záznamy
    // o prodeji», иконка в центрированной card).
    expect(await cssOf(page, '.map-sidebar-chip--yellow', 'background-color')).toBe('rgb(255, 238, 180)')
    expect(await cssOf(page, '.map-sidebar-chip--yellow', 'color')).toBe('rgb(1, 71, 81)')
    await expect(page.locator('.map-sidebar-h5').nth(1)).toHaveText('Historie prodejů')
    await expect(page.locator('.map-sidebar-empty')).toHaveText('Nebyly nalezeny žádné záznamy o prodeji')
    await expect(page.locator('.map-sidebar-empty svg')).toHaveCount(1)
    expect(await cssOf(page, '.map-sidebar-card--grey', 'background-color')).toBe('rgb(229, 235, 242)')
    // д — violet chip #D2C4FB + dark-teal иконка.
    expect(await cssOf(page, '.map-sidebar-chip--violet', 'background-color')).toBe('rgb(210, 196, 251)')
    expect(await cssOf(page, '.map-sidebar-chip--violet', 'color')).toBe('rgb(1, 71, 81)')
    await expect(page.locator('.map-sidebar-h5').nth(2)).toHaveText('Vlastnosti nemovitosti')
    // Statistiky — grey chip #E5EBF2 (PB-специфичная секция в
    // Valuo-структуре) + card grey-light.
    expect(await cssOf(page, '.map-sidebar-chip--grey', 'background-color')).toBe('rgb(229, 235, 242)')
    await expect(page.locator('.map-sidebar-h5').nth(3)).toHaveText('Statistiky')
    await expect(page.locator('.map-sidebar')).toContainText('Medián')
    // PB-58: ссылка «Podrobnosti» закрыта; статистика полна — средняя
    // цена рядом с медианой.
    await expect(page.locator('.map-sidebar-link')).toHaveCount(0)
    await expect(page.locator('.map-sidebar')).toContainText('Průměrná cena')
  })

  // Пункт 3: skeleton «Nahrávám ...» до загрузки карточки; таблица
  // свойств — чешские лейблы фиксированы, значения i18n/passthrough;
  // PB-58: атрибуты ПОЛНОСТЬЮ (cap и «Zobrazit více/méně» закрыты
  // директивой 14.12).
  test('PB23-3: skeleton загрузки и таблица атрибутов полностью', async ({ page }, testInfo) => {
    await openMap(page, testInfo, { withAttrs: true, zoneDelayMs: 1500 })
    await expect(page.locator('.map-pin-estimate')).toHaveCount(2, { timeout: 20_000 })
    await page.locator('.map-pin-estimate').first().click()
    await expect(page.locator('.map-sidebar')).toBeVisible({ timeout: 10_000 })
    // Skeleton: три секции «Nahrávám ...» пока /api/zones/* не ответил.
    await expect(page.locator('.map-sidebar-skeleton')).toHaveCount(3)
    await expect(page.locator('.map-sidebar-skeleton').first()).toHaveText('Nahrávám ...')
    // Загрузка завершилась — секции на месте.
    await expect(page.locator('.map-sidebar-title')).toHaveText('Praha 5', { timeout: 10_000 })
    await expect(page.locator('.map-sidebar-skeleton')).toHaveCount(0)
    // Таблица атрибутов: лейблы — чешская лексика вне локали (фикс.
    // ключи SIDEBAR_ATTR_KEYS); PB-58 — все строки сразу, без cap.
    const kTexts = await page.locator('.map-sidebar-table td.map-sidebar-k').allTextContents()
    expect(kTexts).toEqual([
      'Typ konstrukce',
      'Rok výstavby',
      'Počet podlaží',
      'Energ. náročnost',
      'Výtah',
    ])
    const vTexts = await page.locator('.map-sidebar-table td.map-sidebar-v').allTextContents()
    // Числа — passthrough; строки — i18n-маппинг (не сырой ключ).
    expect(vTexts[1]).toBe('1938')
    expect(vTexts[2]).toBe('4')
    expect(vTexts[3]).toBe('D')
    expect(vTexts[0]).not.toBe('cihlova')
    expect(vTexts[4]).not.toBe('ano')
    // PB-58: кнопки «Zobrazit více/méně» нет — обрезки нет.
    await expect(page.locator('.map-sidebar-btn-more')).toHaveCount(0)
  })

  // PB-32: «Sdílet» — icon-кнопка правого верха сайдбара (Valuo:
  // icon-кнопки секции адреса): chrome как у close (44×44 white на
  // mobile — PB-60 D-06; radius-8 dark-teal), слева от close
  // (close — крайняя справа);
  // клик копирует deep-link (текущий URL с zone=…) и подтверждает
  // toast'ом (DESIGN.md §6.5).
  test('PB32-1: «Sdílet» — копирование ссылки зоны и toast', async ({ page }, testInfo) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await openMap(page, testInfo)
    await openSidebar(page)
    // Кнопка: aria-label «Sdílet» + chrome единый с close.
    const share = page.locator('.map-sidebar-share')
    await expect(share).toHaveAttribute('aria-label', 'Sdílet')
    expect(await cssOf(page, '.map-sidebar-share', 'background-color')).toBe('rgb(255, 255, 255)')
    expect(await cssOf(page, '.map-sidebar-share', 'border-radius')).toBe('8px')
    expect(await cssOf(page, '.map-sidebar-share', 'color')).toBe('rgb(1, 71, 81)')
    // Позиция: левее close — close остаётся крайней справа (PB-23 §1).
    const sb = await share.boundingBox()
    const cb = await page.locator('.map-sidebar-close').boundingBox()
    expect(sb).not.toBeNull()
    expect(cb).not.toBeNull()
    expect(sb!.x + sb!.width).toBeLessThanOrEqual(cb!.x + 1)
    // Клик: в буфере — текущий URL с zone=11 (deep-link панели).
    await share.click()
    const clip = await page.evaluate(() => navigator.clipboard.readText())
    expect(clip).toContain('zone=11')
    // Feedback: toast «Odkaz zkopírován do schránky» (sonner).
    await expect(page.getByText('Odkaz zkopírován do schránky')).toBeVisible()
  })

  // PB-33: heart «Oblíbené» — первая icon-кнопка правого верха сайдбара
  // (Valuo probe3: heart → share; у PB + close, close остаётся крайней
  // справа). Chrome единый с close/share (44×44 white на mobile —
  // PB-60 D-06; radius-8 dark-teal); клик — toggle локального
  // избранного зоны: aria-pressed
  // + fill-heart red (#ef4444) + toast (DESIGN.md §6.5) +
  // localStorage pb.favoriteZones; состояние переживает reload.
  test('PB33-1: heart «Oblíbené» — локальное избранное зоны и persistence', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    await openSidebar(page)
    // Кнопка: aria-label «Přidat k oblíbeným» + aria-pressed=false.
    const fav = page.locator('.map-sidebar-fav')
    await expect(fav).toHaveAttribute('aria-label', 'Přidat k oblíbeným')
    await expect(fav).toHaveAttribute('aria-pressed', 'false')
    // Chrome единый с close/share: white radius-8 dark-teal; 44×44 на
    // mobile (PB-60 D-06).
    expect(await cssOf(page, '.map-sidebar-fav', 'width')).toBe('44px')
    expect(await cssOf(page, '.map-sidebar-fav', 'height')).toBe('44px')
    expect(await cssOf(page, '.map-sidebar-fav', 'background-color')).toBe('rgb(255, 255, 255)')
    expect(await cssOf(page, '.map-sidebar-fav', 'border-radius')).toBe('8px')
    expect(await cssOf(page, '.map-sidebar-fav', 'color')).toBe('rgb(1, 71, 81)')
    // Позиция: левее share — порядок heart → share → close (close
    // крайняя справа, PB-23 §1; heart первая в группе, Valuo probe3).
    const fb = await fav.boundingBox()
    const sb = await page.locator('.map-sidebar-share').boundingBox()
    const cb = await page.locator('.map-sidebar-close').boundingBox()
    expect(fb).not.toBeNull()
    expect(sb).not.toBeNull()
    expect(cb).not.toBeNull()
    expect(fb!.x + fb!.width).toBeLessThanOrEqual(sb!.x + 1)
    expect(sb!.x + sb!.width).toBeLessThanOrEqual(cb!.x + 1)
    // НепRESSED heart — контур (fill none, stroke currentColor).
    expect(await cssOf(page, '.map-sidebar-fav svg', 'fill')).toBe('none')
    // Клик — добавление: aria-pressed=true + aria-label переключается,
    // сердце заполнено красным (#ef4444), toast + pb.favoriteZones.
    await fav.click()
    await expect(fav).toHaveAttribute('aria-pressed', 'true')
    await expect(fav).toHaveAttribute('aria-label', 'Odebrat z oblíbených')
    expect(await cssOf(page, '.map-sidebar-fav', 'color')).toBe('rgb(239, 68, 68)')
    expect(await cssOf(page, '.map-sidebar-fav svg', 'fill')).toBe('rgb(239, 68, 68)')
    await expect(page.getByText('Zóna přidána k oblíbeným')).toBeVisible()
    const stored = await page.evaluate(() => localStorage.getItem('pb.favoriteZones'))
    expect(stored).toBe('[11]')
    // Persistence: после reload зона остаётся избранной (state читается
    // из localStorage при монтировании).
    await page.reload()
    await openSidebar(page)
    const favR = page.locator('.map-sidebar-fav')
    await expect(favR).toHaveAttribute('aria-pressed', 'true')
    expect(await cssOf(page, '.map-sidebar-fav svg', 'fill')).toBe('rgb(239, 68, 68)')
    // Клик снова — удаление: контурное сердце, пустой список, toast.
    await favR.click()
    await expect(favR).toHaveAttribute('aria-pressed', 'false')
    expect(await cssOf(page, '.map-sidebar-fav svg', 'fill')).toBe('none')
    await expect(page.getByText('Zóna odebrána z oblíbených')).toBeVisible()
    const stored2 = await page.evaluate(() => localStorage.getItem('pb.favoriteZones'))
    expect(stored2).toBe('[]')
  })

  // PB-34: header-heart → поповер избранного (Valuo: header-heart — вход
  // в избранное; login-gated там — PB локальный аналог PB-33). Открытие —
  // список зон (имена через /api/zones/{id}, мок ZONE11 → «Praha 5»);
  // строка — поповер закрывается, сайдбар зоны открыт, URL zone=…;
  // Esc и клик вне — закрытие.
  test('PB34-1: header-heart — поповер избранного и переход к зоне', async ({ page }, testInfo) => {
    await page.addInitScript(() => localStorage.setItem('pb.favoriteZones', '[11]'))
    await openMap(page, testInfo)
    const heart = page.locator('.map-header-panel .map-heart')
    await expect(heart).toHaveAttribute('aria-label', 'Oblíbené zóny')
    await expect(heart).toHaveAttribute('aria-expanded', 'false')
    await heart.click()
    await expect(heart).toHaveAttribute('aria-expanded', 'true')
    const pop = page.locator('.map-fav-pop')
    await expect(pop).toBeVisible()
    await expect(pop.getByRole('button', { name: 'Praha 5' })).toBeVisible()
    // Esc — закрытие.
    await page.keyboard.press('Escape')
    await expect(pop).toHaveCount(0)
    // Клик вне поповера — закрытие (до открытия сайдбара: на вьюпортах
    // 320-430 открытый сайдбар перекрывает карту).
    await heart.click()
    await expect(pop).toBeVisible()
    await page.locator('.map-canvas').click({ position: { x: 20, y: 300 } })
    await expect(pop).toHaveCount(0)
    // Строка: переход к зоне — поповер закрыт, сайдбар открыт, URL zone=11.
    await heart.click()
    await expect(pop).toBeVisible()
    await pop.getByRole('button', { name: 'Praha 5' }).click()
    await expect(pop).toHaveCount(0)
    await expect(page.locator('.map-sidebar-title')).toHaveText('Praha 5')
    expect(page.url()).toContain('zone=11')
  })

  // PB-34 §2: пустой список — empty-state; добавление зоны через
  // sidebar-heart — строка в поповере без перезагрузки (state live).
  test('PB34-2: поповер избранного — empty-state и live-обновление', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    const heart = page.locator('.map-header-panel .map-heart')
    await heart.click()
    const pop = page.locator('.map-fav-pop')
    await expect(pop).toBeVisible()
    await expect(pop.getByText('Zatím nejsou žádné oblíbené zóny')).toBeVisible()
    // На 320 px покоящийся estimate-пин перекрыт поповером (trace
    // pb34_popover_overlap_2026-12-13): «клик по пину» там физически бьёт в
    // поповер. Закрываем поповер явным кликом вне (закрытие по клику вне
    // проверяется в PB34-1), затем открываем сайдбар кликом по пину.
    await page.locator('.map-canvas').click({ position: { x: 20, y: 300 } })
    await expect(pop).toHaveCount(0)
    await openSidebar(page)
    await page.locator('.map-sidebar-fav').click()
    await heart.click()
    await expect(pop.getByRole('button', { name: 'Praha 5' })).toBeVisible()
  })
})