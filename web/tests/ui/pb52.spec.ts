// Last modified: 2026-12-14
// PB-52 — ZonePage zones.trend_down-счётчик := human-форма с группировкой
// тысяч по локали. Truth: probe pb52
// `.a/reports/pb52_zone_trend_grouping_2026-12-14/` — прод #/zones/8057
// (Praha): «+58,3 % из 2773 с историей» (ru) / «+58.3% of 2773 with
// history» (en) — машинная форма, тогда как в том же dl соседние числа
// human: «9 830», «7 262 057 CZK», «87 098 CZK / м²». Стандарт — U23
// «без машинной формы» и convention файла: n_objects/цены идут через
// toLocaleString, i18n — только за слово; ключ zones.trend_down без
// плюрализации (ru/en.json проверены), поэтому отформатированная строка
// передаётся в интерполяцию как есть.
// Приёмка PB52-1 (все 12 проектных вьюпортов): группировка ru (NBSP)
// и en (запятая) в trend_down; машинной формы нет; регрессия уже-
// human n_objects и median цены того же dl.
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

if (!fs.existsSync(path.join(process.cwd(), 'playwright.config.ts'))) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

// ZoneCard из прод-зонда (Praha #8057): тренд +58,3 % при 2773 объектов
// с историей из 9830; цены/медиана как на проде.
const ZONE = {
  zone: {
    id: 8057,
    country: 'CZ',
    level: 'region',
    name: 'Hlavní město Praha',
    external_code: 'CZ010',
    parent_name: null,
    source: 'test',
  },
  n_objects: 9830,
  median_price_minor: 726205700,
  avg_price_minor: 779177500,
  avg_ppsm_minor: 8709800,
  currency: 'CZK',
  trend_down_share: 0.5827,
  trend_reason: null,
  trend_n: 2773,
  zone_color_min_n: 30,
}

function mockPB52(page: Page) {
  void page.route('**/api/**', async (route) => {
    const p = new URL(route.request().url()).pathname.replace(/\/+$/, '')
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    // meta.currencies читает ZonePage (exponent для formatMoney) — пустой
    // мок роняет рендер (meta.currencies.find от undefined).
    if (p.endsWith('/api/meta'))
      return json({
        currencies: [{ code: 'CZK', exponent: 2 }],
        countries: ['CZ'],
        market_currencies: { CZ: 'CZK' },
        deal_types: ['sale', 'rent'],
        fx_last_rate_date: null,
      })
    if (p.endsWith('/api/zones/8057')) return json(ZONE)
    return route.fulfill({ status: 404, body: 'no' })
  })
}

const isRu = (testInfo: TestInfo) => testInfo.project.name.endsWith('-ru')
function pinLocale(page: Page, testInfo: TestInfo) {
  page.addInitScript((l) => localStorage.setItem('pb.locale', l), isRu(testInfo) ? 'ru' : 'en')
}

// Группировка тысяч: ru — неразрывный пробел (U+00A0), en — запятая.
const grp = (ru: boolean) => (ru ? '[\\s\\u00A0]' : ',')

test('PB52-1: ZonePage — trend_down-счётчик с группировкой тысяч', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  const ru = isRu(testInfo)
  const G = grp(ru)
  mockPB52(page)
  await page.goto('/#/zones/8057')
  await page.waitForSelector('dl dt', { timeout: 20_000 })

  // zones.trend_down: «… из 2 773 с историей» (ru) / «… of 2,773 with
  // history» (en) — последний dd карточки.
  const trendDd = page.locator('dl dd').last()
  await expect(trendDd).toContainText(
    ru ? new RegExp(`2${G}773${G}с${G}историей`) : /of 2,773 with history/,
  )
  // Машинная форма счётчика отсутствует.
  await expect(trendDd).not.toContainText('2773')

  // Регрессия: n_objects (первый dd) уже human — «9 830» / «9,830».
  const nObjectsDd = page.locator('dl dd').nth(0)
  await expect(nObjectsDd).toContainText(ru ? new RegExp(`9${G}830`) : /9,830/)
  await expect(nObjectsDd).not.toContainText('9830')

  // Регрессия: median цены human — «7 262 057 CZK» (ru) / «CZK 7,262,057»
  // (en; между кодом валюты и числом — NBSP U+00A0, так Intl для en).
  const medianDd = page.locator('dl dd').nth(1)
  await expect(medianDd).toContainText(
    ru ? new RegExp(`7${G}262${G}057${G}CZK`) : /CZK[\s\u00A0]7,262,057/,
  )
})