-- Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
-- Last modified: 2026-12-06

-- 0049_lovec_realit_photo_urls.sql
-- D-2 (аудит 2026-12-05): API lovec-realit возвращает поле data изображений
-- с удвоенным origin-префиксом (баг платформы), и парсер записывал в
-- object_photos недоступные URL (CDN отдаёт 403 на голые ключи).
-- Перезапись строк softreal-формата (uuid- и числовой эры) на реально
-- доступные ключи CDN, которые использует галерея самого сайта
-- (проверено HTTP 200 для обоих форматов name):
--   <base>/detailImages-<idAdvert>/<name>-749-detailImages.jpg
-- Строки эпохи Realko (ключи FD_maniere_*) нереальные — не перезаписываются:
-- живые объявления заменит рескан, мёртвые пометит даунлоадер (4xx → Permanent).
-- Перезапись идемпотентна: исправленные строки под шаблон не попадают.

UPDATE object_photos
SET original_url = regexp_replace(
    original_url,
    '^(https?://[^/]+/)(?:https?://[^/]+/)+(softreal-advert-([0-9]+))/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9]+)$',
    '\1\2/detailImages-\3/\4-749-detailImages.jpg')
WHERE original_url ~ '^https?://[^/]+/https?://[^/]+/softreal-advert-[0-9]+/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9]+)$';
