-- Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
-- Last modified: 2026-12-06

-- R2.7: Цены-заглушки (< 1000 CZK / 100000 minor) во всех коннекторах и таблицах
-- Число исправленных строк:
-- raw_listings: 804 (ulovdomov: 594, bazos-reality: 181, realingo: 26, bezrealitky: 3)
-- price_history: 134 (ulovdomov: 72, bazos-reality: 33, realingo: 26, bezrealitky: 3)
-- objects: 121 (ulovdomov: 59, bazos-reality: 33, realingo: 26, bezrealitky: 3)
--   - 11 объектов восстановили предыдущую валидную цену из price_history
--   - 110 объектов переведены в current_price_minor = NULL

-- 1. raw_listings: цена < 1000 CZK -> NULL + attributes.price_placeholder = true
UPDATE raw_listings
SET price_minor = NULL,
    currency = NULL,
    attributes = jsonb_set(COALESCE(attributes, '{}'::jsonb), '{price_placeholder}', 'true'::jsonb, true)
WHERE price_minor IS NOT NULL AND price_minor < 100000;

-- 2. price_history: удаление строк < 1000 CZK
DELETE FROM price_history
WHERE price_minor IS NOT NULL AND price_minor < 100000;

-- 3. objects: установка флага price_placeholder
UPDATE objects
SET attributes = jsonb_set(COALESCE(attributes, '{}'::jsonb), '{price_placeholder}', 'true'::jsonb, true)
WHERE current_price_minor IS NOT NULL AND current_price_minor < 100000;

-- Восстановление предыдущей валидной цены из price_history при наличии
WITH latest_valid_price AS (
    SELECT DISTINCT ON (object_id) object_id, price_minor, currency
    FROM price_history
    ORDER BY object_id, change_at DESC
)
UPDATE objects o
SET current_price_minor = lvp.price_minor,
    currency = lvp.currency
FROM latest_valid_price lvp
WHERE o.id = lvp.object_id
  AND o.current_price_minor IS NOT NULL
  AND o.current_price_minor < 100000;

-- Если в price_history нет валидной цены -> current_price_minor = NULL
UPDATE objects
SET current_price_minor = NULL,
    currency = NULL
WHERE current_price_minor IS NOT NULL AND current_price_minor < 100000;

-- 4. Установка detail_fetched_at для объектов источников поискового API (ulovdomov, realingo, bezrealitky, lovec-realit),
-- так как их детальные поля разбираются непосредственно при сканировании.
UPDATE objects o
SET detail_fetched_at = o.first_seen_at
FROM object_listings ol
WHERE ol.object_id = o.id
  AND ol.source_id IN ('ulovdomov', 'realingo', 'bezrealitky', 'lovec-realit')
  AND o.detail_fetched_at IS NULL;
