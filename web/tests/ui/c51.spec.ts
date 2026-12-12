// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-08
// TZ-R1 C51 — приёмка исправлений UI по отзыву владельца (8 подпунктов):
// C51.1 тип сделки виден в строке и шторке (аренда — «/мес» + метка);
// C51.2 кроны — целые (цена и цена/м² без галер);
// C51.3 карточка шторки карты: цена + адрес — заголовок, статус оценки —
//      вторая строка;
// C51.4 характеристики — только пользовательские: метки attr_*, значения
//      val_*/_label; технические ключи и «протёкшие» i18n-ключи отфильтрованы;
// C51.5 площадь — одна на объект (area_sqm/total_area/usable_area —
//      взаимное исключение);
// C51.6 заголовок строки списка — адрес, не заголовок объявления;
// C51.7 битая обложка — единственный нейтральный плейсхолдер;
// C51.8 дефолты списка — активные объекты Чехии; сброс ведёт туда же.
//
// Состояния — мокапы (образец фикстур list.spec.ts / map.spec.ts /
// object.spec.ts): нужные сочетания данных (аренда, total_area, DISP_*,
// битые фото) в живых данных ненадёжны, а приёмка требует теста.
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

if (!fs.existsSync(path.join(process.cwd(), 'playwright.config.ts'))) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

const T = '2026-09-09T12:00:00Z'

// Локаль проекта (390-light-ru → ru). Без пинга app рендерит дефолтную
// локаль (ru) во ВСЕХ проектах — en-проекты проверяли бы ru-рендер.
const isRu = (testInfo: TestInfo) => testInfo.project.name.endsWith('-ru')
function pinLocale(page: Page, testInfo: TestInfo) {
  page.addInitScript((l) => localStorage.setItem('pb.locale', l), isRu(testInfo) ? 'ru' : 'en')
}

// PB-10 (пункт 2): нижняя панель opt-in — включаем чекбоксом «Panel
// seznamu» в поповере «Vrstvy» перед сценариями с карточкой шторки.
async function enableSheet(page: Page) {
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.locator('.map-layers').getByLabel('Panel seznamu').check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
}

// PB-11 (пункт 1): маркеры — opt-in; включаем чекбоксом «Markery
// objektů» в поповере «Vrstvy» перед сценариями с пинами.
async function enableMarkers(page: Page) {
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.locator('.map-layers').getByLabel('Markery objektů').check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
}

// Цифры строки без разделителей: «8 500 000 Kč» → «8500000».
// Совпадение с ожиданием доказывает и целость (галеры дали бы лишние
// цифры: «8 500 000,41» → «850000041»).
async function digitsOf(loc: ReturnType<Page['locator']>): Promise<string> {
  return (await loc.textContent())!.replace(/[^\d]/g, '')
}

function cover(n: number) {
  return {
    ord: n,
    original_url: 'https://reality.bazos.net/realty/946/',
    card_url: `/photos/946/${n}_card.webp`,
    list_url: `/photos/946/${n}_list.webp`,
  }
}

// Деньги — минорные (CZK, экспонента 2): 850000000 = 8 500 000 CZK.
function obj(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 1,
    country: 'CZ',
    deal_type: 'sale',
    zone_id: 10,
    zone_name: 'Brno',
    zone_level: 'municipality',
    zone_source: 'cuzk',
    address: 'Sokolovská 43/16, Brno, Centrum, ulice Sokolovská, 602 00',
    area_sqm: 54,
    rooms: 3,
    property_type: 'apartment',
    price_minor: 850000000,
    currency: 'CZK',
    price_display: null,
    valuation: null,
    not_modeled: false,
    hazard: null,
    status: 'active',
    delisted_reason: null,
    first_seen_at: T,
    last_seen_at: T,
    delisted_at: null,
    ...over,
  }
}

// 5 строк — состояния подпунктов C51:
//   id 1 — продажа, заголовок-маркетинг + адрес (C51.6), целая цена и
//          цена/м² (C51.2);
//   id 2 — аренда (C51.1: «/мес» + метка);
//   id 3 — площадь только в total_area (C51.5);
//   id 4 — площади нет ни одной (C51.5: причина в слоте);
//   id 5 — дробная цена 8 500,50 Kč → целые кроны (C51.2).
const LIST = {
  total: 5,
  page: 1,
  per_page: 20,
  objects: [
    obj({
      id: 1,
      title: 'Prodej rodinného domu s velikou zahradou a garáží',
      cover_photo: cover(1),
    }),
    obj({ id: 2, deal_type: 'rent', price_minor: 2100000, area_sqm: 40, rooms: 2, cover_photo: cover(2) }),
    obj({
      id: 3,
      area_sqm: null,
      attributes: { total_area: 80, usable_area: 70 },
      cover_photo: cover(3),
    }),
    obj({ id: 4, area_sqm: null, cover_photo: null }),
    obj({ id: 5, price_minor: 850050, area_sqm: null, cover_photo: null }),
  ],
}

function mockList(page: Page): void {
  void page.route('**/api/objects*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(LIST),
    }),
  )
}

test('C51.1/51.2/51.6: строка списка — тип сделки, целые кроны, заголовок-адрес', async ({
  page,
}, testInfo) => {
  pinLocale(page, testInfo)
  mockList(page)
  await page.goto('/#/list')
  await page.waitForSelector('.object-list .row', { timeout: 20_000 })
  const rows = page.locator('.object-list .row')
  expect(await rows.count()).toBe(5)
  const ru = isRu(testInfo)

  // C51.6: заголовок строки — адрес, не заголовок объявления площадки.
  const addr0 = rows.nth(0).locator('.addr')
  await expect(addr0).toContainText('Sokolovská')
  await expect(addr0).not.toContainText(/Prodej|zahradou/)

  // C51.1: тип сделки — в ключевых параметрах строки.
  await expect(rows.nth(0).locator('.row-facts')).toContainText(ru ? 'продажа' : 'sale')
  await expect(rows.nth(1).locator('.row-facts')).toContainText(ru ? 'аренда' : 'rent')

  // C51.1: цена аренды — за месяц (суффикс периода).
  const price1 = rows.nth(1).locator('.price')
  await expect(price1).toContainText(ru ? '/мес' : '/mo')
  expect(await digitsOf(price1), 'цена аренды').toBe('21000')

  // C51.2: кроны целые — цена, цена/м² (8 500 000 / 54 = 157 407 Kč).
  expect(await digitsOf(rows.nth(0).locator('.price')), 'цена продажи').toBe('8500000')
  expect(await digitsOf(rows.nth(0).locator('.price-sqm')), 'цена/м²').toBe('157407')

  // C51.2: дробная цена округляется до целых крон (8 500,50 → 8 501).
  expect(await digitsOf(rows.nth(4).locator('.price')), 'дробная цена').toBe('8501')
})

test('C51.5: список — площадь из total_area считается указанной', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockList(page)
  await page.goto('/#/list')
  await page.waitForSelector('.object-list .row', { timeout: 20_000 })
  const rows = page.locator('.object-list .row')
  const ru = isRu(testInfo)

  // id 3: площади нет в area_sqm, но есть total_area — ни «площадь не
  // указана», ни противоречивых строк (вмк-исключение).
  await expect(rows.nth(2).locator('.price-sqm'), 'total_area — площадь указана').toHaveCount(0)

  // id 4: площади нет ни одной из трёх — причина в слоте.
  await expect(rows.nth(3).locator('.price-sqm.muted')).toContainText(
    ru ? 'площадь не указана' : 'area not specified',
  )
})

test('C51.7: битая обложка — единственный плейсхолдер, img скрыт', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockList(page)
  // Обложки 1–4 «падают» (404) — браузерная иконка «сломанного»
  // изображения не должна появиться.
  void page.route('**/photos/**', (route) => route.fulfill({ status: 404, body: '' }))
  await page.goto('/#/list')
  await page.waitForSelector('.object-list .row', { timeout: 20_000 })
  const rows = page.locator('.object-list .row')

  // id 1: плейсхолдер ОДИН и видим; img остаётся в DOM (U15 считает
  // обложки) но скрыт — вместо него плейсхолдер.
  const cover0 = rows.nth(0).locator('.row-cover')
  await expect(cover0.locator('.cover-ph'), 'плейсхолдеров больше одного').toHaveCount(1)
  await expect(cover0.locator('.cover-ph')).toBeVisible()
  const img = cover0.locator('img.cover-img')
  await expect(img, 'обложка удалена из DOM (U15)').toHaveCount(1)
  await expect(img, 'битая обложка не скрыта').toBeHidden()

  // id 4: обложки нет вовсе — тот же единственный плейсхолдер.
  const cover3 = rows.nth(3).locator('.row-cover')
  await expect(cover3.locator('.cover-ph')).toBeVisible()
  await expect(cover3.locator('img.cover-img')).toHaveCount(0)
})

test('C51.8: дефолты списка — активные объекты Чехии; сброс ведёт в дефолт', async ({
  page,
}, testInfo) => {
  pinLocale(page, testInfo)
  const urls: string[] = []
  void page.route('**/api/objects*', (route) => {
    urls.push(route.request().url())
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(LIST),
    })
  })
  await page.goto('/#/list')
  await page.waitForSelector('.object-list .row', { timeout: 20_000 })

  // Дефолтный запрос — страна CZ, статус active.
  const first = new URL(urls[0])
  expect(first.searchParams.get('country'), 'дефолт: страна').toBe('CZ')
  expect(first.searchParams.get('status'), 'дефолт: статус').toBe('active')

  // Шторка при открытии показывает те же дефолты.
  await page.locator('.filter-btn[aria-haspopup="dialog"]').click()
  let sheet = page.locator('.sheet[role="dialog"]')
  await expect(sheet).toBeVisible()
  await expect(sheet.locator('.field select').nth(0)).toHaveValue('CZ')
  await expect(sheet.locator('.field select').nth(1)).toHaveValue('active')

  // Снять статус («все») и применить — запрос без status.
  await sheet.locator('.field select').nth(1).selectOption('')
  let before = urls.length
  await sheet.locator('.btn-primary').click()
  await expect
    .poll(
      () =>
        urls.slice(before).some((u) => {
          const p = new URL(u).searchParams
          return p.get('per_page') === '20' && !p.has('status')
        }),
      { timeout: 10_000 },
    )
    .toBe(true)

  // Сброс — возвращает к дефолту (CZ + active), не к «показать всё».
  await page.locator('.filter-btn[aria-haspopup="dialog"]').click()
  sheet = page.locator('.sheet[role="dialog"]')
  await expect(sheet).toBeVisible()
  before = urls.length
  await sheet.locator('.sheet-actions button').first().click()
  await expect
    .poll(
      () =>
        urls.slice(before).some((u) => {
          const p = new URL(u).searchParams
          return (
            p.get('per_page') === '20' && p.get('country') === 'CZ' && p.get('status') === 'active'
          )
        }),
      { timeout: 10_000 },
    )
    .toBe(true)
})

// Карта — мокап по образцу map.spec.ts: тайлы и API заменены, точка с
// арендным объектом (C51.1) и оценкой с отклонением (C51.3).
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
  // 320×568: пин в центре карты (default_lng/lat META) — вдали от правого
  // стека контролов; восточный сдвиг (50.051/14.441) на 320 накрывал пин
  // кнопкой «O mapě», и клик перехватывался. Позиция инцидентна ассерциям
  // (цена/адрес/отклонение) — см. отчёт PB task1.
  points: [{ id: 1, lat: 50.05, lng: 14.4, dev_class: 'below', has_valuation: true }],
  cells: [],
  areas: [],
}

const OBJ_RENT = {
  id: 1,
  country: 'CZ',
  deal_type: 'rent',
  zone_id: 1,
  zone_name: 'Praha',
  address: 'Test 1',
  area_sqm: 40,
  rooms: 2,
  price_minor: 2100000,
  currency: 'CZK',
  price_display: null,
  valuation: {
    model_version: 'v3.2',
    price_deviation: -0.1,
    null_reason: null,
    predicted_price_minor: 2300000,
    interval_low_minor: 2000000,
    interval_high_minor: 2600000,
    sample_size: 10,
    r_squared: 0.7,
    zone_fallback: false,
    computed_at: T,
  },
  not_modeled: false,
  hazard: null,
  status: 'active',
  lat: 50.05,
  lng: 14.4,
  geom_kind: 'point',
  geo_confidence: 'street',
  first_seen_at: T,
  last_seen_at: T,
  delisted_at: null,
  delisted_reason: null,
  cover_photo: null,
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

function mockMap(page: Page): void {
  void page.route('**/tiles.openfreemap.org/**', (route) => {
    if (route.request().url().includes('/styles/')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(MIN_STYLE),
      })
    }
    return route.fulfill({ status: 204, body: '' })
  })
  void page.route('**/api/**', (route) => {
    const p = new URL(route.request().url()).pathname.replace(/\/+$/, '')
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    if (p.endsWith('/api/meta')) return json(META)
    if (p.endsWith('/api/objects/map')) return json(MAP)
    if (/\/api\/objects\/\d+$/.test(p)) return json(OBJ_RENT)
    if (p.endsWith('/api/objects')) return json({ total: 1, page: 1, per_page: 50, objects: [OBJ_RENT] })
    if (p.includes('/api/zones/geojson')) return json({ type: 'FeatureCollection', features: [] })
    return route.fulfill({ status: 404, body: 'no' })
  })
}

test('C51.3/C51.1: карта — карточка шторки: цена+адрес заголовок, статус второй строкой', async ({
  page,
}, testInfo) => {
  pinLocale(page, testInfo)
  mockMap(page)
  await page.goto('/')
  // PB-11 (пункт 1): маркеры opt-in — включаем до ожидания пина.
  await enableMarkers(page)
  await page.waitForSelector('.map-pin', { timeout: 20_000 })
  // PB-10 (пункт 2): шторка opt-in — включаем до клика по метке.
  await enableSheet(page)
  await page.locator('.map-pin').first().click()
  const card = page.locator('.sheet-card')
  await expect(card).toBeVisible({ timeout: 15_000 })
  const ru = isRu(testInfo)

  // C51.1: цена аренды — за месяц.
  await expect(card.locator('.price')).toContainText(ru ? '/мес' : '/mo')

  // C51.3: первая строка — цена + адрес (заголовок идентифицирует
  // объект); статус оценки — отдельная вторая строка.
  const layout = await card.locator(':scope > span').first().evaluate((el) => {
    const kids = Array.from(el.children)
    const title = kids[0]
    return {
      titleHasPrice: !!title?.querySelector('.price'),
      titleHasAddr: !!title?.querySelector('.addr'),
      addrText: title?.querySelector('.addr')?.textContent?.trim() ?? '',
      devText: kids[1]?.textContent?.trim() ?? '',
      factsText: kids[3]?.textContent ?? '',
    }
  })
  expect(layout.titleHasPrice, 'цена не в заголовке карточки').toBe(true)
  expect(layout.titleHasAddr, 'адрес не в заголовке карточки').toBe(true)
  expect(layout.addrText).toBe('Test 1')
  expect(layout.devText, 'статус оценки не второй строкой').toMatch(/10\s?%/)
  // C51.1: тип сделки и параметры — в строке фактов карточки.
  expect(layout.factsText).toContain(ru ? 'аренда' : 'rent')
  expect(layout.factsText).toContain('40') // площадь в м²
})

// Полный объект для мокапа детальной (образец object.spec.ts).
function detailObject(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 777,
    country: 'CZ',
    deal_type: 'sale',
    zone_id: 10,
    zone_name: 'Brno',
    zone_level: 'municipality',
    zone_source: 'cuzk',
    address: 'Sokolovská 43, Brno',
    area_sqm: 54,
    rooms: 3,
    property_type: 'apartment',
    seller_type: 'private',
    seller_name: null,
    price_minor: 850000000,
    currency: 'CZK',
    price_display: null,
    valuation: {
      model_version: 'v3.2',
      price_deviation: -0.023,
      null_reason: null,
      predicted_price_minor: 870000000,
      interval_low_minor: 820000000,
      interval_high_minor: 920000000,
      sample_size: 140,
      r_squared: 0.71,
      zone_fallback: false,
      computed_at: T,
    },
    not_modeled: false,
    hazard: null,
    status: 'active',
    delisted_reason: null,
    first_seen_at: T,
    last_seen_at: T,
    delisted_at: null,
    price_history: [],
    listings: [],
    ...over,
  }
}

function mockObject(page: Page, id: number, over: Record<string, unknown>): void {
  void page.route(`**/api/objects/${id}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(detailObject({ id, ...over })),
    }),
  )
}

test('C51.4/51.5: объект — характеристики без технических ключей, площадь одна', async ({
  page,
}, testInfo) => {
  pinLocale(page, testInfo)
  mockObject(page, 777, {
    area_sqm: null,
    rooms: null,
    property_type: null,
    // mapped: total_area + usable_area (конфликт площадей), condition,
    // ownership_type, new_build «true» (строка), floor.
    attributes: {
      total_area: 80,
      usable_area: 70,
      condition: 'very_good',
      ownership_type: 'osobni',
      new_build: 'true',
      floor: 2,
    },
    // unmapped: планировка (код площадки), охранная зона с «протёкшим»
    // i18n-ключом в _label, этажность, торг-значения и технические ключи.
    attributes_unmapped: {
      disposition: 'DISP_2_KK',
      protection: ['heritageZone'],
      protection_label: 'offer.parameter.protectedArea.heritageZone.title',
      buildingType: 'nízkopodlažní',
      buildingType_label: 'nízkopodlažní',
      lowEnergy: 'Ne',
      price_note: 'včetně provize',
      ruian_id: '745123',
      realingo_category: 'FLAT5_KK',
      deal_type: 'sale',
      charges: '4000',
    },
  })
  await page.goto('/#/objects/777')
  await page.waitForSelector('.obj-head', { timeout: 20_000 })
  const ru = isRu(testInfo)

  const attrs = page
    .locator('main section.block')
    .filter({ has: page.locator('h2', { hasText: ru ? 'Характеристики' : 'Attributes' }) })
  const dlText = (await attrs.locator('dl').textContent())!

  // C51.4: пользовательские атрибуты — с метками и переводами.
  expect(dlText).toContain(ru ? 'Планировка' : 'Layout')
  expect(dlText).toContain('2+kk') // DISP_2_KK → читаемый код планировки
  expect(dlText).toContain(ru ? 'Этажность дома' : 'Building stories')
  expect(dlText).toContain(ru ? 'зона охраны памятников' : 'heritage zone')
  expect(dlText).toContain(ru ? 'очень хорошее' : 'very good')

  // C51.4: ни технических ключей, ни сырых кодов, ни «протёкших» i18n-ключей.
  expect(dlText).not.toMatch(/DISP_/)
  expect(dlText).not.toMatch(/ruian|FLAT5|realingo/i)
  expect(dlText).not.toContain('buildingType')
  expect(dlText).not.toContain('offer.parameter')
  expect(dlText).not.toContain('4000') // charges — служебная величина

  // C51.5: площадь ОДНА (area_sqm нет → total_area), usable_area не
  // дублируется и не противоречит.
  expect(dlText).toContain(ru ? 'Площадь' : 'Area')
  expect(dlText).toContain('80')
  expect(dlText).not.toContain('70')
  expect(dlText).not.toContain(ru ? 'Общая площадь' : 'Total area')

  // C51.5: «Не указано» — только комнаты и тип; площади там нет.
  const missing = attrs.locator('.not-specified')
  await expect(missing).toBeVisible()
  const missingText = (await missing.textContent())!
  expect(missingText).toMatch(ru ? /Комнаты/ : /Rooms/)
  expect(missingText).toMatch(ru ? /Тип/ : /Type/)
  expect(missingText).not.toMatch(ru ? /Площадь/ : /Area/)
})