// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-07
// maplibre-gl 6 (ESM-only): воркер — отдельный файл, который бандлер не
// эмитит сам: библиотека резолвит его URL в рантайме через import.meta.url
// чанка, а не каталога пакета. Ассет подключён через ?url (эмитится с хэш-
// именем), URL передаётся библиотеке до создания первой Map.
import * as maplibregl from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'

maplibregl.setWorkerUrl(workerUrl)