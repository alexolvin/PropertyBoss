// Last modified: 2026-12-13
// PB-45 — хром фильтра «Filtrovat» := Valuo drawer (паритет, решение
// владельца 13.12). Probe pb44 (live Valuo 1440×900, light):
//   Valuo: правая панель 448×820 (отступы top/right/bottom 40),
//     bg white, radius 45px (xl:rounded-[45px]), shadow-3xl
//     rgba(0,0,0,0.08) 0 8px 13px, бэкдроп fixed inset-0 bg-black/25
//     (не responsive-gated — затемняет и mobile); ниже xl — w-screen
//     шторка.
//   PB (до правки): центрированная нижняя шторка max-w-30rem,
//     radius 0, border-t, без бэкдропа (Dialog-примитив: бэкдроп на
//     стороне вызывающего — U07).
// Правка PB-45: на xl (≥1280) фильтр — правый drawer 28rem с отступами
//   40px, radius 45px, shadow-3xl, overflow-y-auto; mobile (<xl) —
//   текущая full-width шторка (Valuo mobile truth = w-screen шторка);
//   бэкдроп .map-filter-backdrop bg-black/25 на всех вьюпортах, тап по
//   нему = onClose. Внутренние контролы (native select'ы, тёмная
//   primary-кнопка) — система токенов PB, не тронуты (product-наблюдение
//   отчёта PB-44).
// Приёмка: desktop — геометрия/радиус/тень/бэкдроп; mobile — шторка
//   инвариантна + бэкдроп; Escape и тап по бэкдропу закрывают;
//   «Применить» закрывает диалог (регрессия U07 focus/Escape).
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

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

function mockPB45(page: Page) {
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
    if (p.endsWith('/api/objects/map/stats')) {
      const st = MAP.ppsm_stats
      return json({ n: st.n, p02_minor: st.ppsm_p02_minor, p98_minor: st.ppsm_p98_minor, currency: st.currency })
    }
    if (p.endsWith('/api/objects')) return json({ total: 1, page: 1, per_page: 50, objects: [] })
    if (p.includes('/api/zones/geojson')) return json({ type: 'FeatureCollection', features: [] })
    return route.fulfill({ status: 404, body: 'no' })
  })
}

async function openFilters(page: Page) {
  await page.locator('button[aria-label="Filtrovat"]:visible').first().click()
  await expect(page.locator('[role="dialog"]')).toBeVisible()
}

async function rectOf(page: Page, sel: string) {
  return page.locator(sel).first().evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  })
}

test.describe('desktop 1440×900 — drawer', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('PB45-1: фильтр — правый drawer: 448×820, отступы 40, radius 45, shadow-3xl, бэкдроп', async ({ page }) => {
    pinRu(page)
    mockPB45(page)
    await page.goto('/')
    await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
    await openFilters(page)
    const r = await rectOf(page, '[role="dialog"]')
    // Valuo probe pb44: x952 y40 w448 h820 @1440×900 (right/top/bottom 40).
    expect(Math.round(r.x)).toBe(952)
    expect(Math.round(r.y)).toBe(40)
    expect(Math.round(r.w)).toBe(448)
    expect(Math.round(r.h)).toBe(820)
    const st = await page.locator('[role="dialog"]').first().evaluate((el) => {
      const s = getComputedStyle(el)
      return { radius: parseFloat(s.borderRadius), shadow: s.boxShadow, border: s.borderTopWidth }
    })
    expect(st.radius, 'radius 45px (Valuo xl:rounded-[45px])').toBe(45)
    expect(st.shadow, 'shadow-3xl 0 8px 13px rgba(0,0,0,0.08)').toContain('0px 8px 13px')
    expect(st.border, 'на xl без border-t (drawer floating)').toBe('0px')
    // Бэкдроп: fixed inset-0, bg-black/25, покрывает вьюпорт.
    const bd = await rectOf(page, '.map-filter-backdrop')
    expect(Math.round(bd.w)).toBe(1440)
    expect(Math.round(bd.h)).toBe(900)
    const bdBg = await page
      .locator('.map-filter-backdrop')
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor)
    // Chromium сериализует tailwind bg-black/25 то как rgba, то как
    // oklab(0 0 0 / 0.25) — обе формы одного цвета.
    expect(bdBg).toMatch(/rgba\(0, 0, 0, 0\.25\)|oklab\(0 0 0 \/ 0\.25\)/)
  })

  test('PB45-2: тап по бэкдропу закрывает drawer', async ({ page }) => {
    pinRu(page)
    mockPB45(page)
    await page.goto('/')
    await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
    await openFilters(page)
    await page.mouse.click(200, 450)
    await expect(page.locator('[role="dialog"]')).toHaveCount(0)
  })
})

test.describe('mobile 375×667 — шторка инвариантна', () => {
  test.use({ viewport: { width: 375, height: 667 } })

  test('PB45-3: <xl — full-width нижняя шторка (Valuo mobile truth = w-screen) + бэкдроп', async ({ page }) => {
    pinRu(page)
    mockPB45(page)
    await page.goto('/')
    await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
    await openFilters(page)
    const r = await rectOf(page, '[role="dialog"]')
    expect(Math.round(r.x)).toBe(0)
    expect(Math.round(r.w)).toBe(375)
    expect(Math.round(r.y + r.h)).toBe(667)
    const st = await page.locator('[role="dialog"]').first().evaluate((el) => {
      const s = getComputedStyle(el)
      return { radius: parseFloat(s.borderRadius), borderTop: s.borderTopWidth }
    })
    expect(st.radius, 'шторка без drawer-radius').toBeLessThan(45)
    expect(st.borderTop, 'border-t шторки цел').toBe('1px')
    const bdBg = await page
      .locator('.map-filter-backdrop')
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor)
    // См. PB45-1: rgba или oklab — одна и та же сериализация bg-black/25.
    expect(bdBg, 'бэкдроп и на mobile (Valuo не gating-ит его)')
      .toMatch(/rgba\(0, 0, 0, 0\.25\)|oklab\(0 0 0 \/ 0\.25\)/)
  })
})

test('PB45-4: Escape закрывает drawer (регрессия U07 Dialog-примитив)', async ({ page }) => {
  pinRu(page)
  mockPB45(page)
  await page.goto('/')
  await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
  await openFilters(page)
  await page.keyboard.press('Escape')
  await expect(page.locator('[role="dialog"]')).toHaveCount(0)
})

test('PB45-5: «Применить» применяет и закрывает (регрессия draft/apply)', async ({ page }) => {
  pinRu(page)
  mockPB45(page)
  await page.goto('/')
  await page.waitForSelector('.map-header-panel', { timeout: 20_000 })
  await openFilters(page)
  await page.locator('[role="dialog"] input[type="number"]').first().fill('1000000')
  await page.locator('[role="dialog"] button', { hasText: 'Применить' }).first().click()
  await expect(page.locator('[role="dialog"]')).toHaveCount(0)
})