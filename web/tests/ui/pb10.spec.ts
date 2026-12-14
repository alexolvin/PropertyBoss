// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-08
// PB-10 — приёмочные тесты обоих пунктов:
// 1. типографика: русские артефакты в chrome карты (кнопки, aria, контролы,
//    попап, легенда, KPI, popover слоёв) заменены чешской лексикой,
//    фиксированной вне локали (прецедент Koupě/Pronájem); i18n ru/en
//    сохранены для локализованных частей (диалог фильтров, значения
//    карточки/списка шторки);
// 2. нижняя панель (map-sheet) opt-in как KPI/легенда: по умолчанию ВЫКЛ,
//    чекбокс «Panel seznamu» в поповере «Vrstvy»; функционал и данные
//    сохранены полностью (сортировка, список, карточка).
// Локаль — как у проекта (ru/en проекты проверяют обе ветки i18n).
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

if (!fs.existsSync(path.join(process.cwd(), 'playwright.config.ts'))) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

// Кириллица (ру/укр/бел) — артефакт, которого в chrome быть не должно.
const CYR = /[А-Яа-яЁёІіЇїЄєҐґ]/

const isRu = (testInfo: TestInfo) => testInfo.project.name.endsWith('-ru')
function pinLocale(page: Page, testInfo: TestInfo) {
  page.addInitScript((l) => localStorage.setItem('pb.locale', l), isRu(testInfo) ? 'ru' : 'en')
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
      // 320×568: пин в центре карты (default_lng/lat META) — вдали от
      // правого стека контролов; восточный сдвиг (50.051/14.441) на 320
      // накрывал пин кнопкой «O mapě», и клик перехватывался. Позиция
      // инцидентна ассерциям (цена/адрес/отклонение) — см. отчёт PB task1.
      lat: 50.05,
      lng: 14.4,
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
  lat: 50.05,
  lng: 14.4,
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

function mockPB10(page: Page) {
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
    // Детальная объекта — для попапа пина (getObject при клике).
    if (/\/api\/objects\/\d+$/.test(p)) return json(OBJ)
    if (p.endsWith('/api/objects')) {
      return json({ total: 1, page: 1, per_page: 50, objects: [OBJ] })
    }
    if (p.includes('/api/zones/geojson')) return json({ type: 'FeatureCollection', features: [] })
    return route.fulfill({ status: 404, body: 'no' })
  })
}

// --- Пункт 2: нижняя панель opt-in — по умолчанию скрыта, чекбокс
// включает, данные (счётчик, список, сортировка) целы.

test('PB10-1: нижняя панель opt-in — скрыта по умолчанию, чекбокс включает, данные целы', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB10(page)
  await page.goto('/')
  await page.waitForSelector('.map-page', { timeout: 20_000 })
  // Valuo нижней панели не имеет — по умолчанию её нет.
  await expect(page.locator('.map-sheet')).toHaveCount(0)
  // Opt-in чекбоксом в поповере «Vrstvy»: 7-й, по умолчанию выключен.
  // PB-11 (пункт 1): + чекбокс маркеров; PB-57 (пункт 1): +
  // «Choropleth cen» — всего 9.
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  const panel = page.locator('.map-layers')
  await expect(panel.locator('input[type="checkbox"]')).toHaveCount(9)
  const cb = panel.getByLabel('Panel seznamu')
  await expect(cb).not.toBeChecked()
  await cb.check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  const sheet = page.locator('.map-sheet')
  await expect(sheet).toBeVisible()
  await expect(sheet).toHaveAttribute('aria-label', 'Objekty v oblasti')
  // Функционал сохранён: счётчик в ручке, список и сортировка внутри.
  await expect(sheet.locator('.sheet-handle')).toContainText('v oblasti')
  await page.locator('.sheet-handle').click()
  await page.locator('.sheet-handle').click()
  await expect(sheet.locator('.sheet-list .row')).toHaveCount(1)
  const sortLabel = isRu(testInfo) ? 'Сортировка' : 'Sort'
  await expect(page.getByLabel(sortLabel, { exact: true })).toBeVisible()
})

// --- Пункт 2: opt-in обратим — выключение скрывает панель, включение
// возвращает её (данные не теряются: список перезагружается тем же API).

test('PB10-2: нижняя панель opt-in обратима — выкл/вкл чекбоксом', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB10(page)
  await page.goto('/')
  await page.waitForSelector('.map-page', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  const cb = page.locator('.map-layers').getByLabel('Panel seznamu')
  await cb.check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await expect(page.locator('.map-sheet')).toBeVisible()
  // Выключение — панель снова скрыта (как до PB-10 по умолчанию).
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await cb.uncheck()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await expect(page.locator('.map-sheet')).toHaveCount(0)
  // Повторное включение — панель возвращается со счётчиком.
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await cb.check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await expect(page.locator('.map-sheet')).toBeVisible()
  await expect(page.locator('.map-sheet').locator('.sheet-handle')).toContainText('v oblasti')
})

// --- Пункт 1: типографика — в chrome карты (шапка, контролы, popover
// слоёв, легенда, KPI, ключи попапа) нет кириллицы; чешская лексика
// фиксирована вне локали. Значения i18n (ключи цен/комнат в попапе,
// карточка шторки) исключены — они зеркалят локализованные данные.

test('PB10-3: типографика — в chrome карты нет кириллицы (обе локали)', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB10(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  // Включаем весь опциональный chrome — полная проверка охвата.
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  const panel = page.locator('.map-layers')
  await panel.getByLabel('Legenda odchylek').check()
  await panel.getByLabel('Panel statistik').check()
  await panel.getByLabel('Panel seznamu').check()
  // PB-11 (пункт 1): маркеры opt-in — включаем для проверки попапа пина.
  await panel.getByLabel('Markery objektů').check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  // Попап пина: ключи — чешские; значения (комнаты/состояние) — i18n.
  await page.locator('.map-pin').first().click()
  await page.waitForSelector('.map-pop', { timeout: 10_000 })
  const chromeText = await page.evaluate(() => {
    const sels = [
      '.map-header-panel',
      '.map-ctrl',
      '.map-legend',
      '.map-kpi',
      '.map-pop-k',
      '.map-pop-more',
      '.map-sheet .sheet-handle',
    ]
    const out: string[] = []
    for (const sel of sels) {
      document.querySelectorAll(sel).forEach((el) => {
        const clone = el.cloneNode(true) as HTMLElement
        clone.querySelectorAll('.sr-only').forEach((n) => n.remove())
        out.push(clone.textContent ?? '')
      })
    }
    return out.join('\n')
  })
  // Чешская лексика на месте (прецедент Koupě/Pronájem).
  expect(chromeText).toContain('Cena')
  expect(chromeText).toContain('medián')
  expect(chromeText).not.toMatch(CYR)
  // PB task1 §3: текстовые кнопки нижнего ряда (Filtry/Vrstvy/Moje
  // umístění) удалены с экрана — контролы стали иконками, подписи в
  // aria-attribute. Чешская лексика подписей (фиксирована вне локали) —
  // присутствие + отсутствие кириллицы.
  const ctrlAria = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.map-ctrl'))
      .map((el) => el.getAttribute('aria-label') ?? '')
      .join('\n'),
  )
  expect(ctrlAria).toContain('Filtrovat')
  expect(ctrlAria).toContain('Vrstvy')
  expect(ctrlAria).toContain('Geolokace')
  expect(ctrlAria).not.toMatch(CYR)
  // Popover слоёв — отдельным проходом (в DOM только открытым).
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  const layersText = (await page.locator('.map-layers').textContent()) ?? ''
  expect(layersText).toContain('Základní mapa')
  expect(layersText).toContain('Panel seznamu')
  expect(layersText).not.toMatch(CYR)
})

// --- Пункт 1 (регрессия i18n): локализованные части остались i18n —
// диалог фильтров рендерится в локали проекта (ru/en), chrome не меняется.

test('PB10-4: i18n целы — диалог фильтров локализован (ru/en)', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  mockPB10(page)
  await page.goto('/')
  await page.waitForSelector('.map-search input', { timeout: 20_000 })
  // Кнопка chrome — чешская вне локали при ЛЮБОй локали проекта.
  await page.getByRole('button', { name: 'Filtrovat', exact: true }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg).toBeVisible()
  if (isRu(testInfo)) {
    await expect(dlg.getByLabel('Комнаты')).toBeVisible()
    await expect(dlg.getByRole('button', { name: 'Применить' })).toBeVisible()
  } else {
    await expect(dlg.getByLabel('Rooms')).toBeVisible()
    await expect(dlg.getByRole('button', { name: 'Apply' })).toBeVisible()
  }
})