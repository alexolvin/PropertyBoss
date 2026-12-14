// Last modified: 2026-12-14
// PB-55 — адрес строки/объекта := чистая строка без остаточных
// разделителей от пустых частей источника. Truth: прод-зонд pb55
// (`.a/reports/pb55_scope_2026-12-14/pb55_api_objects_p*.json`, 600
// объектов): 3 адреса в мусорной форме — «, Severní Porýní-
// Vestfálsko» (id 171925, ведущая запятая), «Obere Mühle 3, , Bavorsko»
// (171374), «Dobenaustraße 127a, , Sasko» (171372) — двойная запятая от
// пустой средней части; realingo-коннектор передаёт адрес источника
// как есть (parse.go TrimSpace только). Класс — пунктуационная гигиена
// строки (не число U23); фикс — слой отображения (cleanAddress в
// format.ts), БД хранит источник как есть (прецедент C51.7).
// Приёмка PB55-1..2 (все 12 проектных вьюпортов): строка #/list и
// подзаголовок #/objects/{id} показывают чистую строку; контроль
// чистого адреса не изменён; мусорных паттернов нет.
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

if (!fs.existsSync(path.join(process.cwd(), 'playwright.config.ts'))) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

const T = '2026-09-08T12:30:00Z'

const base = {
  country: 'CZ',
  deal_type: 'sale',
  zone_id: 11,
  zone_name: 'Praha 5',
  zone_level: 'municipality',
  zone_source: 'test',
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

// Три прод-формы мусора (pb55-зонд) + контроль чистого адреса.
const DIRTY = [
  { id: 171925, title: null, address: ', Severní Porýní-Vestfálsko', clean: 'Severní Porýní-Vestfálsko' },
  { id: 171374, title: null, address: 'Obere Mühle 3, , Bavorsko', clean: 'Obere Mühle 3, Bavorsko' },
  { id: 171372, title: null, address: 'Dobenaustraße 127a, , Sasko', clean: 'Dobenaustraße 127a, Sasko' },
  { id: 171300, title: null, address: 'Litovolská 3, Praha 5', clean: 'Litovolská 3, Praha 5' },
]

function mockPB55(page: Page) {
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
      return json({
        total: DIRTY.length,
        page: 1,
        per_page: 20,
        objects: DIRTY.map((d) => ({ ...base, ...d })),
      })
    if (p.endsWith('/api/objects/171925'))
      return json({
        ...base,
        id: 171925,
        title: 'Test inzerát',
        address: ', Severní Porýní-Vestfálsko',
      })
    return route.fulfill({ status: 404, body: 'no' })
  })
}

const isRu = (testInfo: TestInfo) => testInfo.project.name.endsWith('-ru')
function pinLocale(page: Page, testInfo: TestInfo) {
  page.addInitScript((l) => localStorage.setItem('pb.locale', l), isRu(testInfo) ? 'ru' : 'en')
}

const DIRTY_RE = /(^|,)\s*,|,\s*$|^\s*,/

test('PB55-1: ListPage — адрес строки без остаточных разделителей источника', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB55(page)
  await page.goto('/#/list')
  await page.waitForSelector('.row', { timeout: 20_000 })

  const addrs = page.locator('.row .addr')
  await expect(addrs).toHaveCount(DIRTY.length)
  // Точное соответствие чистой формы для каждой строки (порядок ответа).
  for (let i = 0; i < DIRTY.length; i++) {
    await expect(addrs.nth(i)).toHaveText(DIRTY[i].clean)
  }
  // Ни одной мусорной формы (ведущая/двойная запятая, висячий разделитель).
  const texts = await addrs.allTextContents()
  expect(texts.every((t) => !DIRTY_RE.test(t))).toBe(true)
})

test('PB55-2: ObjectPage — подзаголовок-адрес без разделителей (заголовок не тронут)', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB55(page)
  await page.goto('/#/objects/171925')
  await page.waitForSelector('.obj-head', { timeout: 20_000 })

  // Заголовок — title объявления (приоритет как прежде).
  await expect(page.locator('.obj-addr')).toHaveText('Test inzerát')
  // Подзаголовок — чистый адрес; мусорной формы нет.
  const sub = page.locator('.obj-head .obj-sub').first()
  await expect(sub).toHaveText('Severní Porýní-Vestfálsko')
  expect(DIRTY_RE.test(await sub.innerText())).toBe(false)
})