// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-13
// PB-12 — приёмочные тесты трёх пунктов (PB-13 адаптирует П.1/П.2/П.3):
// 1. гранулярность choropleth: PB-12 заливка читалась из ряда `regions`;
//    PB-13 (intermediate-гранулярность): choropleth читает `districts`
//    с нейтрализацией синглтонов (count < N → muted); regions/areas
//    в ответе API сохранены (additive-only) — choropleth их не читает;
// 2. шапка (Valuo, PB task1): панель НЕПРОЗРАЧНА — bg-card без альфы и
//    backdrop-blur (решение владельца 12.12); computed-фон = card-токен
//    текущей темы (light #ffffff / dark #16191e); функциональность шапки
//    сохранена;
// 3. chrome-parity: PB task1 §1 — шапка двухрядная; правые контролы:
//    heart (ряд 1) + Filtrovat (ряд 2), сегмент Koupě/Pronájem переехал
//    в диалог фильтров; endpoint-значения легенды ПО ОБЕ СТОРОНЫ
//    градиента с единицей; поиск с trailing «×» (PB-13: видна всегда,
//    disabled при пустом input); PB-42: контейнер поиска := Valuo-pill.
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

const near = (got: readonly number[], want: readonly number[], tol = 8): boolean =>
  want.every((w, i) => Math.abs(got[i] - w) <= tol)

const hexRGB = (hex: string): [number, number, number] => {
  // Компьютид-значение кастом-свойства может прийти шортхендом
  // (#fff — минифицированный CSS): раскрываем 3-символьный в 6.
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim())
  expect(m, `цвет должен быть hex, получено «${hex}»`).not.toBeNull()
  const s = m![1]
  const v = parseInt(s.length === 3 ? s.split('').map((c) => c + c).join('') : s, 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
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

// PB task3: endpoints legend-pill — квантили p02/p98 сервера
// (30 129 … 104 041 Kč/m² — числа городского вида Valuo); сырые
// min/max (950 … 2 600) остаются в KPI-полосе.
const PPSM = {
  n: 120,
  avg_minor: 152000,
  median_minor: 140000,
  min_minor: 95000,
  max_minor: 260000,
  ppsm_p02_minor: 3012900,
  ppsm_p98_minor: 10404100,
  currency: 'CZK',
}

// regions-ряд (PB-12; PB-13: сохранён в API, choropleth не читает).
// zone-id РЕГИОНОВ отличаются от districts-ид (11/12 против 1/2) —
// доказательство, что choropleth читает именно districts (PB-13).
const REGIONS = [
  { zone_id: 11, count: 11, dev_class: 'near', mixed: false, ppsm_minor: 150000, avg_price_minor: 5000000 },
  { zone_id: 12, count: 4, dev_class: 'above', mixed: false, ppsm_minor: 200000, avg_price_minor: 7000000 },
]
const DISTRICTS = [
  { zone_id: 1, count: 5, dev_class: 'far_above', mixed: false, ppsm_minor: 900000, avg_price_minor: 9000000 },
  { zone_id: 2, count: 6, dev_class: 'below', mixed: false, ppsm_minor: 100000, avg_price_minor: 5200000 },
]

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
  // PB-13 (пункт 1): choropleth читает districts; regions сохранён
  // в API (additive) и в фикстуре — доказательство не-источника.
  districts: DISTRICTS,
  regions: REGIONS,
  ppsm_stats: PPSM,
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

function mockPB12(page: Page) {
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
    if (p.endsWith('/api/objects/map')) return json(MAP)
    // PB-30: nationwide-эндпоинт pill — квантили p02/p98 фикстуры.
    if (p.endsWith('/api/objects/map/stats')) {
      const st = MAP.ppsm_stats
      return json({ n: st.n, p02_minor: st.ppsm_p02_minor, p98_minor: st.ppsm_p98_minor, currency: st.currency })
    }
    if (p.endsWith('/api/geocode')) return json(GEO)
    if (p.includes('/api/zones/geojson')) {
      return json({ type: 'FeatureCollection', features: [] })
    }
    return route.fulfill({ status: 404, body: 'no' })
  })
}

// --- Пункт 1: choropleth-granularity — заливка строится по districts
// (geojson запрошен по district-id; regions 11/12 в фикстуре —
// доказательство, что regions не источник), areas в ответе есть, но
// choropleth их не читает (PB-13: intermediate-гранулярность).

test('PB12-1: choropleth читает districts — geojson по district-id', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB12(page)
  // Route перехвата регистрируется ПОСЛЕ mockPB12: Playwright диспатчит
  // первым последним зарегистрированным роутом — geojson уходит сюда.
  const ids: number[] = []
  void page.route('**/api/zones/geojson*', (route) => {
    const raw = new URL(route.request().url()).searchParams.get('ids') ?? ''
    const req = raw.split(',').filter(Boolean).map(Number)
    ids.push(...req)
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        type: 'FeatureCollection',
        features: req.map((id) => ({
          type: 'Feature',
          id,
          properties: { id },
          geometry: {
            type: 'Polygon',
            coordinates: [[[14.0, 50.0], [14.8, 50.0], [14.8, 50.1], [14.0, 50.1], [14.0, 50.0]]],
          },
        })),
      }),
    })
  })
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  await expect.poll(() => ids.length, { timeout: 10_000 }).toBeGreaterThan(0)
  expect([...ids].sort((a, b) => a - b)).toEqual([1, 2])
})

// --- Пункт 2: белая шапка (Valuo) — сплошной белый фон, без blur;
// функциональность шапки цела.

test('PB12-2: белая шапка — bg-card + без blur, функциональность цела', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB12(page)
  await page.goto('/')
  await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
  const header = page.locator('.map-header-panel')
  // Панель непрозрачна в ЛЮБОЙ теме: фон = сплошной card-токен текущей
  // темы (light #ffffff → rgb(255, 255, 255); dark #16191e → rgb(22, 25, 30)),
  // без альфа-канала и без backdrop-blur.
  const styles = await header.evaluate((el) => {
    const cs = getComputedStyle(el)
    return {
      bg: cs.backgroundColor,
      blur: cs.backdropFilter || (cs as CSSStyleDeclaration & { webkitBackdropFilter?: string }).webkitBackdropFilter || '',
      card: getComputedStyle(document.documentElement).getPropertyValue('--card').trim(),
    }
  })
  const card = hexRGB(styles.card)
  const bgCh = (styles.bg.match(/\d+/g) ?? []).map(Number)
  expect(bgCh.length, `backgroundColor должен быть rgb-кортином, получено ${styles.bg}`).toBeGreaterThanOrEqual(3)
  expect(near(bgCh.slice(0, 3), card, 0), `backgroundColor должен быть сплошным card-токеном ${styles.card}, получено ${styles.bg}`).toBe(true)
  expect(styles.blur === '' || styles.blur === 'none').toBe(true)
  // Функциональность сохранена: вордмарк (≥md — на <md левая группа
  // свёрнута, PB-61 ось 1: единый ряд не душит поиск), поиск, heart,
  // Filtrovat.
  const mq12 = await page.evaluate(() => window.matchMedia('(min-width: 768px)').matches)
  if (mq12) await expect(header.locator('text=propertyboss')).toBeVisible()
  await expect(header.locator('.map-search input')).toBeVisible()
  await expect(header.locator('.map-heart')).toBeVisible()
  await expect(header.getByRole('button', { name: 'Filtrovat', exact: true })).toBeVisible()
})

// --- Пункт 3: правые контролы шапки как у Valuo — PB-35 (решение
// владельца 12.12): на ≥md в ряду 1 кластер [Koupě|Pronájem] [Filtrovat]
// [heart]; на <md — heart (ряд 1) + иконка Filtrovat (ряд 2).

test('PB12-3: правый кластер шапки — сегмент + Filtrovat + heart (≥md); <md — heart + Filtrovat (ряд 2)', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB12(page)
  await page.goto('/')
  await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
  const header = page.locator('.map-header-panel')
  const seq = await header.evaluate((el) => {
    const mq = window.matchMedia('(min-width: 768px)').matches
    // .map-clear («×» поиска, PB-13: видна всегда) — chrome строки
    // поиска, не правый кластер; утверждается отдельно в PB12-5.
    const visible = Array.from(el.querySelectorAll('button')).filter((n) => {
      if (n.classList.contains('map-clear')) return false
      const r = n.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    })
    return {
      mq,
      order: visible.map((n) =>
        n.classList.contains('map-heart')
          ? 'heart'
          : n.getAttribute('aria-label') === 'Filtrovat'
            ? 'filtrovat'
            : (n.textContent || '').trim(),
      ),
    }
  })
  if (seq.mq) {
    // Valuo: сегмент, Filtrovat, heart — heart крайний справа.
    expect(seq.order).toEqual(['Koupě', 'Pronájem', 'Filtrovat', 'heart'])
  } else {
    // <md: кластер скрыт; heart (ряд 1) + иконка Filtrovat (ряд 2).
    expect(seq.order).toEqual(['heart', 'filtrovat'])
  }
})

// --- Пункт 3: legend endpoints — значения ПО ОБЕ СТОРОНЫ градиента,
// единица «Kč/m²» у каждого endpoint (Valuo-формат).

test('PB12-4: legend endpoints — значения по обе стороны градиента с единицей', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB12(page)
  await page.goto('/')
  await page.waitForSelector('.map-page', { timeout: 20_000 })
  const pill = page.getByLabel('Rozsah ceny za m²')
  await expect(pill).toBeVisible({ timeout: 20_000 })
  const spans = pill.locator(':scope > span')
  await expect(spans).toHaveCount(3)
  const minSpan = spans.nth(0)
  const gradSpan = spans.nth(1)
  const maxSpan = spans.nth(2)
  await expect(gradSpan).toHaveClass(/map-grad/)
  // PB task3: endpoint-значения с единицей — квантили p02–p98 (мок:
  // 30 129 и 104 041 Kč/m²). Разделитель тысяч зависит от локали
  // проекта (ru: пробел/узкий пробел, en: запятая) — принимается любой.
  await expect(minSpan).toContainText(/30[\s,]129/)
  await expect(minSpan).toContainText('Kč/m²')
  await expect(maxSpan).toContainText(/104[\s,]041/)
  await expect(maxSpan).toContainText('Kč/m²')
  // Горизонтальный порядок: min → градиент → max.
  const b0 = await minSpan.boundingBox()
  const b1 = await gradSpan.boundingBox()
  const b2 = await maxSpan.boundingBox()
  expect(b0).not.toBeNull()
  expect(b1).not.toBeNull()
  expect(b2).not.toBeNull()
  expect(b0!.x + b0!.width).toBeLessThanOrEqual(b1!.x + 1)
  expect(b1!.x + b1!.width).toBeLessThanOrEqual(b2!.x + 1)
})

// --- Пункт 3: поиск — trailing «×» очищает запрос; PB-13: «×» видна
// ВСЕГДА — при пустом input disabled. PB-42: контейнер поиска :=
// Valuo-pill (bg-card + inset-ring + тень); цветовые утверждения
// контейнера тема-зависимы и живут в pb42.spec (PB42-1/2/4); border
// остаётся 0px — ring выполнен inset box-shadow, не CSS-border
// (box-model инвариантна, CLS-safe).

test('PB12-5: поиск — «×» видна всегда и очищает; ring — inset-тень, не border (PB-42)', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB12(page)
  await page.goto('/')
  await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
  const search = page.locator('.map-header-panel .map-search')
  await expect(search).toHaveCount(1)
  const st = await search.evaluate((el) => {
    const cs = getComputedStyle(el)
    return {
      borders: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth],
      shadow: cs.boxShadow,
    }
  })
  expect(st.borders.every((b) => b === '0px')).toBe(true)
  // PB-42: ring — inset box-shadow (не border) + drop-тень Valuo.
  expect(st.shadow).toContain('inset')
  expect(st.shadow).toContain('0px 1px 2px')
  const input = search.locator('input')
  const clear = search.locator('.map-clear')
  // PB-13: при пустом input «×» видна в disabled-состоянии.
  await expect(clear).toBeVisible()
  await expect(clear).toHaveAttribute('aria-disabled', 'true')
  await input.fill('Praha 1')
  await expect(clear).toHaveText('×')
  await expect(clear).toHaveAttribute('aria-disabled', 'false')
  await clear.click()
  await expect(input).toHaveValue('')
  // PB-13: после очистки «×» остаётся в DOM (disabled), не скрывается.
  await expect(clear).toHaveCount(1)
  await expect(clear).toHaveAttribute('aria-disabled', 'true')
})
