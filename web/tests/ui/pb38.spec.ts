// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-13
//
// PB-38: basemap-лейблы/glyphs — в valuo-map-style.json не допустимы
// дубли в text-font: MapLibre склеивает массив через "," в fontstack, а
// эндпоинт openfreemap /fonts/ на склеенный стек отвечает 404 (curl
// 2026-12-13: одиночный "Noto Sans Regular" → 200 76580 B, дубль
// "Noto Sans Regular,Noto Sans Regular" → 404), из-за чего symbol-слои
// place_label_city / road_major_label мертвы (на карте нет лейблов
// городов/улиц). PB38-1 — lint раздаваемого ассета (12 проектов);
// поведенческий слой (живые glyph-запросы 200, чистый консоль-
// инвентарь) — prod-верификация (live-сеть), офлайн-гейт его не
// воспроизводит: mock-тайлы пустые, glyph-запросы не порождаются.
import { test, expect } from '@playwright/test'

interface StyleLayer {
  id?: string
  layout?: { 'text-font'?: unknown }
}

interface StyleSpec {
  glyphs?: string
  layers?: StyleLayer[]
}

test('PB38-1: valuo-map-style — text-font без дублей, glyphs-шаблон цел', async ({ page }) => {
  const res = await page.request.get('/valuo-map-style.json')
  expect(res.ok()).toBeTruthy()
  const style = (await res.json()) as StyleSpec

  expect(style.glyphs).toContain('{fontstack}')
  expect(style.glyphs).not.toContain(',')

  // symbol-слои, которые чинит PB-38, должны присутствовать
  const ids = new Set((style.layers ?? []).map((l) => l.id))
  expect(ids.has('place_label_city')).toBe(true)
  expect(ids.has('road_major_label')).toBe(true)

  // все text-font (в т.ч. в stops) — уникальные массивы: дубль →
  // запятая в fontstack-URL → 404 на /fonts/ → мёртвые symbol-слои
  const stacks: string[][] = []
  for (const layer of style.layers ?? []) {
    const tf = layer.layout?.['text-font']
    if (Array.isArray(tf)) {
      stacks.push(tf as string[])
    } else if (tf && typeof tf === 'object' && Array.isArray((tf as { stops?: unknown }).stops)) {
      for (const stop of (tf as { stops: [unknown, unknown][] }).stops) {
        if (Array.isArray(stop[1])) stacks.push(stop[1] as string[])
      }
    }
  }
  expect(stacks.length).toBeGreaterThan(0)
  for (const stack of stacks) {
    expect(new Set(stack).size).toBe(stack.length)
  }
})