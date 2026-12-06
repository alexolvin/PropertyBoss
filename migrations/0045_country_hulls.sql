-- Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
-- Last modified: 2026-12-06

-- 0045_country_hulls.sql
-- Кэш выпуклой оболочки зон по странам (C20).
-- Ускоряет проверку попадания точек в полигон страны (с 10+ сек до <1 мс).
CREATE TABLE IF NOT EXISTS country_hulls (
    country character(2) PRIMARY KEY,
    hull geometry NOT NULL
);

INSERT INTO country_hulls (country, hull)
SELECT 'CZ', ST_ConvexHull(ST_Union(z.geom::geometry))
FROM zones z
WHERE z.country = 'CZ'
ON CONFLICT (country) DO UPDATE SET hull = EXCLUDED.hull;
