// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-15
// PB-59 batch A — приёмочные тесты реестра дефектов (стадия a):
//  D-01 правый кластер не перекрывает шторку в mid/expanded;
//  D-02 пары цена/площадь фильтров stack'ятся на <sm (placeholder'ы
//       читаются целиком, поля на всю ширину);
//  D-03 ink-хосты ObjectDetailSections едины: sheet-obj (mobile),
//       колонка (xl), ObjectPage — light: --valuo-ink rgb(15,40,48)
//       во всех трёх; dark: sheet-obj/ObjectPage на тёмной поверхности
//       = --foreground rgb(231,233,237), колонка (white-фон) — ink;
//  D-04 поповеры Vrstvy / O mapě закрываются Escape и кликом вне;
//  D-05 ошибка объектов локализована (map.error_network) + retry.
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

if (!fs.existsSync(path.join(process.cwd(), 'playwright.config.ts'))) {
  throw new Error('Playwright-тесты запускать из web/ (npm run test:ui)')
}

const isRu = (testInfo: TestInfo) => testInfo.project.name.endsWith('-ru')
function pinLocale(page: Page, testInfo: TestInfo) {
  page.addInitScript((l) => localStorage.setItem('pb.locale', l), isRu(testInfo) ? 'ru' : 'en')
}

// PB-10: нижняя панель opt-in — включаем чекбоксом «Panel seznamu».
async function enableSheet(page: Page) {
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
  await page.locator('.map-layers').getByLabel('Panel seznamu').check()
  await page.getByRole('button', { name: 'Vrstvy', exact: true }).click()
}

type Rect = { x: number; y: number; w: number; h: number } | null
const rect = (page: Page, sel: string) =>
  page.evaluate((s) => {
    const el = document.querySelector(s)
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  }, sel)

const overlap = (a: Rect, b: Rect) =>
  !!a &&
  !!b &&
  a.x < b.x + b.w &&
  b.x < a.x + a.w &&
  a.y < b.y + b.h &&
  b.y < a.y + a.h

const INK = 'rgb(15, 40, 48)'
// PB-59 D-03 (dark): на тёмной поверхности ink-хосты = --foreground
// (index.css, dark-медиа вне @layer); колонка держит ink — white-фон.
const INK_DARK = 'rgb(231, 233, 237)'
const isDark = (testInfo: TestInfo) => testInfo.project.name.includes('-dark-')
const colorOf = (page: Page, sel: string) =>
  page.evaluate((s) => {
    const el = document.querySelector(s)
    return el ? getComputedStyle(el).color : null
  }, sel)

// D-01: кластер прижимается над верхом шторки ResizeObserver'ом —
// смещение ставится асинхронно, а высота шторки контентная (растёт по
// мере загрузки списка): ждать, пока геометрия усядется, а не мерить
// сразу после смены класса.
const noOverlap = async (page: Page) => {
  await expect
    .poll(async () => overlap(await rect(page, '.map-cluster'), await rect(page, '.map-sheet')), {
      message: 'кластер не перекрывает шторку',
    })
    .toBe(false)
}

test('D-01: кластер не перекрывает шторку в mid и expanded', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  await page.goto('/#/map?lat=50.08&lng=14.43&zoom=16')
  await page.waitForSelector('.map-canvas')
  await enableSheet(page)
  const handle = page.locator('.sheet-handle')
  await handle.click()
  await expect(page.locator('.map-sheet')).toHaveClass(/map-sheet-mid/)
  await noOverlap(page)
  // caret сортировки кликабелен: верхний элемент у правого края select —
  // сам select, а не кнопка кластера (кластер прижат над шторкой).
  await expect
    .poll(
      () =>
        page.evaluate((s) => {
          const el = document.querySelector(s)
          if (!el) return null
          const r = el.getBoundingClientRect()
          const hit = document.elementFromPoint(r.x + r.width - 6, r.y + r.height / 2)
          return hit ? hit.tagName : null
        }, '.map-sheet select'),
      { message: 'caret сортировки кликабелен (над ним нет кластера)' },
    )
    .toBe('SELECT')
  await handle.click()
  await expect(page.locator('.map-sheet')).toHaveClass(/map-sheet-expanded/)
  await noOverlap(page)
})

test('D-02: пары цена/площадь фильтров stack' + 'ятся на всю ширину', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  await page.goto('/')
  await page.getByRole('button', { name: 'Filtrovat' }).click()
  const nums = page.locator('input[type=number]')
  await expect(nums).toHaveCount(4)
  const r0 = await nums.nth(0).boundingBox()
  const r1 = await nums.nth(1).boundingBox()
  const r2 = await nums.nth(2).boundingBox()
  const r3 = await nums.nth(3).boundingBox()
  expect(r1!.y).toBeGreaterThan(r0!.y) // цена: мин над макс
  expect(r3!.y).toBeGreaterThan(r2!.y) // площадь: мин над макс
  expect(r0!.width).toBeGreaterThan(250)
  expect(r2!.width).toBeGreaterThan(250)
})

test('D-03: ink в sheet-obj (mobile), колонке (xl) и ObjectPage', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  const dark = isDark(testInfo)
  await page.goto('/#/map?lat=50.08&lng=14.43&zoom=16')
  await page.waitForSelector('.map-pin-round')
  await page.locator('.map-pin-round').first().dispatchEvent('click')
  await page.waitForSelector('.map-sheet-obj')
  expect(await colorOf(page, '.map-sheet-obj h2')).toBe(dark ? INK_DARK : INK)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.reload()
  await page.waitForSelector('.map-pin-round')
  await page.locator('.map-pin-round').first().dispatchEvent('click')
  await expect(page.locator('.map-obj-column')).toBeVisible()
  // Колонка — white-фон (Valuo-модель) в обеих схемах → ink везде.
  expect(await colorOf(page, '.map-obj-column h2')).toBe(INK)
  const id = await page.evaluate(() =>
    fetch('/api/objects?page=1&per_page=1')
      .then((r) => r.json())
      .then((d) => d.objects[0].id),
  )
  await page.goto(`/#/objects/${id}`)
  await page.waitForSelector('.object-cols h2')
  expect(await colorOf(page, '.object-cols h2')).toBe(dark ? INK_DARK : INK)
})

test('D-04: Vrstvy и O mapě закрываются Escape и кликом вне', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  await page.goto('/')
  const vrsty = page.getByRole('button', { name: 'Vrstvy', exact: true })
  await vrsty.click()
  await expect(page.locator('.map-layers')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.map-layers')).toHaveCount(0)
  await vrsty.click()
  await expect(page.locator('.map-layers')).toBeVisible()
  // «Клик вне» — полоса канваса между хром-рядом (pill поиска, низ
  // ≈52) и верхом поповера (top≈90): (40,40) попал бы в pill поиска,
  // (40,120) — в сам поповер (on-меню на 320 во всю ширину).
  await page.locator('.map-canvas').click({ position: { x: 40, y: 70 } })
  await expect(page.locator('.map-layers')).toHaveCount(0)
  const about = page.getByRole('button', { name: 'O mapě' })
  await about.click()
  await expect(page.locator('.map-about')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.map-about')).toHaveCount(0)
  await about.click()
  await expect(page.locator('.map-about')).toBeVisible()
  await page.locator('.map-canvas').click({ position: { x: 40, y: 70 } })
  await expect(page.locator('.map-about')).toHaveCount(0)
})

test('D-05: ошибка объектов локализована и имеет retry', async ({ page }, testInfo) => {
  pinLocale(page, testInfo)
  await page.route('**/api/objects**', (r) => r.abort())
  await page.goto('/')
  const err = page.locator('.error.map-err')
  await expect(err).toHaveText(isRu(testInfo) ? 'Ошибка сети' : 'Network error')
  const retry = page.getByRole('button', { name: 'Zkusit znovu' })
  await expect(retry).toBeVisible()
  await page.unroute('**/api/objects**')
  await retry.click()
  await expect(err).toHaveCount(0)
})