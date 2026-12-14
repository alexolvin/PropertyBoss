// Last modified: 2026-12-14
// PB-50 — диапазон площади в карточке конфигурации поиска := human-форма
// по локали: NUMERIC(10,2)-строка из БД («40.00») не интерполируется в
// dd как есть (машинная точка + нулевые доли в обеих локалях).
// Truth: probe pb50 `.a/reports/pb50_settings_area_format_2026-12-14/` —
// prod API min/max_area_sqm «40.00»/«120.00» → dd «40.00–120.00 м²» в ru
// И «40.00–120.00 m²» в en, тогда как цена в той же карточке human
// («200 000 – 800 000 CZK» / «200,000 – 800,000 CZK»); стандарт файла —
// priceRangeText (Intl по локали) и U23 «без машинной формы».
// Приёмка PB50-1 (все 12 проектных вьюпортов): целые «40–120», decimals
// «37,5–120,5» (ru) / «37.5–120.5» (en), машинной формы нет нигде в
// карточках; регрессия цены human-формата (priceRangeText не тронут).
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

if (!fs.existsSync(path.join(process.cwd(), 'playwright.config.ts'))) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

const T = '2026-09-08T12:30:00Z'

const CFG_A = {
  id: 31,
  source_id: 'bazos-reality',
  country: 'CZ',
  deal_type: 'sale',
  property_type: null,
  filter_attributes: {},
  min_area_sqm: '40.00',
  max_area_sqm: '120.00',
  min_price_minor: 20000000,
  max_price_minor: 80000000,
  currency: 'CZK',
  active: true,
  created_at: '2026-09-01T10:00:00Z',
  updated_at: T,
}

const CFG_B = {
  id: 32,
  source_id: 'bezrealitky',
  country: 'CZ',
  deal_type: 'rent',
  property_type: null,
  filter_attributes: {},
  min_area_sqm: '37.50',
  max_area_sqm: '120.50',
  min_price_minor: null,
  max_price_minor: null,
  currency: 'CZK',
  active: true,
  created_at: '2026-09-02T10:00:00Z',
  updated_at: T,
}

const isRu = (testInfo: TestInfo) => testInfo.project.name.endsWith('-ru')
function pinLocale(page: Page, testInfo: TestInfo) {
  page.addInitScript((l) => localStorage.setItem('pb.locale', l), isRu(testInfo) ? 'ru' : 'en')
}

test('PB50-1: карточка — диапазон площади human-форма по локали, без машинных долей', async ({
  page,
}, testInfo) => {
  pinLocale(page, testInfo)
  const ru = isRu(testInfo)
  void page.route('**/api/search-configs', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([CFG_A, CFG_B]),
    }),
  )
  void page.route('**/api/attribute-registry*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  )
  await page.goto('/#/settings')
  await page.waitForSelector('.item', { timeout: 20_000 })

  const dds = page.locator('.item dl dd')
  await expect(dds).toHaveCount(2)

  // Целые: машинные нулевые доли сняты; тире-разделитель как в вёрстке.
  await expect(dds.nth(0)).toHaveText(ru ? '40–120 м²' : '40–120 m²')
  // Десятичные: разделитель по локали (ru — запятая, en — точка),
  // хвостовые нули сняты (NUMERIC(10,2) → maximumFractionDigits 2).
  await expect(dds.nth(1)).toHaveText(ru ? '37,5–120,5 м²' : '37.5–120.5 m²')

  // Машинная форма не появляется нигде в карточках (strict mode:
  // проверка по каждой карточке отдельно).
  for (let i = 0; i < 2; i++) {
    await expect(page.locator('.item').nth(i)).not.toContainText('40.00')
    await expect(page.locator('.item').nth(i)).not.toContainText('37.50')
  }

  // Регрессия: цена в human-формате по локали (priceRangeText не тронут);
  //Intl ru использует неразрывный пробел — диапазон допустимых разделителей.
  await expect(page.locator('.item .item-sub').first()).toContainText(/200[^\d]{0,2}000/)
})