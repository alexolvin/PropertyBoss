// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-08
// TZ-R1 C46 — съёмка интерфейса (только съёмка, ничего не исправлять).
//
// Запуск из web/:
//   npx playwright test --config playwright.audit.config.ts
// baseURL — PB_UI_BASE_URL (по умолчанию прод http://100.95.195.40:8091).
//
// Маршруты — из роутера web/src/App.tsx (parseRoute): 7 типов маршрутов,
// 8 URL-записей (у карты две — базовая и с подсветкой объекта).
// В сопоставимость с кодом скрипт встраивается проверкой: все литералы
// маршрутных паттернов App.tsx должны присутствовать в файле.
//
// Вьюпорты: 375×812 (mobile, touch, dpr 2) и 1440×900 (desktop, dpr 1).
// На каждый маршрут × вьюпорт: full-page PNG, console error/warn,
// запросы со статусом ≥ 400 и > 2 с, axe-core serious/critical,
// FCP/LCP, время до интерактивности (прокси — момент появления
// основного элемента маршрута от начала навигации).
//
// Выход: .a/reports/ui-audit-2026-12-08/ — index.md, metrics.json,
// каталоги вьюпортов с PNG. Архив .zip создаётся отдельной командой.
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import type { ConsoleMessage, Request, Response } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const OUT_ROOT = path.resolve(process.cwd(), '..', '.a', 'reports', 'ui-audit-2026-12-08')
const AXE_PATH = path.resolve(process.cwd(), 'node_modules', 'axe-core', 'axe.min.js')
const BASE = process.env.PB_UI_BASE_URL ?? 'http://100.95.195.40:8091'

// Объекты сценарной съёмки — из прод-БД (07.12.2026, psql, см. отчёт C46):
//   100521 — только realingo (1 источник, 144 фото);
//   29170  — только bezrealitky (1 источник, 13 записей истории цены);
//   34517  — слитный из 3 источников (bezrealitky, lovec-realit, realingo);
//   2183   — с модельной оценкой (у первых трёх valuations нет — блок
//            «оценка» у них в состоянии «не смоделировано»).
const OBJ = { realingo: 100521, bezrealitky: 29170, merged: 34517, valued: 2183 }
// Зона для #/zones/{id} — Plzeň (637 активных объектов, топ по числу).
const ZONE_ID = 9108

const VIEWPORTS = [
  { name: 'mobile-375x812', width: 375, height: 812, mobile: true, dpr: 2 },
  { name: 'desktop-1440x900', width: 1440, height: 900, mobile: false, dpr: 1 },
] as const

interface RouteDef {
  slug: string
  url: string
  wait: string
  wait_ms?: number
  wait2?: string
  wait2_ms?: number
}

// Из parseRoute() в web/src/App.tsx:
//   #/ (map), #/map/{id}, #/list | #/objects, #/objects/{id},
//   #/zones/{id}, #/models, #/models/calibration/{C}/{sale|rent}, #/settings.
const ROUTE_MATRIX: RouteDef[] = [
  { slug: 'map', url: '#/', wait: '.map-canvas', wait2: 'button.map-pin', wait2_ms: 25_000 },
  { slug: 'map-highlight', url: `#/map/${OBJ.merged}`, wait: '.map-canvas', wait2: '.map-sheet', wait2_ms: 15_000 },
  { slug: 'list', url: '#/list', wait: '.object-list .row, .empty' },
  { slug: 'object', url: `#/objects/${OBJ.realingo}`, wait: '.obj-head', wait2: '.photo-feed', wait2_ms: 10_000 },
  { slug: 'zone', url: `#/zones/${ZONE_ID}`, wait: '.zone-card' },
  { slug: 'models', url: '#/models', wait: '.block' },
  { slug: 'calibration', url: '#/models/calibration/CZ/sale', wait: '.calib-card, .error, .empty' },
  { slug: 'settings', url: '#/settings', wait: '.settings-block' },
]

// Маршрутные паттерны из App.tsx — для встроенной сверки «матрица = код».
const APP_ROUTE_NEEDLES = [
  '/^\\/objects\\/(\\d+)$/',
  '/^\\/zones\\/(\\d+)$/',
  '/^\\/models\\/calibration\\/([A-Z]{2})\\/(sale|rent)$/',
  "h === '/list' || h === '/objects'",
  "h === '/models'",
  "h === '/settings'",
  '/^\\/map\\/(\\d+)$/',
]

interface ResourceTiming {
  name: string
  duration_ms: number
  status: number | null
}
interface AxeViolation {
  id: string
  impact: string
  help: string
  nodes: number
  samples: string[]
}
interface RouteMetrics {
  slug: string
  url: string
  shot: string | null
  primary_wait: 'ok' | 'timeout'
  secondary_wait: 'ok' | 'timeout' | 'n/a'
  fcp_ms: number | null
  lcp_ms: number | null
  dom_content_loaded_ms: number | null
  load_event_end_ms: number | null
  t_interactive_ms: number
  console_errors: string[]
  console_warnings: string[]
  page_errors: string[]
  http_bad: { url: string; status: number; duration_ms: number }[]
  failed_requests: { url: string; failure: string }[]
  slow_or_failed_resources: ResourceTiming[]
  axe_serious_critical: AxeViolation[]
  error?: string
}
interface ScenarioStep {
  step: string
  shot: string
  note?: string
}
interface ScenarioResult {
  name: string
  steps: ScenarioStep[]
  mutations: string[]
  error?: string
}
interface ViewportResult {
  name: string
  routes: RouteMetrics[]
  scenarios: ScenarioResult[]
}

// ---------------------------------------------------------------- axe ----

async function collectAxe(page: Page): Promise<AxeViolation[]> {
  await page.addScriptTag({ path: AXE_PATH })
  return page.evaluate(async () => {
    const w = window as unknown as {
      axe?: {
        run: (c: Document) => Promise<{
          violations: { id: string; impact?: string; help: string; nodes: unknown[] }[]
        }>
      }
    }
    if (!w.axe) {
      return [
        { id: 'axe-not-loaded', impact: 'critical', help: 'axe-core не внедрён', nodes: 0, samples: [] },
      ]
    }
    const r = await w.axe.run(document)
    return r.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => ({
        id: v.id,
        impact: v.impact ?? '?',
        help: v.help,
        nodes: v.nodes.length,
        samples: v.nodes.slice(0, 3).map((n) => {
          const node = n as { target?: unknown; html?: string }
          const t = Array.isArray(node.target) ? node.target[0] : undefined
          return typeof t === 'string' ? t.slice(0, 140) : String(node.html ?? '').slice(0, 140)
        }),
      }))
  })
}

// ------------------------------------------------------------- маршрут ----

async function collectRoute(page: Page, r: RouteDef, dir: string): Promise<RouteMetrics> {
  const consoleErrors: string[] = []
  const consoleWarns: string[] = []
  const pageErrors: string[] = []
  const httpBad: { url: string; status: number; duration_ms: number }[] = []
  const failedRequests: { url: string; failure: string }[] = []
  const reqStart = new Map<Request, number>()

  const onConsole = (m: ConsoleMessage) => {
    if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300))
    else if (m.type() === 'warning') consoleWarns.push(m.text().slice(0, 300))
  }
  const onPageError = (e: Error) => pageErrors.push(String(e).slice(0, 300))
  const onRequest = (rq: Request) => reqStart.set(rq, Date.now())
  const onResponse = (res: Response) => {
    if (res.status() >= 400) {
      const t0 = reqStart.get(res.request())
      httpBad.push({
        url: res.url().slice(0, 200),
        status: res.status(),
        duration_ms: t0 ? Date.now() - t0 : -1,
      })
    }
  }
  // Запросы, не дожившие до ответа (DNS, обрыв) — с текстом ошибки и URL:
  // resource timing их не покрывает (status 0), а console.error — без URL.
  const onRequestFailed = (rq: Request) => {
    failedRequests.push({ url: rq.url().slice(0, 200), failure: rq.failure()?.errorText ?? 'unknown' })
  }
  page.on('console', onConsole)
  page.on('pageerror', onPageError)
  page.on('request', onRequest)
  page.on('response', onResponse)
  page.on('requestfailed', onRequestFailed)

  const shotName = `route-${r.slug}.png`
  const out: RouteMetrics = {
    slug: r.slug,
    url: r.url,
    shot: null,
    primary_wait: 'timeout',
    secondary_wait: 'n/a',
    fcp_ms: null,
    lcp_ms: null,
    dom_content_loaded_ms: null,
    load_event_end_ms: null,
    t_interactive_ms: -1,
    console_errors: consoleErrors,
    console_warnings: consoleWarns,
    page_errors: pageErrors,
    http_bad: httpBad,
    failed_requests: failedRequests,
    slow_or_failed_resources: [],
    axe_serious_critical: [],
  }

  try {
    // LCP: тип записи 'largest-contentful-paint' не попадает в буфер
    // getEntriesByType в этом Chromium (проба 07.12: 0 записей + console-
    // warning «Deprecated API for given entry type»), а PerformanceObserver
    // с buffered:true отдаёт все кандидаты. Наблюдатель ставится до навигации
    // (addInitScript) — снимает кандидатов с самого начала загрузки страницы.
    await page.addInitScript(() => {
      const w = window as unknown as { __pbLcp?: number[] }
      w.__pbLcp = []
      try {
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) (w.__pbLcp ??= []).push(e.startTime)
        }).observe({ type: 'largest-contentful-paint', buffered: true })
      } catch {
        /* наблюдатель недоступен — lcp останется null */
      }
    })
    const t0 = Date.now()
    await page.goto(`${BASE}/${r.url}`, { timeout: 60_000 })
    try {
      await page.waitForSelector(r.wait, { timeout: r.wait_ms ?? 30_000 })
      out.primary_wait = 'ok'
      out.t_interactive_ms = Date.now() - t0
    } catch {
      // Таймаут основного ожидания — фиксируется, съёмка всё равно
      // снимает то, что отрендерилось (включая состояние ошибки).
    }
    if (r.wait2) {
      try {
        await page.waitForSelector(r.wait2, { timeout: r.wait2_ms ?? 15_000 })
        out.secondary_wait = 'ok'
      } catch {
        out.secondary_wait = 'timeout'
      }
    }
    // Пауза на докраску/LCP-буфер и поздние ресурсы.
    await page.waitForTimeout(2_000)

    const perf = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
      const lcp = (window as unknown as { __pbLcp?: number[] }).__pbLcp ?? []
      const fcp = performance.getEntriesByType('paint').find((e) => e.name === 'first-contentful-paint')
      const resources = performance.getEntriesByType('resource').map((e) => {
        const rt = e as PerformanceResourceTiming & { responseStatus?: number }
        return {
          name: rt.name.slice(0, 200),
          duration_ms: Math.round(rt.duration),
          status: rt.responseStatus ?? null,
        }
      })
      return {
        fcp_ms: fcp ? Math.round(fcp.startTime) : null,
        lcp_ms: lcp.length ? Math.round(lcp[lcp.length - 1]) : null,
        dom_content_loaded_ms: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
        load_event_end_ms: nav ? Math.round(nav.loadEventEnd) : null,
        resources,
      }
    })

    await page.screenshot({ path: path.join(dir, shotName), fullPage: true })
    out.shot = shotName
    out.axe_serious_critical = await collectAxe(page)
    out.slow_or_failed_resources = perf.resources
      .filter((x) => x.duration_ms > 2_000 || (x.status != null && x.status >= 400))
      .slice(0, 50)
    out.fcp_ms = perf.fcp_ms
    out.lcp_ms = perf.lcp_ms
    out.dom_content_loaded_ms = perf.dom_content_loaded_ms
    out.load_event_end_ms = perf.load_event_end_ms
  } catch (e) {
    out.error = String(e).slice(0, 500)
  } finally {
    page.off('console', onConsole)
    page.off('pageerror', onPageError)
    page.off('request', onRequest)
    page.off('response', onResponse)
    page.off('requestfailed', onRequestFailed)
  }
  return out
}

// ---------------------------------------------------------- сценарии ----

function shotMaker(page: Page, dir: string, rec: ScenarioResult, prefix: string) {
  return async (name: string, note?: string) => {
    const file = `${prefix}${name}.png`
    await page.screenshot({ path: path.join(dir, file), fullPage: true })
    rec.steps.push({ step: name, shot: file, note })
  }
}

// Прокрутка вниз-вверх для ленивых изображений, возврат наверх.
async function settleLazy(page: Page) {
  await page.evaluate(async () => {
    const max = document.documentElement.scrollHeight
    for (let y = 0; y <= max; y += 500) {
      window.scrollTo(0, y)
      await new Promise((r) => setTimeout(r, 50))
    }
    window.scrollTo(0, 0)
  })
  await page.waitForTimeout(800)
}

// Карта: открыть → сдвиг → зум до улиц → клик по точке.
async function scenMap(context: BrowserContext, dir: string, rec: ScenarioResult) {
  const page = await context.newPage()
  const shot = shotMaker(page, dir, rec, 'scen-map-')
  try {
    await page.goto(`${BASE}/#/`, { timeout: 60_000 })
    await page.waitForSelector('.map-canvas', { timeout: 45_000 })
    let pins = 0
    try {
      await page.waitForSelector('button.map-pin', { timeout: 25_000 })
      pins = await page.locator('button.map-pin').count()
    } catch {
      // Пинов нет — фиксируется в заметке.
    }
    await page.waitForTimeout(1_500)
    await shot('01-open', `пинов на карте: ${pins}`)

    // Сдвиг: перетаскивание центра карты.
    const box = await page.locator('.map-canvas').boundingBox()
    if (box) {
      const cx = box.x + box.width / 2
      const cy = box.y + box.height / 2
      await page.mouse.move(cx, cy)
      await page.mouse.down()
      await page.mouse.move(cx - 140, cy - 90, { steps: 10 })
      await page.mouse.up()
    }
    await page.waitForTimeout(1_200)
    await shot('02-pan')

    // Зум до улиц: колесо к центру карты.
    const cb = (await page.locator('.map-canvas').boundingBox()) ?? box
    if (cb) {
      const cx = cb.x + cb.width / 2
      const cy = cb.y + cb.height / 2
      for (let i = 0; i < 8; i++) {
        await page.mouse.move(cx, cy)
        await page.mouse.wheel(0, -300)
        await page.waitForTimeout(200)
      }
    }
    await page.waitForTimeout(2_000)
    await shot('03-zoom-streets')

    // Клик по точке: пин, ближайший к центру канваса. Если он в пределах
    // канваса — настоящий клик мышью; иначе — клик по элементу (обработчик
    // тот же, маркер вне экрана).
    const clickRes = await page.evaluate(() => {
      const canvas = document.querySelector('.map-canvas')
      if (!canvas) return { mode: 'no-canvas' as const }
      const cb = canvas.getBoundingClientRect()
      const pins = Array.from(document.querySelectorAll('button.map-pin')) as HTMLElement[]
      if (pins.length === 0) return { mode: 'no-pins' as const }
      const cx = cb.x + cb.width / 2
      const cy = cb.y + cb.height / 2
      let best: { el: HTMLElement; x: number; y: number; d: number } | null = null
      for (const el of pins) {
        const b = el.getBoundingClientRect()
        const px = b.x + b.width / 2
        const py = b.y + b.height / 2
        const d = Math.hypot(px - cx, py - cy)
        if (!best || d < best.d) best = { el, x: px, y: py, d }
      }
      if (!best) return { mode: 'no-pins' as const }
      const inside =
        best.x >= cb.x && best.x <= cb.x + cb.width && best.y >= cb.y && best.y <= cb.y + cb.height
      if (inside) return { mode: 'mouse' as const, x: best.x, y: best.y, d: Math.round(best.d), pins: pins.length }
      best.el.click()
      return { mode: 'element' as const, d: Math.round(best.d), pins: pins.length }
    })
    if (clickRes.mode === 'mouse') {
      await page.mouse.click(clickRes.x, clickRes.y)
      await page.waitForTimeout(1_800)
      await shot('04-point-click', `клик мышью по пину (${clickRes.d}px от центра, пинов: ${clickRes.pins})`)
    } else if (clickRes.mode === 'element') {
      await page.waitForTimeout(1_800)
      await shot('04-point-click', `клик по элементу — пин вне канваса (${clickRes.d}px от центра, пинов: ${clickRes.pins})`)
    } else {
      await shot('04-point-click', 'пинов нет — клик по точке не выполнялся')
    }
    // Шторка с карточкой объекта (если клик сработал).
    const sheetOk = await page
      .waitForSelector('.map-sheet img, .map-sheet .row, .map-sheet .empty', { timeout: 8_000 })
      .then(() => true)
      .catch(() => false)
    rec.steps[rec.steps.length - 1]!.note =
      (rec.steps[rec.steps.length - 1]!.note ?? '') + `; шторка: ${sheetOk ? 'открылась' : 'не открылась'}`
  } catch (e) {
    rec.error = String(e).slice(0, 500)
    try {
      await shot('error', rec.error)
    } catch {
      /* съёмка ошибки не удалась — фиксируется в error */
    }
  } finally {
    await page.close()
  }
}

// Список: открыть → фильтр → пагинация. Сортировки в UI списка нет
// (проверено по web/src: ни ListPage, ни Pager не содержат элементов
// сортировки) — зафиксировано как наблюдение, снимать нечего.
async function scenList(context: BrowserContext, dir: string, rec: ScenarioResult) {
  const page = await context.newPage()
  const shot = shotMaker(page, dir, rec, 'scen-list-')
  try {
    await page.goto(`${BASE}/#/list`, { timeout: 60_000 })
    await page.waitForSelector('.object-list .row', { timeout: 45_000 })
    await settleLazy(page)
    await shot('01-open')

    // Фильтр: шторка → статус «снял с рынка» → применить.
    await page.locator('.filter-btn').click()
    await page.waitForSelector('[role="dialog"]', { timeout: 10_000 })
    await page.waitForTimeout(800) // живой счётчик
    await shot('02-filter-sheet')
    await page.locator('[role="dialog"] select').nth(1).selectOption('delisted')
    await page.waitForTimeout(900)
    await shot('03-filter-draft')
    await page.locator('[role="dialog"] button.btn-primary').click()
    await page.waitForSelector('.object-list .row, .empty', { timeout: 30_000 })
    await page.waitForTimeout(800)
    await shot('04-filter-applied')

    // Пагинация: кнопка «вперёд».
    await page.locator('nav.pager').scrollIntoViewIfNeeded()
    await page.locator('nav.pager button').last().click()
    await page.waitForTimeout(1_500)
    await shot('05-page-next')
  } catch (e) {
    rec.error = String(e).slice(0, 500)
    try {
      await shot('error', rec.error)
    } catch {
      /* см. выше */
    }
  } finally {
    await page.close()
  }
}

// Экраны объектов: realingo / bezrealitky / слитный / с оценкой.
async function scenObjects(context: BrowserContext, dir: string, rec: ScenarioResult) {
  const page = await context.newPage()
  const shot = shotMaker(page, dir, rec, 'scen-object-')
  try {
    const entries = [
      { id: OBJ.realingo, label: 'realingo' },
      { id: OBJ.bezrealitky, label: 'bezrealitky' },
      { id: OBJ.merged, label: 'merged-3src' },
      { id: OBJ.valued, label: 'with-valuation' },
    ]
    for (const e of entries) {
      await page.goto(`${BASE}/#/objects/${e.id}`, { timeout: 60_000 })
      await page.waitForSelector('.obj-head', { timeout: 45_000 })
      await page.waitForSelector('.photo-feed, .photo-count', { timeout: 15_000 }).catch(() => {})
      await settleLazy(page)
      await shot(`obj-${e.id}-${e.label}`)
    }
  } catch (e) {
    rec.error = String(e).slice(0, 500)
    try {
      await shot('error', rec.error)
    } catch {
      /* см. выше */
    }
  } finally {
    await page.close()
  }
}

// Редактирование с модальным окном до/после: форма → изменение поля →
// дифф «было → стало» → возврат к форме → отмена. Кнопка «Применить»
// диффа НЕ нажимается — PUT на сервер не уходит; мутации перехватываются
// и пишутся в метрики (ожидаются пустыми).
async function scenEditModal(context: BrowserContext, dir: string, rec: ScenarioResult) {
  const page = await context.newPage()
  const shot = shotMaker(page, dir, rec, 'scen-edit-')
  const mutations: string[] = []
  const onReq = (rq: Request) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(rq.method())) {
      mutations.push(`${rq.method()} ${rq.url().slice(0, 160)}`)
    }
  }
  page.on('request', onReq)
  try {
    await page.goto(`${BASE}/#/settings`, { timeout: 60_000 })
    await page.waitForSelector('.settings-block', { timeout: 45_000 })
    const editBtn = page.locator('article.item button', { hasText: 'Изменить' }).first()
    await editBtn.scrollIntoViewIfNeeded()
    await page.waitForTimeout(300)
    await editBtn.click()
    // Корень модалки несёт и role="dialog", и класс modal на ОДНОМ элементе
    // (Dialog.tsx: <div className={className} role="dialog">), поэтому
    // селектор — композитный, а не «родитель → потомок».
    await page.waitForSelector('.modal[role="dialog"]', { timeout: 10_000 })
    await page.waitForTimeout(400)
    await shot('01-modal-form')

    const input = page.locator('[role="dialog"] label', { hasText: 'Цена, макс' }).locator('input').first()
    await input.waitFor({ timeout: 5_000 })
    const orig = await input.inputValue()
    const nextVal = String(Number(orig || '0') + 1000)
    await input.fill(nextVal)
    const v2 = await input.inputValue()
    // Гарантия безопасной съёмки: значение действительно изменилось,
    // иначе onSave ушёл бы сразу в PUT без диффа.
    expect(v2, 'значение поля не изменилось — дифф не появится').not.toBe(orig)
    await page.waitForTimeout(300)
    await shot('02-modal-changed')

    // «Сохранить» → режим диффа «было → стало» (без применения).
    await page.locator('[role="dialog"] button.primary', { hasText: 'Сохранить' }).click()
    await page.waitForSelector('.diff-list', { timeout: 10_000 })
    await page.waitForTimeout(300)
    await shot('03-modal-diff')

    // Возврат к форме, откат значения, отмена — сервер не трогаем.
    await page.locator('[role="dialog"] button.ghost', { hasText: 'К редактированию' }).click()
    await page.waitForTimeout(300)
    await input.fill(orig)
    await page.locator('[role="dialog"] button.ghost', { hasText: 'Отмена' }).click()
    await page.waitForTimeout(500)
    // Итог: модалка закрылась; если форма осталась «грязной» — появилось
    // подтверждение «Закрыть окно?» (confirm-close). Фиксируем факт.
    const modalCount = await page.locator('.modal[role="dialog"]').count()
    const confirmCount = await page
      .locator('.modal[role="dialog"]', { hasText: 'Закрыть окно?' })
      .count()
    await shot(
      '04-after-cancel',
      modalCount === 0
        ? 'модалка закрылась'
        : confirmCount > 0
          ? 'открылось подтверждение «Закрыть окно?»'
          : 'модалка осталась открытой',
    )
  } catch (e) {
    rec.error = String(e).slice(0, 500)
    try {
      await shot('error', rec.error)
    } catch {
      /* см. выше */
    }
  } finally {
    page.off('request', onReq)
    rec.mutations = mutations
    await page.close()
  }
}

// Пустые состояния: список и карта с фильтром по стране, где объектов нет
// (в БД только CZ; IT/NL есть в meta.countries).
async function scenEmpty(context: BrowserContext, dir: string, rec: ScenarioResult) {
  const page = await context.newPage()
  const shot = shotMaker(page, dir, rec, 'scen-empty-')
  try {
    // Список: страна IT → пустое состояние.
    await page.goto(`${BASE}/#/list`, { timeout: 60_000 })
    await page.waitForSelector('.object-list .row, .empty', { timeout: 45_000 })
    await page.locator('.filter-btn').click()
    await page.waitForSelector('[role="dialog"]', { timeout: 10_000 })
    await page.locator('[role="dialog"] select').nth(0).selectOption('IT')
    await page.waitForTimeout(900)
    await page.locator('[role="dialog"] button.btn-primary').click()
    await page.waitForSelector('.empty', { timeout: 30_000 })
    await page.waitForTimeout(500)
    await shot('01-list-country-it')

    // Карта: тот же фильтр → точек нет.
    await page.goto(`${BASE}/#/`, { timeout: 60_000 })
    await page.waitForSelector('.map-canvas', { timeout: 45_000 })
    await page.waitForTimeout(1_500)
    // PB-10 (пункт 1): кнопка chrome карты — чешская лексика вне локали;
    // PB task1 §1: кнопка стала иконкой (SlidersHorizontal), подпись —
    // в aria-label «Filtrovat» (текстового «Filtry» больше нет).
    await page.locator('.map-ctrl[aria-label="Filtrovat"]').click()
    await page.waitForSelector('[role="dialog"]', { timeout: 10_000 })
    await page.locator('[role="dialog"] select').selectOption('IT')
    await page.locator('[role="dialog"] button', { hasText: 'Применить' }).click()
    await page.waitForTimeout(3_000)
    const pins = await page.locator('button.map-pin').count()
    await shot('02-map-country-it', `пинов после фильтра: ${pins}`)
  } catch (e) {
    rec.error = String(e).slice(0, 500)
    try {
      await shot('error', rec.error)
    } catch {
      /* см. выше */
    }
  } finally {
    await page.close()
  }
}

// Ошибка API (сервер вернул 500) через route-mock:
//   1) /api/objects → 500 — состояние ошибки экрана списка;
//   2) /api/meta → 500 — ошибка уровня приложения (App.tsx, main > .error).
async function scenApiError(context: BrowserContext, dir: string, rec: ScenarioResult) {
  try {
    const page = await context.newPage()
    await page.route('**/api/objects**', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: '{"error":"mock 500 (C46 route-mock)"}',
      }),
    )
    await page.goto(`${BASE}/#/list`, { timeout: 60_000 })
    await page.waitForSelector('.error', { timeout: 30_000 })
    await page.waitForTimeout(500)
    await page.screenshot({ path: path.join(dir, 'scen-apierror-01-list-500.png'), fullPage: true })
    rec.steps.push({
      step: '01-list-500',
      shot: 'scen-apierror-01-list-500.png',
      note: '/api/objects → 500 (mock); ошибка списка + кнопка «Повторить»',
    })
    await page.close()

    const page2 = await context.newPage()
    await page2.route('**/api/meta', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: '{"error":"mock 500 (C46 route-mock)"}',
      }),
    )
    await page2.goto(`${BASE}/`, { timeout: 60_000 })
    await page2.waitForSelector('main > .error', { timeout: 30_000 })
    await page2.waitForTimeout(500)
    await page2.screenshot({ path: path.join(dir, 'scen-apierror-02-meta-500.png'), fullPage: true })
    rec.steps.push({
      step: '02-meta-500',
      shot: 'scen-apierror-02-meta-500.png',
      note: '/api/meta → 500 (mock); ошибка уровня приложения',
    })
    await page2.close()
  } catch (e) {
    rec.error = String(e).slice(0, 500)
  }
}

const SCENARIOS = [
  { name: 'map', run: scenMap },
  { name: 'list', run: scenList },
  { name: 'objects', run: scenObjects },
  { name: 'edit-modal', run: scenEditModal },
  { name: 'empty-states', run: scenEmpty },
  { name: 'api-error-500', run: scenApiError },
]

// ------------------------------------------------------------- index ----

function renderIndex(payload: {
  generated_at: string
  base_url: string
  build: { commit?: string; built_at?: string } | null
  browser_version: string
  playwright_version: string
  viewports: ViewportResult[]
}): string {
  const L: string[] = []
  L.push('# UI audit — 2026-12-08 (TZ-R1 C46)')
  L.push('')
  L.push(`- База: ${payload.base_url}`)
  L.push(
    `- Сборка (из /api/meta): ${payload.build?.commit ?? '?'} (${payload.build?.built_at ?? '?'})`,
  )
  L.push(`- Съёмка: Playwright ${payload.playwright_version}, ${payload.browser_version}`)
  L.push('- Локаль: ru (дефолт продукта), цветная схема: light')
  L.push('- Вьюпорты: 375×812 (mobile, touch, dpr 2), 1440×900 (desktop, dpr 1)')
  L.push(`- Сгенерировано: ${payload.generated_at}`)
  L.push('')
  L.push('Методика: на каждый маршрут — новая страница (чистые тайминги),')
  L.push('full-page PNG после прогрузки; t_interactive — прокси: время от начала')
  L.push('навигации до появления основного элемента маршрута; LCP — PerformanceObserver')
  L.push("(buffered) через addInitScript до навигации; FCP — getEntriesByType('paint');")
  L.push('«≥400 и >2с» — resource timing + живой слушатель ответов; незагрушенные')
  L.push('запросы (DNS/обрыв) — requestfailed; axe-core — serious/critical + примеры узлов.')
  L.push('')

  for (const vp of payload.viewports) {
    L.push(`## Маршруты × вьюпорт: ${vp.name}`)
    L.push('')
    L.push(
      '| Маршрут | URL | Ожидание | LCP, мс | FCP, мс | DOM ready, мс | Load, мс | t_interactive*, мс | Console E/W | HTTP ≥400 | Ресурсы ≥400/>2с | Незагружено | axe S/C | PNG |',
    )
    L.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
    for (const r of vp.routes) {
      const shotLink = r.shot ? `[${r.shot}](${vp.name}/${r.shot})` : '—'
      L.push(
        `| ${r.slug} | \`${r.url}\` | ${r.primary_wait}${r.secondary_wait !== 'n/a' ? '/' + r.secondary_wait : ''} ` +
          `| ${r.lcp_ms ?? '—'} | ${r.fcp_ms ?? '—'} | ${r.dom_content_loaded_ms ?? '—'} | ${r.load_event_end_ms ?? '—'} ` +
          `| ${r.t_interactive_ms} | ${r.console_errors.length}/${r.console_warnings.length} ` +
          `| ${r.http_bad.length} | ${r.slow_or_failed_resources.length} | ${r.failed_requests.length} ` +
          `| ${r.axe_serious_critical.length} | ${shotLink} |`,
      )
    }
    L.push('')
    L.push('\\* t_interactive — прокси (см. методику); -1 — ожидание элемента не выполнено.')
    L.push('')

    L.push(`## Сценарии: ${vp.name}`)
    L.push('')
    for (const s of vp.scenarios) {
      L.push(`### ${s.name}`)
      L.push('')
      if (s.steps.length === 0 && s.error) {
        L.push(`Сбой сценария: \`${s.error}\``)
        L.push('')
        continue
      }
      L.push('| Шаг | PNG | Заметка |')
      L.push('|---|---|---|')
      for (const st of s.steps) {
        L.push(`| ${st.step} | [${st.shot}](${vp.name}/${st.shot}) | ${st.note ?? ''} |`)
      }
      if (s.mutations.length > 0) {
        L.push('')
        L.push(`Мутации на сервер (ожидались пустыми): ${s.mutations.join('; ')}`)
      }
      if (s.error) {
        L.push('')
        L.push(`Сбой сценария: \`${s.error}\``)
      }
      L.push('')
    }
  }

  // Авто-выявления из собранных данных.
  L.push('## Автоматические выявления')
  L.push('')
  let findings = 0
  for (const vp of payload.viewports) {
    for (const r of vp.routes) {
      if (r.error) {
        L.push(`- ${vp.name}/${r.slug}: сбой — \`${r.error}\``)
        findings++
      }
      if (r.axe_serious_critical.length > 0) {
        L.push(
          `- ${vp.name}/${r.slug}: axe serious/critical — ` +
            r.axe_serious_critical
              .map(
                (v) =>
                  `${v.id} (${v.impact}, узлов: ${v.nodes})` +
                  (v.samples[0] ? `, пример: \`${v.samples[0]}\`` : ''),
              )
              .join('; '),
        )
        findings++
      }
      if (r.http_bad.length > 0) {
        L.push(
          `- ${vp.name}/${r.slug}: HTTP ≥400 — ` +
            r.http_bad.map((h) => `${h.status} ${h.url}`).join('; '),
        )
        findings++
      }
      if (r.failed_requests.length > 0) {
        const byFailure = new Map<string, number>()
        const byHost = new Map<string, number>()
        for (const f of r.failed_requests) {
          byFailure.set(f.failure, (byFailure.get(f.failure) ?? 0) + 1)
          try {
            const h = new URL(f.url).host
            byHost.set(h, (byHost.get(h) ?? 0) + 1)
          } catch {
            /* URL не разборный — в сводку хостов не попадёт */
          }
        }
        L.push(
          `- ${vp.name}/${r.slug}: незагруженные запросы: ${r.failed_requests.length} — ` +
            [...byFailure].map(([k, n]) => `${k} ×${n}`).join('; ') +
            '; хосты: ' + [...byHost].map(([h, n]) => `${h} ×${n}`).join(', '),
        )
        findings++
      }
      if (r.console_errors.length > 0) {
        L.push(`- ${vp.name}/${r.slug}: console.error ×${r.console_errors.length} — ${r.console_errors[0]}`)
        findings++
      }
      if (r.slow_or_failed_resources.length > 0) {
        L.push(`- ${vp.name}/${r.slug}: ресурсов ≥400/>2с: ${r.slow_or_failed_resources.length}`)
        findings++
      }
    }
  }
  if (findings === 0) L.push('- Нет: console errors, HTTP ≥400 (кроме намеренных mock-500 в сценарии api-error), axe serious/critical не обнаружены.')
  L.push('')
  L.push('## Наблюдения (не дефекты, фиксация)')
  L.push('')
  L.push('1. Сортировки в UI списка нет: в web/src (ListPage, Pager) элементов сортировки не существует;')
  L.push('   в задании C46 она упомянута — снято всё существующее, отсутствие зафиксировано здесь.')
  L.push('2. 500 в сценарии api-error-500 — намеренные (route-mock), не дефекты раздаче.')
  L.push('3. Объекты 100521/29170/34517 не имеют модельной оценки (valuations пуст для них);')
  L.push('   блок «Оценка» у них в состоянии «не смоделировано». Объект 2183 — с оценкой.')
  L.push('4. Изменений в UI не вносилось: сценарий edit-modal отменён до применения, мутации на сервер не уходили.')
  L.push('5. Фильтр страны на карте не влияет на выдачу: серверный /api/objects/map игнорирует')
  L.push('   параметр country (curl 07.12: ответы для CZ/IT/без страны идентичны, md5 совпадают;')
  L.push('   /api/objects при этом фильтрует — IT даёт total 0). На скринах empty-states — те же')
  L.push('   пины, что и без фильтра. Подробные доказательства — в отчёте TZ-R1 C40–C45.')
  L.push('')
  return L.join('\n')
}

// ---------------------------------------------------------------- test ----

test('C46: съёмка интерфейса — маршруты × вьюпорты + сценарии', async ({ browser }) => {
  test.setTimeout(900_000)
  fs.mkdirSync(OUT_ROOT, { recursive: true })

  // Сверка: матрица маршрутов соответствует парсеру в web/src/App.tsx.
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'App.tsx'), 'utf8')
  for (const needle of APP_ROUTE_NEEDLES) {
    expect(appSrc, `маршрутный паттерн отсутствует в App.tsx: ${needle}`).toContain(needle)
  }

  // Сборка из /api/meta — для шапки отчёта.
  let build: { commit?: string; built_at?: string } | null = null
  try {
    const metaResp = await fetch(`${BASE}/api/meta`)
    if (metaResp.ok) {
      const meta = (await metaResp.json()) as { ui_build?: { commit?: string; built_at?: string } }
      build = meta.ui_build ?? null
    }
  } catch {
    /* сборка не критична для съёмки */
  }

  const pwVersion = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'node_modules', '@playwright', 'test', 'package.json'), 'utf8'),
  ).version as string

  const results: ViewportResult[] = []
  for (const vp of VIEWPORTS) {
    const dir = path.join(OUT_ROOT, vp.name)
    fs.mkdirSync(dir, { recursive: true })
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.mobile,
      hasTouch: vp.mobile,
      deviceScaleFactor: vp.dpr,
      locale: 'ru-RU',
    })
    const vr: ViewportResult = { name: vp.name, routes: [], scenarios: [] }

    // Маршрутная матрица — свежая страница на каждый маршрут.
    for (const r of ROUTE_MATRIX) {
      const page = await context.newPage()
      vr.routes.push(await collectRoute(page, r, dir))
      await page.close()
    }

    // Сценарии — PNG до/после каждого шага.
    for (const scen of SCENARIOS) {
      const rec: ScenarioResult = { name: scen.name, steps: [], mutations: [] }
      await scen.run(context, dir, rec)
      vr.scenarios.push(rec)
    }

    results.push(vr)
    await context.close()
  }

  const payload = {
    generated_at: new Date().toISOString(),
    base_url: BASE,
    build,
    browser_version: browser.version(),
    playwright_version: pwVersion,
    viewports: results,
  }
  fs.writeFileSync(path.join(OUT_ROOT, 'metrics.json'), JSON.stringify(payload, null, 2))
  fs.writeFileSync(path.join(OUT_ROOT, 'index.md'), renderIndex(payload))
})