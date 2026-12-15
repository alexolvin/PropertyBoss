// Last modified: 2026-12-15
// PB-61 — приёмочные тесты batch C (продуктовые оси):
// 1. Шапка одноуровневая: единый ряд на 1440 и на мобильном вьюпорте
//    (левая группа вордмарк+сабтйтл свёрнута на <md — доводка PB-61:
//    инвариант колонки поиска ≥0.6 ширины панели сохраняется),
//    touch-таргеты ≥44, классы-инварианты .map-search /
//    .map-header-cluster / .map-filt-row2 целы.
// 2. Cookie-consent: баннер первого визита (флаг в localStorage),
//    тексты cs/en/ru по pb.locale (без локали — cs), dismiss — не
//    показывается повторно после reload; не перекрывает хром-кластер
//    и KPI-pill (верх экрана).
// 3. Combobox-подсказки: debounce (один geocode-запрос на burst ввода),
//    клавиатура ↑↓/Enter/Esc, aria-activedescendant, Enter — выбор
//    подсказки в input.
// Локаль закреплена ru (прецедент pb7/pb8); consent-фазы меняют
// localStorage последовательно в одном контексте.
import { test, expect, type Page } from '@playwright/test'

if (!process.cwd().includes('web')) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

function pinRu(page: Page) {
  page.addInitScript(() => localStorage.setItem('pb.locale', 'ru'))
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

const MAP = {
  mode: 'points',
  total: 0,
  points: [],
  cells: [],
  areas: [],
  ppsm_stats: PPSM,
}

// Две подсказки — навигация ↑↓ и wrap по кругу проверяемы.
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

interface PB61Mocks {
  geoCalls: string[]
}

function mockPB61(page: Page): PB61Mocks {
  const geoCalls: string[] = []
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
    if (p.endsWith('/api/geocode')) {
      geoCalls.push(u.searchParams.get('q') ?? '')
      return json(GEO)
    }
    if (p.endsWith('/api/objects/map')) return json(MAP)
    if (p.endsWith('/api/objects/map/stats')) {
      return json({ n: PPSM.n, p02_minor: PPSM.ppsm_p02_minor, p98_minor: PPSM.ppsm_p98_minor, currency: 'CZK' })
    }
    if (p.endsWith('/api/objects')) return json({ total: 0, page: 1, per_page: 50, objects: [] })
    if (p.includes('/api/zones/geojson')) {
      return json({ type: 'FeatureCollection', features: [] })
    }
    return route.fulfill({ status: 404, body: 'no' })
  })
  return { geoCalls }
}

// Вертикальный центр бокса — общий хелпер одноуровневых проверок.
function cy(b: { y: number; height: number }): number {
  return b.y + b.height / 2
}

// --- Ось 1 (1440): единый ряд — вордмарк, поиск, кластер и heart на
// одной горизонтальной полосе; поиск — центрированная колонка с cap
// ≤36rem; горизонтального переполнения нет.

test.describe('широкий вьюпорт', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('PB61-1: одноуровневая шапка на 1440 — единый ряд, поиск по центру', async ({ page }) => {
    pinRu(page)
    mockPB61(page)
    await page.goto('/')
    await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
    const panel = page.locator('.map-header-panel')
    expect(await panel.evaluate((el) => getComputedStyle(el).display)).toBe('flex')
    expect(await panel.evaluate((el) => getComputedStyle(el).flexDirection)).toBe('row')
    const pb = await panel.boundingBox()
    const search = panel.locator('.map-search')
    const wordmark = panel.locator('span').first()
    const heart = panel.locator('.map-heart')
    expect(pb).not.toBeNull()
    const sb = await search.boundingBox()
    const wb = await wordmark.boundingBox()
    const hb = await heart.boundingBox()
    expect(sb).not.toBeNull()
    expect(wb).not.toBeNull()
    expect(hb).not.toBeNull()
    // Единый уровень: вордмарк — левее поиска, heart — правее; все три
    // вертикальные центры в одной полосе (±12px).
    expect(wb!.x).toBeLessThan(sb!.x)
    expect(sb!.x).toBeLessThan(hb!.x)
    expect(Math.abs(cy(sb) - cy(wb))).toBeLessThanOrEqual(12)
    expect(Math.abs(cy(hb) - cy(wb))).toBeLessThanOrEqual(12)
    // Heart — у правого края панели (px-3 + border).
    expect(pb!.x + pb!.width - (hb!.x + hb!.width)).toBeLessThanOrEqual(16)
    // Поиск — центрированная колонка с cap 36rem (не на всю ширину
    // ряда: по краям вордмарк и Valuo-кластер).
    expect(sb!.width).toBeGreaterThanOrEqual(400)
    expect(sb!.width).toBeLessThanOrEqual(36 * 16 + 1)
    // Кластер ≥md виден, иконка фильтров ряда/группы скрыта (md:hidden).
    await expect(panel.locator('.map-filt-row2')).toBeHidden()
    const cluster = panel.locator('.map-header-cluster')
    await expect(cluster).toBeVisible()
    await expect(cluster.getByRole('button', { name: 'Koupě', exact: true })).toBeVisible()
    await expect(cluster.getByRole('button', { name: 'Pronájem', exact: true })).toBeVisible()
    // Нет горизонтального переполнения страницы (единый ряд влезает).
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })
})

// --- Ось 1 (mobile): единый ряд на мобильном вьюпорте — поиск, heart
// и иконка фильтров на одной полосе; левая группа свёрнута (доводка:
// инвариант колонки поиска ≥0.6 панели сохраняется); touch-таргеты
// ≥44×44 (heart, иконка фильтров).

test.describe('мобильный вьюпорт', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('PB61-2: одноуровневый ряд на мобильном — поиск+heart+фильтры на одной полосе, таргеты ≥44', async ({ page }) => {
  pinRu(page)
  mockPB61(page)
  await page.goto('/')
  await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
  const panel = page.locator('.map-header-panel')
  expect(await panel.evaluate((el) => getComputedStyle(el).flexDirection)).toBe('row')
  const pb = await panel.boundingBox()
  const search = panel.locator('.map-search')
  const heart = panel.locator('.map-heart')
  const filt = panel.locator('.map-filt-row2')
  expect(pb).not.toBeNull()
  const sb = await search.boundingBox()
  const hb = await heart.boundingBox()
  const fb = await filt.boundingBox()
  expect(sb).not.toBeNull()
  expect(hb).not.toBeNull()
  expect(fb).not.toBeNull()
  // Единый уровень: поиск, heart и иконка фильтров — вертикальные
  // центры в одной полосе (±12px); порядок по X: поиск → heart → filt.
  expect(sb!.x).toBeLessThan(hb!.x)
  expect(hb!.x).toBeLessThan(fb!.x)
  expect(Math.abs(cy(sb) - cy(hb))).toBeLessThanOrEqual(12)
  expect(Math.abs(cy(fb) - cy(hb))).toBeLessThanOrEqual(12)
  // Левая группа (вордмарк+сабтйтл) свёрнута на <md — один ряд не
  // душит поле поиска. exact: wrapper ('propertyboss' + сабтйтл в одном
  // text-кортине) не матчится — только сам вордмарк.
  await expect(panel.getByText('propertyboss', { exact: true })).toBeHidden()
  // Колонка поиска — бо́льшая часть панели (инвариант PB7-1/PB8-6 цел).
  expect(sb!.width).toBeGreaterThanOrEqual(pb!.width * 0.6)
  // Touch-таргеты ≥44×44 (U41.2): heart и иконка фильтров.
  expect(Math.min(hb!.width, hb!.height)).toBeGreaterThanOrEqual(44)
  expect(Math.min(fb!.width, fb!.height)).toBeGreaterThanOrEqual(44)
  // Нет горизонтального переполнения страницы.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  })
})

// --- Ось 2: consent-баннер первого визита — текст по pb.locale
// (без локали — cs), dismiss пишет флаг и не показывается повторно.

test('PB61-3: consent — первый визит: cs/en/ru по локали, dismiss не показывается повторно', async ({ page }) => {
  mockPB61(page)
  // StorageState гейта ставит consent-флаг (инвариантный слой «видевшей»
  // сессии) — первый визит снимает флаг до рендера. addInitScript не
  // подходит: он снимал бы флаг и после dismiss+reload, ломая фазу
  // «не показывается повторно»; снимаем один раз до первого goto.
  await page.goto('/')
  await page.evaluate(() => localStorage.removeItem('pb.cookieConsent'))
  // Первый визит без сохранённой локали — cs (основной язык сайта).
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  const banner = page.getByRole('region', { name: 'Cookies' })
  await expect(banner).toBeVisible()
  await expect(banner).toContainText('Web používá cookies')
  await expect(banner.getByRole('button', { name: 'Přijmout', exact: true })).toBeVisible()
  await expect(banner.getByRole('button', { name: 'Pouze nezbytné', exact: true })).toBeVisible()
  // Dismiss (decline) — флаг 'necessary'; баннер скрыт и после reload.
  await banner.getByRole('button', { name: 'Pouze nezbytné', exact: true }).click()
  await expect(banner).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('pb.cookieConsent'))).toBe('necessary')
  await page.reload()
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  await expect(page.getByRole('region', { name: 'Cookies' })).toHaveCount(0)
  // Сохранённая локаль ru — баннер на русском (тот же первый визит).
  await page.evaluate(() => {
    localStorage.removeItem('pb.cookieConsent')
    localStorage.setItem('pb.locale', 'ru')
  })
  await page.reload()
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  const bannerRu = page.getByRole('region', { name: 'Cookies' })
  await expect(bannerRu).toBeVisible()
  await expect(bannerRu).toContainText('использует cookies')
  await expect(bannerRu.getByRole('button', { name: 'Принять', exact: true })).toBeVisible()
  await bannerRu.getByRole('button', { name: 'Принять', exact: true }).click()
  expect(await page.evaluate(() => localStorage.getItem('pb.cookieConsent'))).toBe('accepted')
  await page.reload()
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  await expect(page.getByRole('region', { name: 'Cookies' })).toHaveCount(0)
  // Локаль en — баннер на английском.
  await page.evaluate(() => {
    localStorage.removeItem('pb.cookieConsent')
    localStorage.setItem('pb.locale', 'en')
  })
  await page.reload()
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  await expect(page.getByRole('region', { name: 'Cookies' })).toContainText('uses cookies')
})

// --- Ось 2: consent не перекрывает хром-кластер и KPI-pill (KPI —
// opt-in, включаем чекбоксом «Panel statistik», прецедент PB8-3).

test.describe('consent-перекрытие', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('PB61-4: consent не перекрывает хром-кластер и KPI-pill', async ({ page }) => {
  pinRu(page)
  // Первый визит — consent-баннер виден (storageState-флаг снят).
  page.addInitScript(() => localStorage.removeItem('pb.cookieConsent'))
  mockPB61(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  const banner = page.getByRole('region', { name: 'Cookies' })
  await expect(banner).toBeVisible()
  // KPI-pill opt-in — включаем, как в PB8-3.
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.locator('.map-layers').getByLabel('Panel statistik').check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  const kpi = page.locator('.map-kpi')
  await expect(kpi).toBeVisible()
  const bb = await banner.boundingBox()
  const kb = await kpi.boundingBox()
  const cb = await page.locator('.map-header-cluster').boundingBox()
  expect(bb).not.toBeNull()
  expect(kb).not.toBeNull()
  expect(cb).not.toBeNull()
  const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  expect(overlap(bb, kb)).toBe(false)
  expect(overlap(bb, cb)).toBe(false)
  })
})

// --- Ось 3: combobox — debounce (один geocode на burst), клавиатура
// ↑↓/Enter/Esc, aria-activedescendant, Enter — выбор подсказки.

test('PB61-5: combobox — debounce, ↑↓/Enter/Esc, aria-activedescendant', async ({ page }) => {
  pinRu(page)
  const m = mockPB61(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  const input = page.locator('.map-search input')
  await input.fill('Praha')
  // Debounce: один geocode-запрос на burst ввода (300ms окно).
  await expect.poll(() => m.geoCalls.length, { timeout: 10_000 }).toBe(1)
  await page.waitForTimeout(600)
  expect(m.geoCalls.length).toBe(1)
  const list = page.locator('#pb-ac-list')
  await expect(list).toBeVisible()
  await expect(list.locator('[role="option"]')).toHaveCount(2)
  // ↑↓ — перемещение активного option; wrap по кругу.
  await input.press('ArrowDown')
  await expect(input).toHaveAttribute('aria-activedescendant', 'pb-ac-opt-0')
  await input.press('ArrowDown')
  await expect(input).toHaveAttribute('aria-activedescendant', 'pb-ac-opt-1')
  await input.press('ArrowDown')
  await expect(input).toHaveAttribute('aria-activedescendant', 'pb-ac-opt-0')
  await input.press('ArrowUp')
  await expect(input).toHaveAttribute('aria-activedescendant', 'pb-ac-opt-1')
  // Esc — listbox закрыт, active descendant снят.
  await input.press('Escape')
  await expect(list).toBeHidden()
  await expect(input).not.toHaveAttribute('aria-activedescendant')
  // Повторный ввод — Enter на активном option — выбор в input.
  // fill() тем же значением не дёргает React onChange (value-tracker
  // видит неизменный value); печать посимвольно — верный аналог
  // повторного ввода пользователя.
  await input.fill('')
  await input.pressSequentially('Praha')
  await expect(list).toBeVisible({ timeout: 10_000 })
  await input.press('ArrowDown')
  await input.press('Enter')
  await expect(input).toHaveValue('Václavské náměstí, Praha')
  await expect(list).toBeHidden()
})