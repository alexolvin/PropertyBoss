// Last modified: 2026-12-11
// PB-8 — приёмочные тесты фазы 3 continued (UI chrome refinements, Valuo):
// 1. Шапка — PB task1 §1: ДВУХРЯДНАЯ (flex-column) как у Valuo: ряд 1
//    вордмарк+сабтйтл слева / heart справа; ряд 2 поиск на всю ширину /
//    Filtrovat справа. Сегмент Koupě/Pronájem переехал в диалог
//    фильтров. Функционал цел: автодополнение, URL-state, deal_type,
//    поиск q (PB1/PB7-регрессия).
// 2. Легенда — единицы Kč/m² (числа голое, единица один раз); KPI —
//    символ Kč; легенда отклонений скрыта по умолчанию — opt-in чекбоксом
//    в поповере «Слои» (данные легенды сохранены полностью).
// 3. Типографика — чешская лексика Valuo фиксирована вне локали
//    (прецедент Koupě/Pronájem): сабтйтл «mapa nemovitostí»,
//    placeholder «Zadejte adresu» (PB-14 пункт 4); в шапке нет кириллицы.
// Локаль закреплена ru (как в pb7.spec.ts): текст утверждается точно.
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

// ppsm_stats — PB task3: endpoints pill — квантили p02/p98
// («1 050 Kč/m² 2 400 Kč/m²», голые числа, единица на каждом endpoint);
// сырые min/max остаются в KPI-полосе.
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
  total: 1,
  points: [
    {
      id: 1,
      lat: 50.051,
      lng: 14.441,
      dev_class: 'below',
      has_valuation: true,
      price_minor: 850000000,
      currency: 'CZK',
      area_sqm: 54,
      ppsm_minor: 15740741,
    },
  ],
  cells: [],
  areas: [],
  ppsm_stats: PPSM,
}

const GEO = {
  results: [
    { display_name: 'Václavské náměstí, Praha', lat: 50.081, lng: 14.427, type: 'square' },
    { display_name: 'Pařížská 15, Praha', lat: 50.09, lng: 14.42, type: 'street' },
  ],
}

const OBJ = {
  id: 1,
  country: 'CZ',
  deal_type: 'sale',
  zone_id: 1,
  zone_name: 'Praha',
  address: 'Test 1',
  area_sqm: 54,
  rooms: 2,
  price_minor: 850000000,
  currency: 'CZK',
  price_display: null,
  valuation: null,
  not_modeled: false,
  hazard: null,
  status: 'active',
  lat: 50.051,
  lng: 14.441,
  geom_kind: 'point',
  geo_confidence: 'street',
  first_seen_at: '2026-09-09T12:00:00Z',
  last_seen_at: '2026-09-09T12:00:00Z',
  delisted_at: null,
  delisted_reason: null,
  cover_photo: null,
  attributes: {},
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

function mockPB8(page: Page) {
  const listCalls: URLSearchParams[] = []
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
    // PB-30: nationwide-эндпоинт pill — квантили p02/p98 фикстуры.
    if (p.endsWith('/api/objects/map/stats')) {
      const st = MAP.ppsm_stats
      return json({ n: st.n, p02_minor: st.ppsm_p02_minor, p98_minor: st.ppsm_p98_minor, currency: st.currency })
    }
    if (p.endsWith('/api/objects')) {
      listCalls.push(u.searchParams)
      return json({ total: 1, page: 1, per_page: 50, objects: [OBJ] })
    }
    if (p.includes('/api/zones/geojson')) return json({ type: 'FeatureCollection', features: [] })
    return route.fulfill({ status: 404, body: 'no' })
  })
  return { listCalls }
}

// --- Пункт 1 (геометрия): PB-61 ось 1 — на 1440 шапка ОДНОУРОВНЕВАЯ
// (flex-row): вордмарк, поиск и Valuo-кластер+heart на едином ряду;
// сегмент живёт в Valuo-кластере ≥md и в диалоге фильтров. Прежняя
// двухрядная flex-column схема PB task1 §1 заменена.
test.describe('широкий вьюпорт', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('PB8-1: одноуровневая шапка на 1440 — единый ряд: вордмарк, поиск, кластер+heart', async ({ page }) => {
    pinRu(page)
    mockPB8(page)
    await page.goto('/')
    await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
    const panel = page.locator('.map-header-panel')
    // PB-61 ось 1: шапка — единый ряд (flex-row), не два ряда column.
    expect(await panel.evaluate((el) => getComputedStyle(el).display)).toBe('flex')
    expect(await panel.evaluate((el) => getComputedStyle(el).flexDirection)).toBe('row')
    const pb = await panel.boundingBox()
    expect(pb).not.toBeNull()
    // Единый уровень: вордмарк слева, heart справа — вертикальные
    // центры в одной полосе (±12px).
    const wordmark = panel.locator('span').first()
    const heart = panel.locator('.map-heart')
    const wb = await wordmark.boundingBox()
    const hb = await heart.boundingBox()
    expect(wb).not.toBeNull()
    expect(hb).not.toBeNull()
    expect(hb!.x).toBeGreaterThan(wb!.x + wb!.width)
    expect(Math.abs(hb!.y + hb!.height / 2 - (wb!.y + wb!.height / 2))).toBeLessThanOrEqual(12)
    // Heart — у правого края панели (правая группа; px-3 + border).
    expect(pb!.x + pb!.width - (hb!.x + hb!.width)).toBeLessThanOrEqual(16)
    // PB-61 ось 1: поиск — на едином уровне с вордмарком (центры в
    // одной полосе ±12px), правее вордмарка. PB-35: иконка Filtrovat —
    // точка входа на <md; на ≥md скрыта (md:hidden), Valuo-кластер —
    // в правой группе.
    const search = panel.locator('.map-search')
    const sb = await search.boundingBox()
    expect(sb).not.toBeNull()
    expect(Math.abs(sb!.y + sb!.height / 2 - (wb!.y + wb!.height / 2))).toBeLessThanOrEqual(12)
    expect(sb!.x).toBeGreaterThan(wb!.x + wb!.width)
    const vw = page.viewportSize()?.width ?? 1440
    if (vw >= 768) {
      await expect(panel.locator('.map-filt-row2')).toBeHidden()
      const cluster = panel.locator('.map-header-cluster')
      await expect(cluster).toBeVisible()
      await expect(cluster.getByRole('button', { name: 'Koupě', exact: true })).toBeVisible()
      await expect(cluster.getByRole('button', { name: 'Pronájem', exact: true })).toBeVisible()
    } else {
      const fb = await panel.locator('.map-filt-row2').boundingBox()
      expect(fb).not.toBeNull()
      expect(Math.abs(fb!.y + fb!.height / 2 - (sb!.y + sb!.height / 2))).toBeLessThanOrEqual(12)
      expect(fb!.x).toBeGreaterThan(sb!.x + sb!.width)
      // На <md сегмент в шапке скрыт (кластер <md hidden).
      await expect(panel.getByRole('button', { name: 'Koupě', exact: true })).toHaveCount(0)
      await expect(panel.getByRole('button', { name: 'Pronájem', exact: true })).toHaveCount(0)
    }
  })

  test('PB8-2: функционал шапки цел — автодополнение, deal_type, поиск q', async ({ page }) => {
    pinRu(page)
    const m = mockPB8(page)
    await page.goto('/')
    await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
    // Автодополнение адреса (роль combobox, список подсказок).
    const input = page.locator('.map-search input')
    await expect(input).toHaveAttribute('role', 'combobox')
    await input.fill('Praha')
    await expect(page.locator('#pb-ac-list')).toBeVisible({ timeout: 10_000 })
    await expect(page.locator('#pb-ac-list [role="option"]')).toHaveCount(2)
    // Сегмент-pill (PB task1 §1: переехал в диалог «Filtrovat»):
    // aria-pressed + deal_type в URL; повторный клик — сброс.
    await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
    const dlg = page.getByRole('dialog')
    await expect(dlg).toBeVisible()
    const rent = dlg.getByRole('button', { name: 'Pronájem', exact: true })
    await expect(rent).toHaveAttribute('aria-pressed', 'false')
    await rent.click()
    await expect(rent).toHaveAttribute('aria-pressed', 'true')
    await expect
      .poll(async () => decodeURIComponent((await page.evaluate(() => location.hash)).toString()), {
        timeout: 10_000,
      })
      .toContain('deal_type=rent')
    await rent.click()
    await expect(rent).toHaveAttribute('aria-pressed', 'false')
    // Поиск: Enter — запрос к API параметром q (URL-state).
    await input.fill('Test')
    await input.press('Enter')
    await expect
      .poll(() => m.listCalls.some((c) => c.get('q') === 'Test'), { timeout: 10_000 })
      .toBe(true)
  })
})

// --- Пункт 2: единицы legend/KPI — Kč (символ), не код «CZK»;
// в pill единица «Kč/m²» на каждом endpoint, числа голые
// (PB-10: латинская m² фиксирована вне локали, как у Valuo).
test('PB8-3: legend/KPI — валюта в символе Kč, единица Kč/m² на каждом endpoint', async ({ page }) => {
  pinRu(page)
  mockPB8(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  // PB-10 (пункт 1): aria pill — чешская лексика вне локали.
  const pill = page.getByLabel('Rozsah ceny za m²')
  await expect(pill).toBeVisible()
  // Единица как у Valuo: «Kč/m²» на каждом endpoint (PB-12; PB-10:
  // латинская m² вне локали); код «CZK» не встречается.
  await expect(pill).toContainText('Kč/m²')
  await expect(pill).not.toContainText('CZK')
  // Числа голые — квантили p02–p98 (PB task3; мок: 1 050 … 2 400).
  await expect(pill).toContainText(/1[\s,]050/)
  await expect(pill).toContainText(/2[\s,]400/)
  await expect(pill).not.toContainText(/950/)
  // KPI — каждая величина с символом Kč, без кода «CZK».
  // PB-9 (пункт 2): KPI-полоса opt-in — включаем чекбоксом «Vrstvy»;
  // PB-10 (пункт 1): подписи чекбоксов — чешская лексика вне локали.
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.getByLabel('Panel statistik').check()
  const kpi = page.locator('.map-kpi')
  await expect(kpi).toBeVisible()
  await expect(kpi).toContainText('Kč/m²')
  await expect(kpi).not.toContainText('CZK')
})

// --- Пункт 2: легенда отклонений — opt-in (скрыта по умолчанию);
// чекбокс в поповере «Слои»; данные легенды сохранены полностью.
test('PB8-4: легенда отклонений — скрыта по умолчанию, opt-in в поповере «Слои»', async ({ page }) => {
  pinRu(page)
  mockPB8(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  const legend = page.locator('.map-legend')
  // По умолчанию легенды нет (Valuo: слева внизу пусто).
  await expect(legend).toHaveCount(0)
  // Опциональный слой: 4-й чекбокс в поповере «Vrstvy», по умолчанию выкл.
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  const panel = page.locator('.map-layers')
  // PB-9 (пункт 2): в поповере также чекбоксы KPI-полосы и панели
  // разделов; PB-10 (пункт 2): + чекбокс нижней панели; PB-11 (пункт 1):
  // + чекбокс маркеров; PB-57 (пункт 1): + «Choropleth cen» — всего 9.
  await expect(panel.locator('input[type="checkbox"]')).toHaveCount(9)
  const cb = panel.getByLabel('Legenda odchylek')
  await expect(cb).not.toBeChecked()
  await cb.check()
  // Данные легенды сохранены: классы отклонений с процентами.
  await expect(legend).toBeVisible()
  await expect(legend).toContainText('−15…−5%')
  await expect(legend).toContainText('bez publikovaného odhadu')
  // Выключение — легенда снова скрыта.
  await cb.uncheck()
  await expect(legend).toHaveCount(0)
})

// --- Пункт 3: типографика — чешская лексика Valuo фиксирована вне локали;
// в шапке нет кириллицы (однородная латиница, как у Valuo).
test('PB8-5: типографика — чешский сабтйтл/placeholder, без кириллицы в шапке', async ({ page }) => {
  pinRu(page)
  mockPB8(page)
  await page.goto('/')
  await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
  const panel = page.locator('.map-header-panel')
  // 320×568: сабтйтл скрыт (max-[360px]:hidden) — компактность панели.
  const small = (page.viewportSize()?.width ?? 0) < 360
  if (!small) {
    await expect(panel).toContainText('mapa nemovitostí')
  }
  // Placeholder поиска — чешский (фиксирован вне локали, как сабтйтл);
  // PB-14 (пункт 4): формулировка Valuo — «Zadejte adresu».
  await expect(page.locator('.map-search input')).toHaveAttribute('placeholder', 'Zadejte adresu')
  // В видимой части шапки нет кириллицы: вордмарк/сабтйтл/поиск/segment/
  // Filtrovat — однородная латиница. sr-only-подпись поиска («Поиск по
  // адресу») — локализованная a11y-подпись, не видимый chrome: исключаем.
  const txt = await panel.evaluate((el) => {
    const clone = el.cloneNode(true) as HTMLElement
    clone.querySelectorAll('.sr-only').forEach((n) => n.remove())
    return clone.textContent ?? ''
  })
  expect(txt).not.toMatch(/[А-Яа-яЁёІіЇїЄєҐґ]/)
})

// --- Пункт 1 (узкие вьюпорты): PB-61 ось 1 — шапка одноуровневая на
// любой ширине (flex-row): поиск — flex-1 колонка единого ряда, левый
// край у левого края панели; Filtrovat справа в том же ряду. Проверка
// на всех 12 проектах (320/390/430).
test('PB8-6: поиск в едином ряду, display flex, левый край у панели', async ({ page }) => {
  pinRu(page)
  mockPB8(page)
  await page.goto('/')
  await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
  const panel = page.locator('.map-header-panel')
  expect(await panel.evaluate((el) => getComputedStyle(el).display)).toBe('flex')
  // PB-61 ось 1: единый ряд (flex-row), не два ряда column.
  expect(await panel.evaluate((el) => getComputedStyle(el).flexDirection)).toBe('row')
  const pb = await panel.boundingBox()
  const sb = await panel.locator('.map-search').boundingBox()
  expect(pb).not.toBeNull()
  expect(sb).not.toBeNull()
  // Поиск — внутри панели (единый ряд).
  expect(sb!.y).toBeGreaterThanOrEqual(pb!.y - 1)
  expect(sb!.y + sb!.height).toBeLessThanOrEqual(pb!.y + pb!.height + 1)
  // Один поиск-бар ( PB-5: .map-header-search слит в .map-search).
  await expect(page.locator('.map-header-search')).toHaveCount(0)
  // PB-61: поиск — flex-1 колонка единого ряда (бо́льшая часть ширины
  // панели); левый край у левого края панели (на <md вордмарк свёрнут —
  // колонка начинается от padding-а). Filtrovat — правее в том же ряду.
  expect(sb!.width).toBeGreaterThanOrEqual(pb!.width * 0.6)
  expect(sb!.x - pb!.x).toBeLessThanOrEqual(20)
  const filt = page.getByRole('button', { name: 'Filtrovat', exact: true })
  const fb = await filt.boundingBox()
  expect(fb).not.toBeNull()
  expect(fb!.x).toBeGreaterThan(sb!.x + sb!.width)
  expect(Math.abs(fb!.y + fb!.height / 2 - (sb!.y + sb!.height / 2))).toBeLessThanOrEqual(12)
})