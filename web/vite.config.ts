// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-07
import { execSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Версия сборки в бандле (TZ UI v5 U02): короткий хэш коммита + время
// сборки. Встраивается через define, дублируется в dist/.build-info.json
// (читает pb doctor: чек web, U04; отдаёт /api/meta для сверки).
const commit = execSync('git describe --always --dirty', {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'inherit'],
}).trim()
// C44 (TZ-R1, аудит D-02): хэш дерева HEAD — по нему чек web doctor'а
// сверяет раздачу: squash-merge меняет коммит, но не дерево (содержимое
// то же). Пишется в .build-info.json и /api/meta (ui_build.tree).
const tree = execSync('git rev-parse HEAD^{tree}', {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'inherit'],
}).trim()
const builtAt = new Date().toISOString()

function buildInfoPlugin(): Plugin {
  let outDir = 'dist'
  return {
    name: 'pb-build-info',
    apply: 'build',
    configResolved(cfg) {
      outDir = cfg.build.outDir
    },
    closeBundle() {
      mkdirSync(outDir, { recursive: true })
      writeFileSync(
        path.join(outDir, '.build-info.json'),
        JSON.stringify({ commit, tree, built_at: builtAt }) + '\n',
      )
    },
  }
}

// Предупреждение сборки «чанк > 500 kB» для map-чанка — ожидаемо и не
// подлежит «чинению» поднятием chunkSizeWarningLimit: чанк — это
// maplibre-gl (сторонний монолит ~1 МБ), уже вынесенный за динамические
// импорты (MapPage, MiniMap грузятся лениво, чанк качается только на
// экране карты). Дробить его дальше не из чего (один модуль); CSP-сборка
// maplibre сэкономила бы ~8% основного чанка ценой доставки worker-файла.

// Dev-сервер проксирует /api на backend (pb serve), CORS не нужен.
export default defineConfig({
  plugins: [react(), tailwindcss(), buildInfoPlugin()],
  resolve: {
    // Алиас shadcn/ui: импорты "@/components/ui/...", "@/lib/utils".
    alias: { '@': path.resolve(fileURLToPath(import.meta.url), '..', 'src') },
  },
  define: {
    __PB_BUILD__: JSON.stringify({ commit, builtAt }),
  },
  server: {
    port: 5173,
    proxy: {
      // Порт backend = dashboard.listen из config (см. config.example.yaml).
      '/api': 'http://127.0.0.1:8090',
    },
  },
})
