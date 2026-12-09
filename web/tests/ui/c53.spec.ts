// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-09
//
// C53 — каноническая `disposition` в характеристиках объекта:
// канонический код («2+kk») проходит как есть; словесный канон
// переводится (0+kk — «студия»/«studio»); «neuvedeno» не показывается
// (паритет C51.4: UNDEFINED не показывается).
//
// Состояния — мокапы (образец c51.spec.ts): после бэкфилла 0052 в
// живых данных канон уже стоит в attributes, но приёмка требует
// теста на всех трёх ветках отображения.
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

if (!fs.existsSync(path.join(process.cwd(), 'playwright.config.ts'))) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

const T = '2026-09-09T12:00:00Z'

const isRu = (testInfo: TestInfo) => testInfo.project.name.endsWith('-ru')
function pinLocale(page: Page, testInfo: TestInfo) {
  page.addInitScript((l) => localStorage.setItem('pb.locale', l), isRu(testInfo) ? 'ru' : 'en')
}

// Полный объект для мокапа детальной (образец c51.spec.ts).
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

test('C53: каноническая disposition — код как есть, словесный канон переводится, neuvedeno скрыт', async ({
  page,
}, testInfo) => {
  pinLocale(page, testInfo)
  mockObject(page, 777, { attributes: { disposition: '2+kk' } })
  mockObject(page, 778, { attributes_unmapped: { disposition: 'neuvedeno' } })
  mockObject(page, 779, { attributes: { disposition: '0+kk' } })
  const ru = isRu(testInfo)

  const attrsBlock = () =>
    page
      .locator('main section.block')
      .filter({ has: page.locator('h2', { hasText: ru ? 'Характеристики' : 'Attributes' }) })

  // Канонический код проходит как есть — с меткой планировки.
  await page.goto('/#/objects/777')
  await page.waitForSelector('.obj-head', { timeout: 20_000 })
  let dlText = (await attrsBlock().locator('dl').textContent())!
  expect(dlText, 'метка планировки').toContain(ru ? 'Планировка' : 'Layout')
  expect(dlText).toContain('2+kk')

  // «neuvedeno» — не показывается (паритет C51.4 с UNDEFINED).
  await page.goto('/#/objects/778')
  await page.waitForSelector('.obj-head', { timeout: 20_000 })
  dlText = (await attrsBlock().locator('dl').textContent())!
  expect(dlText).not.toContain(ru ? 'Планировка' : 'Layout')
  expect(dlText).not.toMatch(/neuvedeno/i)

  // Словесный канон 0+kk — перевод (гарсоньера).
  await page.goto('/#/objects/779')
  await page.waitForSelector('.obj-head', { timeout: 20_000 })
  dlText = (await attrsBlock().locator('dl').textContent())!
  expect(dlText).toContain(ru ? 'студия' : 'studio')
  expect(dlText).not.toContain('0+kk')
})