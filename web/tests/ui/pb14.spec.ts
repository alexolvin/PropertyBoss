// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-09
// PB-14 — приёмочные тесты доводки chrome к Valuo (фаза 3 continued):
// 1. (пункт 2) глиф «Filtrovat» — lucide SlidersHorizontal: ≥6 ортогональных
//    path (M+H/V, без диагоналей L/Z — у воронки Filter они есть);
//    функционал цел: клик открывает диалог фильтров, Escape закрывает.
// 2. (пункт 3) сегмент Koupě/Pronájem — pill-контейнер Valuo: серая
//    подложка (bg-muted = CSS-токен --muted) без обводки; активный
//    сегмент — белый highlight (--valuo-white; PB-24 пункт 3, ранее
//    bg-card); aria-pressed и deal_type в URL — регрессия PB6-5/PB8-2.
// 3. (пункт 4) placeholder поиска — «Zadejte adresu» (чешская формулировка
//    Valuo фиксирована вне локали).
// Все 12 проектов: утверждения не зависят от локали (чешская лексика
// фиксирована вне локали) и от темы (цвета сверяются с CSS-токенами :root).
import { test, expect, type Page } from '@playwright/test'

if (!process.cwd().includes('web')) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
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

// ppsm_stats — для grad-pill (не предмет теста, но страница грузится
// полностью: chrome рендерится в том же состоянии, что и в приёмке).
const MAP = {
  mode: 'points',
  total: 0,
  points: [],
  cells: [],
  areas: [],
  ppsm_stats: {
    n: 120,
    avg_minor: 152000,
    median_minor: 140000,
    min_minor: 95000,
    max_minor: 260000,
    ppsm_p02_minor: 105000,
    ppsm_p98_minor: 240000,
    currency: 'CZK',
  },
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

function mockPB14(page: Page) {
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
    if (p.endsWith('/api/objects/map')) return json(MAP)
    if (p.includes('/api/zones/geojson')) return json({ type: 'FeatureCollection', features: [] })
    return route.fulfill({ status: 404, body: 'no' })
  })
}

// hex-токен → 'rgb(r, g, b)' для сверки с computed backgroundColor;
// минифицированный CSS отдаёт шортхенд (#fff — light --card): раскрываем
// 3-символьный в 6-символьный (прецедент hexRGB в pb13.spec.ts).
function hexToRgb(hex: string): string {
  const s = hex.trim().replace('#', '')
  const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s
  const n = parseInt(full, 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
}

test('PB14-1: Filtrovat — sliders-глиф; сегмент — pill Valuo в диалоге; placeholder — «Zadejte adresu»', async ({ page }) => {
  mockPB14(page)
  await page.goto('/')
  await page.waitForSelector('.map-header-panel', { timeout: 20_000 })

  // Пункт 2: глиф Filtrovat — SlidersHorizontal: ≥6 ортогональных path
  // (M+H/V); воронка Filter (диагонали L/l/Z) отсутствует.
  const filt = page.getByRole('button', { name: 'Filtrovat', exact: true })
  await expect(filt).toBeVisible()
  const glyph = await filt.locator('svg').evaluate((svg) => {
    const paths = Array.from(svg.querySelectorAll('path'))
    return {
      count: paths.length,
      diagonal: paths.filter((p) => /[LlZz]/.test(p.getAttribute('d') ?? '')).length,
    }
  })
  expect(glyph.count).toBeGreaterThanOrEqual(6)
  expect(glyph.diagonal).toBe(0)
  // Функционал цел: клик открывает диалог фильтров.
  await filt.click()
  const dlg = page.getByRole('dialog')
  await expect(dlg).toBeVisible()

  // Пункт 3 (PB task1 §1: сегмент переехал из шапки в диалог):
  // pill-контейнер — серая подложка (--muted) без обводки.
  const seg = dlg.locator('[role="group"][aria-label="Prodej / pronájem"]')
  await expect(seg).toBeVisible()
  const tokens = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement)
    return {
      muted: root.getPropertyValue('--muted').trim(),
      valuoWhite: root.getPropertyValue('--valuo-white').trim(),
    }
  })
  const segStyles = await seg.evaluate((el) => {
    const cs = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    return {
      bg: cs.backgroundColor,
      border: cs.borderTopWidth,
      radius: parseFloat(cs.borderTopLeftRadius),
      half: r.height / 2,
    }
  })
  expect(segStyles.bg).toBe(hexToRgb(tokens.muted))
  expect(segStyles.border).toBe('0px')
  // Пилюля: радиус скругления ≥ половины высоты (rounded-full).
  expect(segStyles.radius).toBeGreaterThanOrEqual(segStyles.half)
  // PB-24 (пункт 3): активный сегмент — белый highlight
  // (--valuo-white); неактивный — прозрачный.
  const rent = dlg.getByRole('button', { name: 'Pronájem', exact: true })
  const sale = dlg.getByRole('button', { name: 'Koupě', exact: true })
  await rent.click()
  await expect(rent).toHaveAttribute('aria-pressed', 'true')
  await expect(sale).toHaveAttribute('aria-pressed', 'false')
  expect(await rent.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    hexToRgb(tokens.valuoWhite),
  )
  expect(await sale.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
  // Повторный клик по активному — сброс (регрессия PB6-5).
  await rent.click()
  await expect(rent).toHaveAttribute('aria-pressed', 'false')
  // Escape закрывает диалог.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // Пункт 4: placeholder поиска — чешская формулировка Valuo.
  await expect(page.locator('.map-search input')).toHaveAttribute('placeholder', 'Zadejte adresu')
})