// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-12
// PB-11 — приёмочные тесты обоих пунктов:
// 1. map aggregation: choropleth заливается по агрегатному ряду всех
//    объектов зон bbox (PB-11: districts; PB-12 источник — regions), а не
//    только по area-типам; номерные маркеры (pins) — opt-in чекбокс
//    «Markery objektů» в поповере «Vrstvy» (дефолтный вид Valuo —
//    choropleth без маркеров); функционал маркеров (попап, aria-label,
//    шторка) сохранён полностью;
// 2. шапка (Valuo, PB task1): панель НЕПРОЗРАЧНА — bg-card без альфы и
//    backdrop-blur (решение владельца 12.12); computed-фон = card-токен
//    текущей темы (light #ffffff / dark #16191e), функциональность шапки
//    (вордмарк, поиск, heart, Filtrovat) сохранена;
//    PB task1 §1: сегмент Koupě/Pronájem переехал в диалог фильтров.
// Additive-only: areas в ответе API не удалены, чекбоксы не удалены.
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

// District-фикстура: 2 зоны по ВСЕМ объектам bbox; areas намеренно
// ПУСТЫ — choropleth-заливка и geojson-запрос должны идти только по
// агрегатному ряду (доказательство: choropleth не читает areas).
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
  districts: DISTRICTS,
  // PB-12 (пункт 1): regions в API сохранены (additive); PB-13:
  // choropleth читает districts — фикстура дублирует тот же ряд
  // (зоны 1/2), чтобы PB11-1 утверждал ids [1, 2] по districts.
  regions: DISTRICTS,
  ppsm_stats: PPSM,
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
  attributes: { condition: 'good', floor: '3', year_built: '1998' },
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

function mockPB11(page: Page) {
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
    if (/\/api\/objects\/\d+$/.test(p)) return json(OBJ)
    if (p.endsWith('/api/objects')) {
      return json({ total: 1, page: 1, per_page: 50, objects: [OBJ] })
    }
    if (p.includes('/api/zones/geojson')) {
      return json({ type: 'FeatureCollection', features: [] })
    }
    return route.fulfill({ status: 404, body: 'no' })
  })
}

// --- Пункт 1: дефолтный вид — choropleth по агрегатным зонам, маркеров нет.

test('PB11-1: дефолтный вид — choropleth по агрегатным зонам, маркеров нет', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB11(page)
  // Route перехвата регистрируется ПОСЛЕ mockPB11: Playwright диспатчит
  // первым последним зарегистрированным роутом — geojson уходит сюда.
  const ids: number[] = []
  void page.route('**/api/zones/geojson*', (route) => {
    ids.push(...new URL(route.request().url()).searchParams.get('ids')!.split(',').map(Number))
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ type: 'FeatureCollection', features: [] }),
    })
  })
  await page.goto('/')
  await page.waitForSelector('.map-canvas', { timeout: 20_000 })
  // Choropleth-источник — агрегатный ряд (PB-13: districts; в
  // фикстуре regions дублирует те же зоны 1/2; areas пусты — если бы
  // choropleth читал areas, запроса не было бы).
  await expect.poll(() => ids.length, { timeout: 10_000 }).toBeGreaterThan(0)
  expect([...ids].sort((a, b) => a - b)).toEqual([1, 2])
  // Дефолтный вид Valuo: номерных маркеров на карте НЕТ (opt-in PB-11).
  await expect(page.locator('.map-pin')).toHaveCount(0)
})

// --- Пункт 1: маркеры opt-in — 8-й чекбокс «Markery objektů», по
// умолчанию выключен; включение возвращает пины, выключение скрывает.

test('PB11-2: маркеры opt-in — чекбокс включает и скрывает пины', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB11(page)
  await page.goto('/')
  await page.waitForSelector('.map-page', { timeout: 20_000 })
  // По умолчанию маркеров нет; в поповере 9 чекбоксов, 9-й — маркеры
  // (PB-57 пункт 1 добавил «Choropleth cen» четвёртым).
  await expect(page.locator('.map-pin')).toHaveCount(0)
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  const panel = page.locator('.map-layers')
  await expect(panel.locator('input[type="checkbox"]')).toHaveCount(9)
  const cb = panel.getByLabel('Markery objektů')
  await expect(cb).not.toBeChecked()
  // Включение — пины появляются (функционал сохранён: режим points).
  await cb.check()
  await expect(page.locator('.map-pin')).toHaveCount(1, { timeout: 10_000 })
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  // Выключение — пины снова скрыты (обратимость, additive-only).
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await cb.uncheck()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await expect(page.locator('.map-pin')).toHaveCount(0, { timeout: 10_000 })
})

// --- Пункт 2: шапка — сплошная белая полоса (Valuo: белый header с
// тенью), функциональность цела.

test('PB11-3: шапка opaque-white (Valuo), функциональность цела', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB11(page)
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
  // Функциональность сохранена: вордмарк, поиск, heart, Filtrovat.
  // PB-61 ось 1: левая группа (вордмарк + сабтйтл) видна ≥md и
  // свёрнута <md — единый ряд не душит поле поиска (тот же гейт,
  // что pb12-2/pb13-1; <md-ветка усиливает инвариант hidden).
  const mq11 = await page.evaluate(() => window.matchMedia('(min-width: 768px)').matches)
  if (mq11) await expect(header.locator('text=propertyboss')).toBeVisible()
  else await expect(header.locator('text=propertyboss')).toBeHidden()
  await expect(header.locator('.map-search input')).toBeVisible()
  // PB-35: Valuo-кластер — сегмент Koupě/Pronájem в шапке на ≥md;
  // на <md кластер скрыт (функционал сегмента утверждается в pb7-2/
  // pb27-3 внутри диалога, PB35-1/2 — в шапке).
  const vw = page.viewportSize()?.width ?? 1440
  if (vw >= 768) {
    await expect(header.getByRole('button', { name: 'Pronájem', exact: true })).toHaveCount(1)
    await expect(header.getByRole('button', { name: 'Koupě', exact: true })).toHaveCount(1)
  } else {
    await expect(header.getByRole('button', { name: 'Pronájem', exact: true })).toHaveCount(0)
    await expect(header.getByRole('button', { name: 'Koupě', exact: true })).toHaveCount(0)
  }
  await expect(header.locator('.map-heart')).toBeVisible()
  await expect(header.getByRole('button', { name: 'Filtrovat', exact: true })).toBeVisible()
})