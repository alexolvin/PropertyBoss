// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-08
// PB-1 — приёмочные тесты map-интерфейса (все 8 пунктов задания):
// автодополнение адреса, фильтры map-view, сортировка списка,
// deep-link состояния в URL, слои (база/кадастр/тепло), попап пина,
// KPI области, характеристики строки шторки.
// Тесты утверждают точные русские строки (ключи i18n зеркальны в
// en.json — те же 28 ключей), поэтому локаль закреплена как ru во
// всех проектах; обе локали вьют покрываются существующим сьютом.
import { test, expect, type Locator, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

if (!fs.existsSync(path.join(process.cwd(), 'playwright.config.ts'))) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

function pinRu(page: Page) {
  page.addInitScript(() => localStorage.setItem('pb.locale', 'ru'))
}

// PB-10 (пункт 2): нижняя панель со счётчиком — opt-in чекбоксом «Panel
// seznamu» в поповере «Vrstvy» ( Valuo нижней панели не имеет): включаем
// перед сценариями, где шторка нужна (сортировка, попап, характеристики).
async function enableSheet(page: Page) {
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.locator('.map-layers').getByLabel('Panel seznamu').check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
}

// PB-11 (пункт 1): маркеры — opt-in; включаем чекбоксом «Markery
// objektů» в поповере «Vrstvy» перед сценариями с пинами (попап,
// aria-label, клик).
async function enableMarkers(page: Page) {
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.locator('.map-layers').getByLabel('Markery objektů').check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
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

// Точки с ценами/площадями (PB-1): попап и KPI требуют новых полей.
const MAP = {
  mode: 'points',
  total: 2,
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
    {
      id: 2,
      lat: 50.062,
      lng: 14.452,
      dev_class: 'none',
      has_valuation: false,
      price_minor: null,
      currency: null,
      area_sqm: null,
      ppsm_minor: null,
    },
  ],
  cells: [],
  areas: [],
  // PB-1 (пункт 7): агрегаты цены за м² по всему множеству.
  ppsm_stats: {
    n: 120,
    avg_minor: 152000,
    median_minor: 140000,
    min_minor: 95000,
    max_minor: 260000,
    currency: 'CZK',
  },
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
  valuation: { price_deviation: -0.1, interval_low_minor: 1, interval_high_minor: 2, sample_size: 10 },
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
  // PB-1 (пункты 6/8): характеристики строки и попапа.
  attributes: { condition: 'good', floor: '3', year_built: '1998' },
}

// Объект без характеристик — для проверки «—» в строке шторки.
const OBJ_BARE = {
  ...OBJ,
  id: 2,
  address: 'Test 2',
  area_sqm: null,
  rooms: null,
  attributes: null,
}

const GEO = {
  results: [
    { display_name: 'Václavské náměstí, Praha', lat: 50.081, lng: 14.427, type: 'square' },
    { display_name: 'Pařížská 15, Praha', lat: 50.09, lng: 14.42, type: 'street' },
  ],
}

const CAD_GJ = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { id: 1 },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [[14.4, 50.05], [14.42, 50.05], [14.42, 50.07], [14.4, 50.07], [14.4, 50.05]],
        ],
      },
    },
  ],
}

const MIN_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f4f5f7' } }],
}

interface PB1Mocks {
  mapBody?: unknown
  geoBody?: unknown
  cadastralStatus?: number
}

// Роутер с записью вызовов: map/list/geocode — для утверждений о
// параметрах запроса; cadastralHits — счётчик запросов кадастра.
function mockPB1(page: Page, m: PB1Mocks = {}) {
  const mapBody = m.mapBody ?? MAP
  const geoBody = m.geoBody ?? GEO
  const mapCalls: URLSearchParams[] = []
  const listCalls: URLSearchParams[] = []
  const geoCalls: URLSearchParams[] = []
  let cadastralHits = 0
  void page.route('**/tiles.openfreemap.org/**', (route) => {
    if (route.request().url().includes('/styles/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MIN_STYLE) })
    }
    return route.fulfill({ status: 204, body: '' })
  })
  void page.route('**/ags.cuzk.cz/**', (route) => {
    cadastralHits += 1
    if (m.cadastralStatus === 500) return route.fulfill({ status: 500, body: 'boom' })
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(CAD_GJ) })
  })
  void page.route('**/api/**', (route) => {
    const u = new URL(route.request().url())
    const p = u.pathname.replace(/\/+$/, '')
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    if (p.endsWith('/api/meta')) return json(META)
    if (p.endsWith('/api/geocode')) {
      geoCalls.push(u.searchParams)
      return json(geoBody)
    }
    if (p.endsWith('/api/objects/map')) {
      mapCalls.push(u.searchParams)
      return json(mapBody)
    }
    if (/\/api\/objects\/\d+$/.test(p)) return json(OBJ)
    if (p.endsWith('/api/objects')) {
      listCalls.push(u.searchParams)
      return json({ total: 2, page: 1, per_page: 50, objects: [OBJ, OBJ_BARE] })
    }
    if (p.includes('/api/zones/geojson')) return json({ type: 'FeatureCollection', features: [] })
    return route.fulfill({ status: 404, body: 'no' })
  })
  return { mapCalls, listCalls, geoCalls, cadastralHits: () => cadastralHits }
}

const hashOf = (page: Page) => page.evaluate(() => window.location.hash)
const decodedHash = (page: Page) => hashOf(page).then(decodeURIComponent)

// Остановка попапа перед кликом: после открытия MapLibre перевякоривает
// карточку (anchor-right → anchor-top-right), а раскрытие шторки в mid
// ресайзит in-flow область карты — под параллельной нагрузкой эти
// смещения растягиваются на секунды и приходят пачками (мутирует не сам
// попап, а его экранное положение внутри контейнера карты). Клик в
// движении разрывается между mousedown и mouseup: click приходит на
// предка — без навигации. Ждём, пока бокс ссылки не перестанет меняться
// три замера подряд (~300 мс покоя).
async function waitForSettled(loc: Locator, timeoutMs = 5_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  let prev = ''
  let stable = 0
  while (Date.now() < deadline) {
    const box = await loc.boundingBox().catch(() => null)
    const cur = box ? `${Math.round(box.x)}:${Math.round(box.y)}` : ''
    stable = cur !== '' && cur === prev ? stable + 1 : 0
    prev = cur
    if (stable >= 2) return true
    await new Promise((r) => setTimeout(r, 150))
  }
  return false
}

// --- Пункт 1: автодополнение адреса (комбобокс + перелёт при выборе).

test('PB1-1: автодополнение — listbox, клавиатура, перелёт и перезапрос', async ({ page }) => {
  pinRu(page)
  const m = mockPB1(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  const input = page.locator('.map-search input')
  await expect(input).toHaveAttribute('role', 'combobox')
  await expect(input).toHaveAttribute('aria-autocomplete', 'list')
  await input.fill('Praha')
  const list = page.locator('#pb-ac-list')
  await expect(list).toBeVisible({ timeout: 10_000 })
  await expect(list).toHaveAttribute('role', 'listbox')
  const opts = list.locator('[role="option"]')
  await expect(opts).toHaveCount(2)
  await expect(opts.nth(0)).toHaveText('Václavské náměstí, Praha')
  await expect(input).toHaveAttribute('aria-expanded', 'true')
  await expect
    .poll(() => m.geoCalls.length, { timeout: 10_000 })
    .toBeGreaterThan(0)
  expect(m.geoCalls[0].get('q')).toBe('Praha')
  expect(m.geoCalls[0].get('country')).toBe('CZ')
  expect(m.geoCalls[0].get('limit')).toBe('5')
  await input.press('ArrowDown')
  await expect(opts.nth(0)).toHaveAttribute('aria-selected', 'true')
  await input.press('Enter')
  await expect(list).toBeHidden()
  await expect(input).toHaveValue('Václavské náměstí, Praha')
  // Перелёт к подсказке → moveend → URL и перезагрузка выборки с q.
  await expect(page).toHaveURL(/lat=50\.081/, { timeout: 10_000 })
  await expect
    .poll(() => m.mapCalls.some((c) => c.get('q') === 'Václavské náměstí, Praha'), {
      timeout: 10_000,
    })
    .toBe(true)
})

test('PB1-1: автодополнение — пустая выдача показывает «Nenalezeno»', async ({ page }) => {
  pinRu(page)
  mockPB1(page, { geoBody: { results: [] } })
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  await page.locator('.map-search input').fill('xyzzy')
  // PB-10 (пункт 1): чешская лексика автодополнения фиксирована вне локали.
  await expect(page.getByText('Nenalezeno')).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('#pb-ac-list')).toHaveCount(0)
})

// --- Пункт 2: фильтры map-view (применение, параметры, URL, сброс).

test('PB1-2: фильтры — применение даёт параметры API и URL', async ({ page }) => {
  pinRu(page)
  const m = mockPB1(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  await expect
    .poll(() => m.mapCalls.length, { timeout: 10_000 })
    .toBeGreaterThan(0)
  // PB-10 (пункт 1): кнопка chrome карты — чешская лексика вне локали;
  // сам диалог остаётся локализованным (i18n ru/en сохранены).
  await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg).toBeVisible()
  await expect(dlg).toHaveAttribute('aria-label', 'Фильтры')
  // PB task1 §1: сделка — сегмент Koupě/Pronájem в диалоге (селекта
  // «Сделка» больше нет); клик ставит deal_type=sale сразу (URL +
  // синхронизация черновика — «Применить» выбор не затирает).
  await dlg.getByRole('button', { name: 'Koupě', exact: true }).click()
  // Select'ы внутри <label> без aria-label: текст label включает
  // option'ы, поэтому точное совпадение невозможно — поиск по
  // подстроке (имена уникальны в рамках диалога).
  await dlg.getByLabel('Тип объекта').selectOption('flat')
  await dlg.getByLabel('Цена, мин (CZK)', { exact: true }).fill('1000000')
  await dlg.getByLabel('Цена, макс (CZK)', { exact: true }).fill('5000000')
  await dlg.getByLabel('Площадь, мин (м²)', { exact: true }).fill('30')
  await dlg.getByLabel('Площадь, макс (м²)', { exact: true }).fill('80')
  await dlg.getByLabel('Состояние').selectOption('good')
  await dlg.getByLabel('Комнаты').selectOption('3')
  await dlg.getByLabel('Форма собственности').selectOption('osobni')
  await dlg.getByRole('button', { name: 'Применить' }).click()
  await expect(dlg).toBeHidden()
  // Цены в фильтре — в мажорных единицах (Кč), в API — минорные (×100).
  const h = await decodedHash(page)
  expect(h).toContain('deal_type=sale')
  expect(h).toContain('property_type=flat')
  expect(h).toContain('price_min=1000000')
  expect(h).toContain('price_max=5000000')
  expect(h).toContain('area_min=30')
  expect(h).toContain('area_max=80')
  expect(h).toContain('condition=good')
  expect(h).toContain('rooms=3')
  expect(h).toContain('ownership_type=osobni')
  await expect
    .poll(() => m.mapCalls.length, { timeout: 10_000 })
    .toBeGreaterThanOrEqual(2)
  const last = m.mapCalls[m.mapCalls.length - 1]
  expect(last.get('country')).toBe('CZ')
  expect(last.get('deal_type')).toBe('sale')
  expect(last.get('property_type')).toBe('flat')
  expect(last.get('price_min')).toBe('100000000')
  expect(last.get('price_max')).toBe('500000000')
  expect(last.get('area_min')).toBe('30')
  expect(last.get('area_max')).toBe('80')
  expect(last.get('condition')).toBe('good')
  expect(last.get('rooms')).toBe('3')
  expect(last.get('ownership_type')).toBe('osobni')
})

test('PB1-2: фильтры — невалидный диапазон блокирует применение, сброс очищает', async ({ page }) => {
  pinRu(page)
  const m = mockPB1(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  await expect
    .poll(() => m.mapCalls.length, { timeout: 10_000 })
    .toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByLabel('Цена, мин (CZK)', { exact: true }).fill('5000000')
  await dlg.getByLabel('Цена, макс (CZK)', { exact: true }).fill('1000000')
  await dlg.getByRole('button', { name: 'Применить' }).click()
  await expect(dlg).toBeVisible()
  await expect(dlg.getByText('Проверьте границы')).toBeVisible()
  await dlg.getByRole('button', { name: 'Сбросить фильтры' }).click()
  await expect(dlg).toBeHidden()
  const h = await hashOf(page)
  expect(h).not.toContain('price_min')
  expect(h).not.toContain('price_max')
  await expect
    .poll(() => m.mapCalls.length, { timeout: 10_000 })
    .toBeGreaterThanOrEqual(2)
  const last = m.mapCalls[m.mapCalls.length - 1]
  expect(last.get('price_min')).toBeNull()
  expect(last.get('price_max')).toBeNull()
  expect(last.get('condition')).toBeNull()
})

// --- Пункт 3: сортировка списка шторки.

test('PB1-3: сортировка — 6 значений, URL и параметр API списка', async ({ page }) => {
  pinRu(page)
  const m = mockPB1(page)
  await page.goto('/')
  // PB-10 (пункт 2): шторка opt-in — включаем, затем сортировка внутри.
  await enableSheet(page)
  await page.waitForSelector('.sheet-handle', { timeout: 20_000 })
  // Сортировка живёт внутри sheet: mid → expanded (при expanded
  // подтягивается список objects, эффект listObjects).
  await page.locator('.sheet-handle').click()
  await page.locator('.sheet-handle').click()
  const sortSel = page.getByLabel('Сортировка', { exact: true })
  await expect(sortSel.locator('option')).toHaveCount(6)
  await sortSel.selectOption('price_asc')
  await expect(page).toHaveURL(/sort=price_asc/, { timeout: 10_000 })
  // Повторный listObjects уходит после смены state.sort, но fetch асинхронен:
  // poll по length>0 проходил бы ещё на date_desc-запросе раскрытия шторки.
  // Ждём, доки ПОСЛЕДНИЙ запрос списка отразит выбранную сортировку.
  await expect
    .poll(() => m.listCalls[m.listCalls.length - 1]?.get('sort'), { timeout: 10_000 })
    .toBe('price_asc')
})

// --- Пункт 4: deep-link — восстановление из URL и откат «назад».

test('PB1-4: deep-link — состояние восстанавливается из URL', async ({ page }) => {
  pinRu(page)
  const m = mockPB1(page)
  await page.goto('/#/map?lat=50.1&lng=14.5&zoom=13&condition=good&sort=price_desc&layers=heat&country=CZ')
  await page.waitForSelector('.map-page', { timeout: 20_000 })
  await expect
    .poll(() => m.mapCalls.some((c) => c.get('condition') === 'good'), { timeout: 10_000 })
    .toBe(true)
  // Сортировка внутри sheet: открыть шторку (collapsed → mid).
  // PB-10 (пункт 2): шторка opt-in — включаем чекбоксом «Panel seznamu».
  await enableSheet(page)
  await page.locator('.sheet-handle').click()
  await expect(page.getByLabel('Сортировка', { exact: true })).toHaveValue('price_desc')
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  const panel = page.locator('.map-layers')
  await expect(panel).toBeVisible()
  await expect(panel.getByLabel('Teplá mapa cen')).toBeChecked()
  await expect(panel.getByLabel('Katastr (ČÚZK)')).not.toBeChecked()
  // Вид карты записан в URL (replace при монтировании).
  await expect(page).toHaveURL(/lat=50\.10000/, { timeout: 10_000 })
})

test('PB1-4: deep-link — мусор отбрасывается, «назад» откатывает фильтры', async ({ page }) => {
  pinRu(page)
  const m = mockPB1(page)
  await page.goto('/#/map?lat=999&lng=abc&zoom=77&sort=bogus&condition=good')
  await page.waitForSelector('.map-page', { timeout: 20_000 })
  // Санитизация: невалидные значения отброшены, дефолты подставлены.
  // Сортировка внутри sheet: открыть шторку (collapsed → mid).
  // PB-10 (пункт 2): шторка opt-in — включаем чекбоксом «Panel seznamu».
  await enableSheet(page)
  await page.locator('.sheet-handle').click()
  await expect(page.getByLabel('Сортировка', { exact: true })).toHaveValue('date_desc')
  await expect(page).toHaveURL(/lat=50\.05000/, { timeout: 10_000 })
  expect(await page.url()).not.toContain('999')
  await expect
    .poll(() => m.mapCalls.some((c) => c.get('condition') === 'good'), { timeout: 10_000 })
    .toBe(true)
  // Применение фильтра — push в историю навигации.
  await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByLabel('Состояние').selectOption('renovated')
  await dlg.getByRole('button', { name: 'Применить' }).click()
  await expect(page).toHaveURL(/condition=renovated/, { timeout: 10_000 })
  await expect
    .poll(() => m.mapCalls.length, { timeout: 10_000 })
    .toBeGreaterThanOrEqual(2)
  expect(m.mapCalls[m.mapCalls.length - 1].get('condition')).toBe('renovated')
  // «Назад» — возврат к предыдущему состоянию (condition=good).
  const nBefore = m.mapCalls.length
  await page.goBack()
  await expect(page).toHaveURL(/condition=good/, { timeout: 10_000 })
  await expect
    .poll(() => m.mapCalls.length, { timeout: 10_000 })
    .toBeGreaterThan(nBefore)
  expect(m.mapCalls[m.mapCalls.length - 1].get('condition')).toBe('good')
})

// --- Пункт 5: слои (база, кадастр ČÚZK, тепловая карта).

test('PB1-5: слои — включение, запрос кадастра и состояние в URL', async ({ page }) => {
  pinRu(page)
  const m = mockPB1(page)
  await page.goto('/')
  await page.waitForSelector('.map-page', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  const panel = page.locator('.map-layers')
  await expect(panel).toBeVisible()
  // PB-8 (пункт 2): 4-й чекбокс — легенда отклонений (opt-in слой).
  // PB-9 (пункт 2): чекбоксы KPI-полосы и панели разделов; PB-10 (пункт 2):
  // чекбокс нижней панели; PB-11 (пункт 1): чекбокс маркеров; PB-57
  // (пункт 1): чекбокс «Choropleth cen» — всего 9.
  await expect(panel.locator('input[type="checkbox"]')).toHaveCount(9)
  // PB-31 (пункт 1): с выключенным слоем credit ČÚZK в атрибуции нет —
  // контрол собирает attribution только используемых источников.
  await expect(page.locator('.maplibregl-ctrl-attrib')).not.toContainText('ČÚZK')
  await panel.getByLabel('Katastr (ČÚZK)').check()
  await expect.poll(() => m.cadastralHits(), { timeout: 10_000 }).toBeGreaterThan(0)
  // PB-31 (пункт 1): с включённым слоем credit «© ČÚZK» появляется.
  await expect(page.locator('.maplibregl-ctrl-attrib')).toContainText('ČÚZK')
  await expect.poll(() => decodedHash(page)).toContain('layers=base,cadastral')
  await expect(panel.getByText('Katastr: vrstva nenačetla')).toHaveCount(0)
  await panel.getByLabel('Teplá mapa cen').check()
  await expect.poll(() => decodedHash(page)).toContain('layers=base,cadastral,heat')
  await panel.getByLabel('Základní mapa').uncheck()
  await expect.poll(() => decodedHash(page)).toContain('layers=cadastral,heat')
})

test('PB1-5: слои — ошибка кадастра показывает сообщение в панели', async ({ page }) => {
  pinRu(page)
  mockPB1(page, { cadastralStatus: 500 })
  await page.goto('/')
  await page.waitForSelector('.map-page', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  const panel = page.locator('.map-layers')
  await panel.getByLabel('Katastr (ČÚZK)').check()
  await expect(panel.getByText('Katastr: vrstva nenačetla')).toBeVisible({ timeout: 10_000 })
})

// --- Пункт 6: попап пина — карточка ≥4 полей + «Подробнее».

test('PB1-6: попап пина — карточка, aria-label пина и переход «Více»', async ({ page }) => {
  pinRu(page)
  mockPB1(page)
  await page.goto('/')
  // PB-10 (пункт 2): шторка opt-in — включаем (collapseSheet работает
  // только с существующей ручкой).
  await enableSheet(page)
  // PB-11 (пункт 1): маркеры opt-in — включаем до ожидания пина.
  await enableMarkers(page)
  await page.waitForSelector('.map-pin', { timeout: 20_000 })
  const pin = page.locator('.map-pin').first()
  // Осмысленный aria-label: класс отклонения + цена (символ валюты
  // зависит от CLDR браузера — утверждаем числовую часть).
  await expect(pin).toHaveAttribute('aria-label', /−15…−5%,\s*8\s*500\s*000/)
  await pin.click()
  const pop = page.locator('.maplibregl-popup-content')
  await expect(pop).toBeVisible({ timeout: 10_000 })
  await expect(pop.locator('.map-pop-title')).toHaveText('Test 1')
  const rows = pop.locator('.map-pop-row')
  await expect(rows.first()).toBeVisible()
  expect(await rows.count()).toBeGreaterThanOrEqual(4)
  const txt = (await pop.locator('.map-pop').textContent()) ?? ''
  expect(txt).toMatch(/8\s*500\s*000/)
  expect(txt).toMatch(/157\s*407/)
  // PB-10 (пункт 1): подписи попапа — чешская лексика; значения (хорошее)
  // остаются i18n — зеркало локализованного списка.
  expect(txt).toContain('Podlaží')
  expect(txt).toContain('хорошее')
  expect(txt).toContain('1998')
  const more = pop.locator('.map-pop-more')
  await expect(more).toHaveText('Více')
  await expect(more).toHaveAttribute('href', '#/objects/1')
  // Положение mid укорачивает контейнер карты, а .maplibregl-map имеет
  // overflow:hidden — низ попапа (вместе со ссылкой «Подробнее») срезается
  // границей контейнера, и физический клик в срезанную зону не доходит до
  // ссылки. Перед кликом опускаем шторку в collapsed (тапы по ручке
  // mid→expanded→collapsed): контейнер карты становится во весь экран и
  // попап помещается целиком.
  const sheet = page.locator('.map-sheet')
  const handle = page.locator('.sheet-handle')
  async function collapseSheet(): Promise<void> {
    for (let i = 0; i < 3; i++) {
      if (/map-sheet-collapsed/.test((await sheet.getAttribute('class')) ?? '')) return
      await handle.click()
      await waitForSettled(sheet)
    }
  }
  // Реальный клик с повтором: под параллельной нагрузкой гейта попап
  // садится несколько секунд (перевякоривание MapLibre + ресайз карты
  // шторкой), и клик в движении разрывается между mousedown и mouseup —
  // click приходит на предка попапа, без навигации. Перед каждым кликом
  // ждём остановку карточки (waitForSettled); попытка, попавшая в карту
  // и закрывшая попап, — переоткрываем пином. Ссылка уже сверена выше.
  let navigated = false
  for (let i = 0; i < 6 && !navigated; i++) {
    if (!(await more.isVisible().catch(() => false))) {
      await pin.click()
      await expect(pop).toBeVisible({ timeout: 3_000 })
    }
    await collapseSheet()
    if (await waitForSettled(more)) {
      await more.click({ timeout: 3_000 }).catch(() => {})
      navigated = await page
        .waitForURL(/#\/objects\/1/, { timeout: 1_500 })
        .then(() => true)
        .catch(() => false)
    }
  }
  expect(navigated, 'переход по «Подробнее» не сработал за 6 попыток').toBe(true)
})

// --- Пункт 7: KPI области (ср./медиана/диапазон цены за м² + n).

test('PB1-7: KPI области — агрегаты и размер выборки', async ({ page }) => {
  pinRu(page)
  mockPB1(page)
  await page.goto('/')
  await page.waitForSelector('.map-page', { timeout: 20_000 })
  // PB-9 (пункт 2): KPI-полоса — opt-in (Valuo статистики не имеет);
  // включаем чекбоксом «Panel statistik» в поповере «Vrstvy».
  // PB-10 (пункт 1): подписи KPI — чешская лексика вне локали.
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.getByLabel('Panel statistik').check()
  const kpi = page.locator('.map-kpi')
  await expect(kpi).toBeVisible({ timeout: 10_000 })
  const txt = (await kpi.textContent()) ?? ''
  expect(txt).toContain('prům.')
  expect(txt).toContain('medián')
  expect(txt).toContain('rozpětí')
  expect(txt).toContain('n=120')
  expect(txt).toMatch(/1\s*520/)
  expect(txt).toMatch(/1\s*400/)
  expect(txt).toMatch(/950/)
  expect(txt).toMatch(/2\s*600/)
})

test('PB1-7: KPI — без агрегатов сервера строка скрыта', async ({ page }) => {
  pinRu(page)
  mockPB1(page, { mapBody: { ...MAP, ppsm_stats: null } })
  await page.goto('/')
  // PB-11 (пункт 1): маркеры opt-in — включаем вместе с KPI в одной
  // сессии поповера; пин служит сигналом загрузки карты.
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.locator('.map-layers').getByLabel('Markery objektů').check()
  await page.locator('.map-layers').getByLabel('Panel statistik').check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.waitForSelector('.map-pin', { timeout: 20_000 })
  // PB-9 (пункт 2): KPI opt-in — включаем; без агрегатов сервера
  // строка по-прежнему скрыта.
  await expect(page.locator('.map-kpi')).toHaveCount(0)
})

// --- Пункт 8: характеристики строки шторки (пустые — «—»).

test('PB1-8: строка шторки — площадь/комнаты/этаж/состояние/год, пустые «—»', async ({ page }) => {
  pinRu(page)
  mockPB1(page)
  await page.goto('/')
  // PB-10 (пункт 2): шторка opt-in — включаем чекбоксом «Panel seznamu».
  await enableSheet(page)
  await page.waitForSelector('.sheet-handle', { timeout: 20_000 })
  await page.locator('.sheet-handle').click()
  await page.locator('.sheet-handle').click()
  const facts = page.locator('.sheet-list .row-facts')
  await expect(facts).toHaveCount(2)
  const full = (await facts.nth(0).textContent()) ?? ''
  expect(full).toContain('Площадь: 54')
  expect(full).toContain('2 комн.')
  expect(full).toContain('Этаж: 3')
  expect(full).toContain('Состояние: хорошее')
  expect(full).toContain('Год: 1998')
  const bare = (await facts.nth(1).textContent()) ?? ''
  expect(bare).toContain('Площадь: —')
  expect(bare).toContain('Комнаты: —')
  expect(bare).toContain('Этаж: —')
  expect(bare).toContain('Состояние: —')
  expect(bare).toContain('Год: —')
})