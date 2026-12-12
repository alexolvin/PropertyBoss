// Last modified: 2026-12-10
// PB-22 §4 — палитра + типографика:
// 1. Палитра Valuo := CSS-токены :root (index.css) — 14 --valuo-* +
//    9 --pb-* (choro c0..c4/borders/map/cadastral для слоёв MapPage);
// 2. Типографика: body Montserrat 14px (Valuo §0.5/§4); легенда-
//    градиент (.map-grad) и disabled-state кнопки сайдбара читаются
//    из токенов; пины 12px (§2) и сайдбар (§3) — регрессия pb22/pb23;
// 3. Аудит исходников: hex-цвета вне определений токенов (index.css
//    --x: #hex; MapPage cssVar-fallback / ||-fallback) отсутствуют —
//    палитра живёт в токенах (RULES/DESIGN: inline-стили запрещены).
// Мок-слой — как в PB-22/PB-23 (перехват **/api/** и tiles; три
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

const OBJS = {
  total: 1,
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
  ],
}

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

function mockPB24(page: Page) {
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
    if (p.endsWith('/api/meta')) return json(META16)
    if (p.endsWith('/api/geocode')) return json(GEO)
    if (p.endsWith('/api/objects/map')) return json(FX.map)
    // PB-30: nationwide-эндпоинт pill — квантили p02/p98 фикстуры.
    if (p.endsWith('/api/objects/map/stats')) {
      const st = FX.map.ppsm_stats
      return json({ n: st.n, p02_minor: st.ppsm_p02_minor, p98_minor: st.ppsm_p98_minor, currency: st.currency })
    }
    if (p.includes('/api/zones/geojson')) return json(MUNI16)
    if (/^\/api\/zones\/\d+$/.test(p)) return json(ZONE11)
    if (p.endsWith('/api/objects')) return json(OBJS)
    return route.fulfill({ status: 404, body: 'no' })
  })
}

async function openMap(page: Page, testInfo: TestInfo): Promise<void> {
  pinLocale(page, testInfo)
  mockPB24(page)
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await page.waitForTimeout(2000)
}

// Значение CSS-переменной :root (строка как в index.css, с trim).
async function tokenOf(page: Page, name: string): Promise<string> {
  return page.evaluate(
    (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(),
    name,
  )
}

// Минификатор собирает цвета (#ffffff → #fff) — сравниваем после
// развёртывания 3-значного hex в 6-значный.
const expandHex = (v: string): string => {
  const t = v.trim().toLowerCase()
  const m = t.match(/^#([\da-f])([\da-f])([\da-f])$/)
  return m ? `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}` : t
}

// computed-style одного свойства у первого совпавшего элемента.
async function cssOf(page: Page, selector: string, prop: string): Promise<string> {
  return page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop)
}

// Палитра владельца §4(а): 14 Valuo-токенов + 9 токенов слоёв карты
// (PB task1 §2: choro-растра на 5 стопов c0..c4).
const TOKENS: Record<string, string> = {
  '--valuo-red-light': '#ff7585',
  '--valuo-yellow-light': '#ffeeb4',
  '--valuo-violet-light': '#d2c4fb',
  '--valuo-violet': '#6e57b2',
  '--valuo-violet-bright': '#7e57ee',
  '--valuo-green': '#00d37f',
  '--valuo-blue': '#1032cf',
  '--valuo-blue-bright': '#2563eb',
  '--valuo-grey-light': '#e5ebf2',
  '--valuo-grey-green': '#728890',
  '--valuo-grey-green-light': '#9bb9c4',
  '--valuo-ink': '#0f2830',
  '--valuo-dark-teal': '#014751',
  '--valuo-white': '#ffffff',
  '--pb-choro-c0': '#52b374',
  '--pb-choro-c1': '#87d92f',
  '--pb-choro-c2': '#d1ff00',
  '--pb-choro-c3': '#ffd500',
  '--pb-choro-c4': '#ff3300',
  '--pb-choro-border': '#9aa2ac',
  '--pb-choro-region-border': '#838383',
  '--pb-map-plain-bg': '#e9edf1',
  '--pb-cadastral-line': '#c2410c',
}

test.describe('PB-22 §4 — палитра и типографика', () => {
  // Пункт 1: палитра Valuo := токены :root — все 23 значения
  // резолвятся и совпадают со спецификацией владельца.
  test('PB24-1: токены палитры :root := Valuo', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    for (const [name, value] of Object.entries(TOKENS)) {
      expect(expandHex(await tokenOf(page, name)), `токен ${name}`).toBe(expandHex(value))
    }
  })

  // Пункт 2: типографика — body Montserrat 14px; легенда-градиент
  // из токенов choro; disabled-state кнопки сайдбара из grey-light.
  test('PB24-2: body 14px Montserrat; градиент и disabled из токенов', async ({ page }, testInfo) => {
    await openMap(page, testInfo)
    // Body: Montserrat (гарнитура chrome PB-5) + 14px (Valuo §0.5/§4).
    expect(await cssOf(page, 'body', 'font-size')).toBe('14px')
    expect(await cssOf(page, 'body', 'font-family')).toContain('Montserrat')
    // Легенда-градиент: стопы = токены --pb-choro-c0..c4 (computed
    // резолвит var() в rgb).
    const grad = await cssOf(page, '.map-grad', 'background-image')
    expect(grad).toContain('rgb(82, 179, 116)')
    expect(grad).toContain('rgb(135, 217, 47)')
    expect(grad).toContain('rgb(209, 255, 0)')
    expect(grad).toContain('rgb(255, 213, 0)')
    expect(grad).toContain('rgb(255, 51, 0)')
    // Сайдбар: disabled «Doplnit údaje» — grey-light из токена.
    // Estimate-пины — по district'ам с dev_class (моки: above + near).
    await expect(page.locator('.map-pin-estimate')).toHaveCount(2, { timeout: 20_000 })
    await page.locator('.map-pin-estimate').first().click()
    await expect(page.locator('.map-sidebar')).toBeVisible({ timeout: 10_000 })
    const btn = page.locator('.map-sidebar-btn-link')
    await expect(btn).toBeDisabled()
    expect(await cssOf(page, '.map-sidebar-btn-link', 'color')).toBe('rgb(229, 235, 242)')
  })

  // Пункт 3: аудит исходников — hex-цвета вне определений токенов
  // отсутствуют: в index.css hex живёт только в строках --x: #hex;
  // в MapPage.tsx — только cssVar-fallback и ||-fallback (прецедент
  // --dev-neg/--dev-pos). Палитра := токены (RULES/DESIGN).
  test('PB24-3: аудит hex — палитра вне токенов отсутствует', async () => {
    const root = path.join(process.cwd(), 'src')
    const stripBlockComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '')

    const css = stripBlockComments(fs.readFileSync(path.join(root, 'index.css'), 'utf8'))
    // Определения токенов (light + dark) — единственное место hex.
    const cssNoTokens = css.replace(/--[\w-]+:\s*#[\da-fA-F]{3,8};/g, '')
    expect(cssNoTokens.match(/#[\da-fA-F]{3,8}\b/g) ?? [], 'hex в CSS-правилах').toEqual([])

    const map = stripBlockComments(fs.readFileSync(path.join(root, 'pages/MapPage.tsx'), 'utf8'))
      // Построчные комментарии (// ...) убираем целиком — в них hex
      // из истории PB-14..20 (документация палитры).
      .replace(/^\s*\/\/.*$/gm, '')
    // Разрешённые вхождения: cssVar-fallback и ||-fallback темы.
    const mapAllowed = map
      .replace(/cssVar\('--[\w-]+', '#[\da-fA-F]+'\)/g, '')
      .replace(/\|\| '#[\da-fA-F]+'/g, '')
    expect(mapAllowed.match(/#[\da-fA-F]{3,8}\b/g) ?? [], 'hex в MapPage вне fallback').toEqual([])
    // Константы палитры заменены на чтение токенов.
    expect(map).not.toContain('CHORO_COLORS')
    expect(map).not.toContain('CHORO_NODATA')
    expect(map).toContain("cssVar('--pb-choro-c0'")
    expect(map).toContain("cssVar('--pb-map-plain-bg'")
    expect(map).toContain("cssVar('--pb-cadastral-line'")
  })
})