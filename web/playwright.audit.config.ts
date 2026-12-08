// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-07
// TZ-R1 C46 — конфиг съёмки интерфейса (отдельный от гейта §10).
// Запуск из web/:
//   npx playwright test --config playwright.audit.config.ts
// Вьюпорты задаёт сам скрипт (375×812 mobile/touch и 1440×900),
// поэтому здесь ни одного проекта. baseURL — PB_UI_BASE_URL,
// по умолчанию прод http://100.95.195.40:8091.
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  timeout: 960_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: './test-results-audit',
  use: {
    baseURL: process.env.PB_UI_BASE_URL ?? 'http://100.95.195.40:8091',
    trace: 'off',
    video: 'off',
  },
})