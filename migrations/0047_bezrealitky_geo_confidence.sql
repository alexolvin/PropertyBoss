-- Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
-- Last modified: 2026-12-06

-- 0047_bezrealitky_geo_confidence.sql
-- ТЗ-R1 R2.16: точность геопривязки bezrealitky (RÚIAN id -> building).

-- 1. Обновление attributes->'geo_confidence' для raw_listings bezrealitky с ruian_id
UPDATE raw_listings
SET attributes = jsonb_set(attributes, '{geo_confidence}', '"building"')
WHERE source_id = 'bezrealitky'
  AND attributes->>'ruian_id' IS NOT NULL
  AND attributes->>'ruian_id' <> ''
  AND attributes->>'ruian_id' <> '0';

-- 2. Обновление objects.geo_confidence для bezrealitky с ruian_id
WITH bez_building AS (
    SELECT DISTINCT ON (ol.object_id) ol.object_id
    FROM object_listings ol
    JOIN raw_listings rl ON rl.id = ol.raw_listing_id
    WHERE ol.source_id = 'bezrealitky'
      AND rl.attributes->>'ruian_id' IS NOT NULL
      AND rl.attributes->>'ruian_id' <> ''
      AND rl.attributes->>'ruian_id' <> '0'
)
UPDATE objects o
SET geo_confidence = 'building'
FROM bez_building bb
WHERE o.id = bb.object_id;

-- 3. Синхронизация адреса объекта 28238 с сырым листингом последнего скана
UPDATE objects
SET address = (
    SELECT rl.address
    FROM raw_listings rl
    JOIN object_listings ol ON ol.raw_listing_id = rl.id
    WHERE ol.object_id = 28238 AND ol.source_id = 'realingo'
    ORDER BY rl.fetched_at DESC
    LIMIT 1
)
WHERE id = 28238;
