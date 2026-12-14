// Last modified: 2026-12-14
// PB-53 — MapPage cluster-чипы (cells count) := human-форма с
// группировкой тысяч по локали. Truth: probe pb53
// `.a/reports/pb53_map_cluster_chips_2026-12-14/` — прод #/ (default
// zoom=7, mode=cells, маркеры opt-in «Markery objektů»): 20 из 184
// чипов в машинной форме («17111», «1621», …), сгруппированных 0;
// aria-label тоже с сырым числом. Класс — PB-51/52: машинная форма в
// пользовательском слое; convention того же файла — zone-чип n_objects
// и Ø цены уже через toLocaleString (MapPage.tsx:2220/2366/2699/2772);
// группировка числа — не языковой вопрос (PB-10 про слова, не про
// разряды), count для плюрализации i18next остаётся сырым.
// Приёмка PB53-1 (все 12 проектных вьюпортов): чип 17111 сгруппирован
// ru (NBSP) / en (запятая); машинной формы нет; малые чипы не тронуты;
// aria big-чипа сгруппирована.
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

if (!fs.existsSync(path.join(process.cwd(), 'playwright.config.ts'))) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

// Фикстуры как в pb7.spec.ts (та же геометрия ячеек в безопасной зоне
// на всех вьюпортах); первая ячейка — прод-максимум счётчика 17111.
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

const AREAS = [
  { zone_id: 1, count: 5, mixed: false, dev_class: 'far_above', ppsm_minor: 900000 },
  { zone_id: 2, count: 6, mixed: false, dev_class: 'above', ppsm_minor: 400000 },
  { zone_id: 3, count: 7, mixed: false, dev_class: 'near', ppsm_minor: 200000 },
  { zone_id: 4, count: 8, mixed: false, dev_class: 'below', ppsm_minor: 100000 },
]

const CELLS = [
  { lat: 50.05, lng: 14.4, count: 17111, dev_class: 'far_above', mixed: false },
  { lat: 50.028, lng: 14.4, count: 6, dev_class: 'above', mixed: false },
  { lat: 50.006, lng: 14.4, count: 7, dev_class: 'near', mixed: false },
  { lat: 49.984, lng: 14.4, count: 8, dev_class: 'below', mixed: false },
]

const MAP = {
  mode: 'cells',
  total: 17132,
  points: [],
  cells: CELLS,
  areas: AREAS,
  districts: AREAS,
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

const BANDS: Array<{ id: number; y0: number; y1: number }> = [
  { id: 1, y0: 50.085, y1: 50.13 },
  { id: 2, y0: 50.05, y1: 50.085 },
  { id: 3, y0: 50.015, y1: 50.05 },
  { id: 4, y0: 49.95, y1: 49.984 },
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

function mockPB53(page: Page) {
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

// PB-11: маркеры opt-in — чекбокс «Markery objektů» в поповере «Vrstvy»
// (как enableMarkers в pb7.spec.ts).
async function enableMarkers(page: Page) {
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.locator('.map-layers').getByLabel('Markery objektů').check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
}

const isRu = (testInfo: TestInfo) => testInfo.project.name.endsWith('-ru')
function pinLocale(page: Page, testInfo: TestInfo) {
  page.addInitScript((l) => localStorage.setItem('pb.locale', l), isRu(testInfo) ? 'ru' : 'en')
}

// Машинная форма: 4+ цифры подряд без разделителя разрядов.
const MACHINE = /^\d{4,}$/

test('PB53-1: MapPage — cluster-чипы с группировкой тысяч по локали', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  const ru = isRu(testInfo)
  mockPB53(page)
  await page.goto('/')
  await enableMarkers(page)
  await page.waitForSelector('.map-pin-count', { timeout: 20_000 })

  const chips = await page.evaluate(() =>
    [...document.querySelectorAll('.map-pin-count')].map((el) => ({
      text: el.textContent,
      aria: el.getAttribute('aria-label'),
    })),
  )
  expect(chips).toHaveLength(CELLS.length)

  // Прод-максимум 17111: ru «17␠111» (NBSP U+00A0), en «17,111».
  // Порядок чипов = порядок cells (вставка маркеров).
  expect(chips[0].text).toBe(ru ? '17\u00A0111' : '17,111')
  // Машинная форма отсутствует у всех чипов.
  for (const c of chips) expect(c.text, `chip "${c.text}" machine form`).not.toMatch(MACHINE)
  // Регрессия: малые счётчики не тронуты.
  expect(chips[1].text).toBe('6')
  expect(chips[2].text).toBe('7')
  expect(chips[3].text).toBe('8')
  // aria big-чипа: сгруппированное число (слово — чешское хром-поле,
  // PB-10; здесь важна только форма числа).
  expect(chips[0].aria).toMatch(ru ? /17[\s\u00A0]111/ : /17,111/)
})