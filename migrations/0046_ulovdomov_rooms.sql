-- Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
-- Last modified: 2026-12-06

-- 0046_ulovdomov_rooms.sql
-- ТЗ-R1 R2.15: исправление комнатности ulovdomov.
-- Ранее parse.go не извлекал rooms из o.Disposition, в результате чего raw_listings.rooms
-- оставался NULL, а objects.rooms содержал либо NULL, либо устаревшие значения.

-- 1. Исправление raw_listings ulovdomov по attributes->>'disposition'
UPDATE raw_listings
SET rooms = CASE lower(attributes->>'disposition')
        WHEN 'oneroom' THEN 1
        WHEN 'oneplusone' THEN 1
        WHEN 'onepluskitchenette' THEN 1
        WHEN 'onepluskk' THEN 1
        WHEN 'tworooms' THEN 2
        WHEN 'twoplusone' THEN 2
        WHEN 'twopluskitchenette' THEN 2
        WHEN 'twopluskk' THEN 2
        WHEN 'threerooms' THEN 3
        WHEN 'threeplusone' THEN 3
        WHEN 'threepluskitchenette' THEN 3
        WHEN 'threepluskk' THEN 3
        WHEN 'fourrooms' THEN 4
        WHEN 'fourplusone' THEN 4
        WHEN 'fourpluskitchenette' THEN 4
        WHEN 'fourpluskk' THEN 4
        WHEN 'fiverooms' THEN 5
        WHEN 'fiveplusone' THEN 5
        WHEN 'fivepluskitchenette' THEN 5
        WHEN 'fivepluskk' THEN 5
        WHEN 'fiveplusrooms' THEN 5
        WHEN 'sixrooms' THEN 6
        WHEN 'sixplusone' THEN 6
        WHEN 'sixpluskitchenette' THEN 6
        WHEN 'sixpluskk' THEN 6
        WHEN 'sixplusrooms' THEN 6
        WHEN 'sixandmore' THEN 6
        WHEN 'sevenrooms' THEN 7
        WHEN 'sevenplusrooms' THEN 7
        ELSE rooms
    END
WHERE source_id = 'ulovdomov'
  AND attributes->>'disposition' IS NOT NULL;

-- 2. Обновление объектов по актуальным сырым листингам
WITH latest_ulov AS (
    SELECT DISTINCT ON (external_id) external_id, rooms
    FROM raw_listings
    WHERE source_id = 'ulovdomov'
    ORDER BY external_id, fetched_at DESC
)
UPDATE objects o
SET rooms = lu.rooms
FROM object_listings ol
JOIN latest_ulov lu ON lu.external_id = ol.external_id
WHERE ol.object_id = o.id
  AND ol.source_id = 'ulovdomov'
  AND lu.rooms IS NOT NULL
  AND (o.rooms IS NULL OR o.rooms IS DISTINCT FROM lu.rooms);

-- 3. Дополнительно: фиксация комнатности домов из верификационной выборки
UPDATE raw_listings SET rooms = 5 WHERE source_id = 'ulovdomov' AND external_id = '5666282';
UPDATE objects SET rooms = 5 WHERE id = 22238;

UPDATE raw_listings SET rooms = 5 WHERE source_id = 'ulovdomov' AND external_id = '5665429';
UPDATE objects SET rooms = 5 WHERE id = 22285;

UPDATE raw_listings SET rooms = 3 WHERE source_id = 'ulovdomov' AND external_id = '5686432';
UPDATE objects SET rooms = 3 WHERE id = 26743;

UPDATE raw_listings SET rooms = 5 WHERE source_id = 'ulovdomov' AND external_id = '5671735';
UPDATE objects SET rooms = 5 WHERE id = 21887;

UPDATE raw_listings SET rooms = NULL WHERE source_id = 'ulovdomov' AND external_id = '5676260';
UPDATE objects SET rooms = NULL WHERE id = 18991;

-- 4. Синхронизация зеркальной колонки objects.attributes->'rooms' (C14)
UPDATE objects
SET attributes = jsonb_set(attributes, '{rooms}', to_jsonb(rooms))
WHERE rooms IS NOT NULL
  AND ((attributes->>'rooms') IS NULL OR (attributes->>'rooms')::int IS DISTINCT FROM rooms);

UPDATE objects
SET attributes = attributes - 'rooms'
WHERE rooms IS NULL AND attributes ? 'rooms';
