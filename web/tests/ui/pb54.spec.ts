// Last modified: 2026-12-14
// PB-54 — Pager page-of: «Стр. 1 из 5152» / «Page 1 of 5,152» := human-форма
// с группировкой тысяч по локали. Truth: probe pb54
// `.a/reports/pb54_scope_2026-12-14/` — прод #/list: page-of «Стр. 1 из
// 5137» (машинная форма, 4 цифры без разделителя), тогда как соседние
// числа списка human («103 008 объектов», цены строк «4 200 000 CZK»).
// Механика: числа page/pages — JSX-дочерние выражения, а не i18n-
// интерполяция, поэтому sweep toLocaleString по t()-вызовам (PB-51/53,
// 82 места) этот слот пропустил. Стандарт — U23 «без машинной формы».
// Приёмка PB54-1..2 (все 12 проектных вьюпортов): группировка ru (NBSP)
// и en (запятая) в page-of, в том числе числа текущей страницы после
// перехода; машинной формы нет; регрессия малых чисел («из 20») и
// однострочности пагинации (E11). Все 12 вьюпортов — узкий контейнер
// (< 400px): префикс «Стр.» скрыт (E11: полная форма с группировкой —
// 293px при 288px контейнера 320px, замер pb54e), полная форма с
// префиксом проверяется ресайзом на 1280px внутри же теста.
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { assertPagerSingleLine } from './helpers'

if (!fs.existsSync(path.join(process.cwd(), 'playwright.config.ts'))) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

const T = '2026-09-08T12:30:00Z'

const OBJ = {
  id: 201,
  country: 'CZ',
  deal_type: 'sale',
  zone_id: 11,
  zone_name: 'Praha 5',
  zone_level: 'municipality',
  zone_source: 'test',
  title: null,
  address: 'Litovolská 3, Praha 5',
  attributes: {},
  attributes_unmapped: null,
  area_sqm: 45,
  rooms: 3,
  property_type: 'flat',
  seller_type: 'agency',
  seller_name: 'Test Reality',
  price_minor: 420000000,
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
  price_trend: null,
  price_history: [],
  listings: [],
  description_original: null,
  cover_photo: null,
  photos: [],
  lat: 50.084,
  lng: 14.432,
  geo_confidence: 'street',
  geom_kind: 'point',
}

function mockPB54(page: Page, total: number) {
  void page.route('**/api/**', async (route) => {
    const p = new URL(route.request().url()).pathname.replace(/\/+$/, '')
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    // meta.currencies читают ListPage (exponent для formatMoney) — пустой
    // мок роняет рендер.
    if (p.endsWith('/api/meta'))
      return json({
        currencies: [{ code: 'CZK', exponent: 2 }],
        countries: ['CZ'],
        market_currencies: { CZ: 'CZK' },
        deal_types: ['sale', 'rent'],
        fx_last_rate_date: null,
      })
    if (p.endsWith('/api/objects'))
      return json({ total, page: 1, per_page: 20, objects: [OBJ] })
    return route.fulfill({ status: 404, body: 'no' })
  })
}

const isRu = (testInfo: TestInfo) => testInfo.project.name.endsWith('-ru')
function pinLocale(page: Page, testInfo: TestInfo) {
  page.addInitScript((l) => localStorage.setItem('pb.locale', l), isRu(testInfo) ? 'ru' : 'en')
}

// Группировка тысяч: ru — неразрывный пробел (U+00A0), en — запятая.
const grp = (ru: boolean) => (ru ? '[\\s\\u00A0]' : ',')

test('PB54-1: ListPage — Pager page-of с группировкой тысяч по локали', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  const ru = isRu(testInfo)
  const G = grp(ru)
  // total 103040 при per_page 20 → 5152 страницы (прод-порядок величины).
  mockPB54(page, 103040)
  await page.goto('/#/list')
  await page.waitForSelector('.row', { timeout: 20_000 })

  const pageOf = page.locator('.page-of')
  // Узкий контейнер (< 400px): префикс «Стр.» скрыт, остаётся
  // «1 из 5 152» (ru, NBSP) / «1 of 5,152» (en).
  await expect(pageOf).toContainText(
    ru ? new RegExp(`1 из 5${G}152`) : /1 of 5,152/,
  )
  // Машинная форма числа страниц отсутствует.
  await expect(pageOf).not.toContainText('5152')
  // Префикс скрыт (display:none), не удалён из разметки.
  await expect(pageOf.locator('span').first()).toBeHidden()

  // Переход на последнюю страницу: число текущей страницы тоже human.
  const input = page.locator('nav.pager input[type="number"]')
  await input.fill('5152')
  await input.press('Enter')
  await expect(pageOf).toContainText(
    ru ? new RegExp(`5${G}152 из 5${G}152`) : /5,152 of 5,152/,
  )

  // E11 регрессия: строка пагинации не перенесена на две.
  await assertPagerSingleLine(page)

  // Десктоп (контейнер ≥ 400px): полная форма с префиксом — breakpoint
  // узкого режима отработал в обе стороны.
  await page.setViewportSize({ width: 1280, height: 900 })
  await expect(pageOf).toContainText(
    ru ? new RegExp(`Стр\\. 5${G}152 из 5${G}152`) : /Page 5,152 of 5,152/,
  )
  await expect(pageOf.locator('span').first()).toBeVisible()
  await assertPagerSingleLine(page)
})

test('PB54-2: ListPage — Pager малых чисел без разделителя (регрессия)', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  const ru = isRu(testInfo)
  // total 400 при per_page 20 → 20 страниц: разделитель не появляется.
  mockPB54(page, 400)
  await page.goto('/#/list')
  await page.waitForSelector('.row', { timeout: 20_000 })

  // Узкий контейнер: «1 из 20» / «1 of 20» (префикс скрыт).
  await expect(page.locator('.page-of')).toContainText(ru ? /1 из 20/ : /1 of 20/)
  // Десктоп: полная форма малых чисел.
  await page.setViewportSize({ width: 1280, height: 900 })
  await expect(page.locator('.page-of')).toContainText(
    ru ? /Стр\. 1 из 20/ : /Page 1 of 20/,
  )
})