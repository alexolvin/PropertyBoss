-- Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
-- Last modified: 2026-12-06

-- 0048_country_borders.sql
-- ТЗ-R1 R2.17: Официальная граница CZ (ST_Union полигонов зон без ST_ConvexHull).

-- 1. Обновление таблицы country_hulls: объединение официальных полигонов регионов CZ
UPDATE country_hulls
SET hull = (
    SELECT ST_Union(geom::geometry)
    FROM zones
    WHERE country = 'CZ' AND level = 'region'
)
WHERE country = 'CZ';

-- 2. Пересчёт property_country и zone_terminal для активных объектов вне границы CZ
WITH hull AS (
    SELECT hull FROM country_hulls WHERE country = 'CZ'
)
UPDATE objects o
SET property_country = CASE
        WHEN o.address ILIKE '%slovensko%' OR o.address ILIKE '%kraj%' THEN 'SK'
        WHEN o.address ILIKE '%deutschland%' OR o.address ILIKE '%sasko%' OR o.address ILIKE '%bavorsko%' THEN 'DE'
        WHEN o.address ILIKE '%polska%' OR o.address ILIKE '%polsko%' THEN 'PL'
        WHEN o.address ILIKE '%österreich%' OR o.address ILIKE '%niederösterreich%' THEN 'AT'
        ELSE 'XX'
    END,
    zone_terminal = true
FROM hull h
WHERE o.country = 'CZ'
  AND o.geom IS NOT NULL
  AND NOT ST_Within(o.geom::geometry, h.hull)
  AND (o.property_country = 'CZ' OR NOT o.zone_terminal);
