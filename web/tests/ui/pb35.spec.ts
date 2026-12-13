// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-12
// PB-35 — приёмочные тесты правого кластера шапки (Valuo probe6,
// решение владельца 12.12):
// 1. ≥md: правая сторона ряда 1 = сегмент [Koupě|Pronájem] +
//    «Filtrovat» (текст+иконка) + heart (крайний справа). Сегмент —
//    тот же обработчик setDealType, что и сегмент диалога (сразу:
//    URL + синхронизация черновика; aria-pressed производна от
//    state.deal_type — двусторонняя синхронизация автоматическая);
//    «Filtrovat» — тот же openFilters, что и иконка ряда 2; иконка
//    ряда 2 на ≥md скрыта (md:hidden) — ровно один «Filtrovat» на
//    вьюпорт (strict-mode safe).
// 2. <md: прежнее поведение — heart (ряд 1) + иконка Filtrovat (ряд 2);
//    кластер скрыт (hidden md:flex), точка входа — иконка ряда 2.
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
  ppsm_stats: {
    n: 120,
    avg_minor: 152000,
    median_minor: 140000,
    min_minor: 95000,
    max_minor: 260000,
    ppsm_p02_minor: 3012900,
    ppsm_p98_minor: 10404100,
    currency: 'CZK',
  },
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

function mockPB35(page: Page) {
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
    if (p.includes('/api/zones/geojson')) return json({ type: 'FeatureCollection', features: [] })
    return route.fulfill({ status: 404, body: 'no' })
  })
}

const hashOf = (page: Page) =>
  page.evaluate(() => decodeURIComponent(location.hash.toString()))

// --- Пункт 1 (≥md): Valuo-кластер ряда 1 — функциональность сегмента
// (сразу, URL + toggle-семантика) и двусторонняя синхронизация с
// сегментом диалога (общий setDealType, aria-pressed ∝ state).

test.describe('широкий вьюпорт', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('PB35-1: кластер — сегмент + Filtrovat; двусторонняя синхронизация с диалогом', async ({ page }) => {
    pinRu(page)
    mockPB35(page)
    await page.goto('/')
    await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
    const panel = page.locator('.map-header-panel')
    const cluster = panel.locator('.map-header-cluster')
    await expect(cluster).toBeVisible()
    const sale = cluster.getByRole('button', { name: 'Koupě', exact: true })
    const rent = cluster.getByRole('button', { name: 'Pronájem', exact: true })
    // По умолчанию deal_type нет: оба сегмента неактивны.
    await expect(sale).toHaveAttribute('aria-pressed', 'false')
    await expect(rent).toHaveAttribute('aria-pressed', 'false')
    // Клик по неактивному сегменту — ставит значение (сразу: URL).
    await sale.click()
    await expect(sale).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(async () => hashOf(page), { timeout: 10_000 }).toContain('deal_type=sale')
    // Клик по другому сегменту — переключает значение (toggle-семантика).
    await rent.click()
    await expect(sale).toHaveAttribute('aria-pressed', 'false')
    await expect(rent).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(async () => hashOf(page), { timeout: 10_000 }).toContain('deal_type=rent')
    // Повторный клик по активному — снимает («Не важно»).
    await rent.click()
    await expect(rent).toHaveAttribute('aria-pressed', 'false')
    await expect.poll(async () => hashOf(page), { timeout: 10_000 }).not.toContain('deal_type')
    // «Filtrovat» кластера — тот же openFilters, что и иконка ряда 2.
    await cluster.getByRole('button', { name: 'Filtrovat', exact: true }).click()
    const dlg = page.getByRole('dialog')
    await expect(dlg).toBeVisible()
    // Сегмент диалога ∝ state.deal_type (сейчас в шапке ничего не выбрано).
    await expect(dlg.getByRole('button', { name: 'Koupě', exact: true })).toHaveAttribute('aria-pressed', 'false')
    // PB-45: drawer модален — бэкдроп накрывает шапку, клик по сегменту
    // шапки при открытом диалоге перехватывается (семантика Valuo).
    const backdrop = page.locator('.map-filter-backdrop')
    await expect(backdrop).toBeVisible()
    const bbb = await backdrop.boundingBox()
    const cbb = await cluster.boundingBox()
    expect(bbb!.y).toBeLessThanOrEqual(cbb!.y)
    expect(bbb!.y + bbb!.height).toBeGreaterThanOrEqual(cbb!.y + cbb!.height)
    // Синхронизация шапка→диалог: общий state — закрыли диалог, поставили
    // сегмент в шапке, открыли диалог: сегмент диалога ∝ state.deal_type.
    await page.keyboard.press('Escape')
    await expect(dlg).toHaveCount(0)
    await sale.click()
    await cluster.getByRole('button', { name: 'Filtrovat', exact: true }).click()
    await expect(dlg).toBeVisible()
    await expect(dlg.getByRole('button', { name: 'Koupě', exact: true })).toHaveAttribute('aria-pressed', 'true')
    // Синхронизация диалог→шапка: клик в диалоге — aria-pressed кластера.
    await dlg.getByRole('button', { name: 'Pronájem', exact: true }).click()
    await expect(rent).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(async () => hashOf(page), { timeout: 10_000 }).toContain('deal_type=rent')
    // Escape — диалог закрыт; выбор сохранён (setDealType применяет сразу).
    await page.keyboard.press('Escape')
    await expect(dlg).toHaveCount(0)
    await expect(rent).toHaveAttribute('aria-pressed', 'true')
    // Тап-таргеты ≥44px (U41.2; кластер — header chrome, не .map-ctrl).
    const boxes = await cluster.locator('button').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect()
        return { w: r.width, h: r.height }
      }),
    )
    for (const b of boxes) {
      expect(b.h, JSON.stringify(b)).toBeGreaterThanOrEqual(44)
    }
  })
})

// --- Пункт 2 (<md): прежнее поведение — кластер скрыт, точка входа —
// иконка Filtrovat ряда 2; сегмент доступен в диалоге.

test('PB35-2: <md — кластер скрыт, вход в фильтры — иконка ряда 2', async ({ page }) => {
  pinRu(page)
  mockPB35(page)
  await page.goto('/')
  await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
  const panel = page.locator('.map-header-panel')
  // Кластер скрыт на <md (hidden md:flex).
  await expect(panel.locator('.map-header-cluster')).toBeHidden()
  // Сегмента нет в a11y-дереве шапки (count 0 — display:none).
  await expect(panel.getByRole('button', { name: 'Koupě', exact: true })).toHaveCount(0)
  await expect(panel.getByRole('button', { name: 'Pronájem', exact: true })).toHaveCount(0)
  // Иконка ряда 2 — видимая точка входа; открывает тот же диалог.
  const icon = panel.locator('.map-filt-row2')
  await expect(icon).toBeVisible()
  await icon.click()
  const dlg = page.getByRole('dialog')
  await expect(dlg).toBeVisible()
  // Сегмент deal-type доступен в диалоге (на <md — единственная точка входа).
  await expect(dlg.getByRole('button', { name: 'Pronájem', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dlg).toHaveCount(0)
})