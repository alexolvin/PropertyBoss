-- Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
-- Last modified: 2026-12-06

-- R2: регистрация источников realingo, bezrealitky (GraphQL), lovec-realit и окон сканирования

-- 1. Метод сопоставления source_url для межисточникового слияния 1-го порядка (R2.5)
ALTER TABLE object_listings DROP CONSTRAINT IF EXISTS object_listings_match_method_check;
ALTER TABLE object_listings ADD CONSTRAINT object_listings_match_method_check
    CHECK (match_method = ANY (ARRAY['source_external'::text, 'source_url'::text, 'geo'::text, 'address'::text]));

-- 2. realingo.cz
INSERT INTO sources (id, name, domain, country, deal_types, kind, access_policy, state, url_check_allowed)
VALUES (
    'realingo',
    'Realingo',
    'realingo.cz',
    'CZ',
    ARRAY['sale', 'rent'],
    'simple',
    '{"channel":"embedded_json","robots_ok":true,"counter":"offer.list.total"}',
    'active',
    FALSE
)
ON CONFLICT (id) DO UPDATE SET
    state = 'active',
    access_policy = EXCLUDED.access_policy;

INSERT INTO search_configs (source_id, country, deal_type, property_type, active)
VALUES
    ('realingo', 'CZ', 'rent', 'flat', TRUE),
    ('realingo', 'CZ', 'rent', 'house', TRUE),
    ('realingo', 'CZ', 'sale', 'flat', TRUE),
    ('realingo', 'CZ', 'sale', 'house', TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO scan_windows (source_id, country, day_of_week, hour_start, hour_end, timezone, weight, max_requests_per_hour)
SELECT 'realingo', 'CZ', d, 8, 20, 'Europe/Prague', 1.0000, 4
FROM generate_series(0, 6) AS d
WHERE NOT EXISTS (
    SELECT 1 FROM scan_windows WHERE source_id = 'realingo' AND day_of_week = d
);

-- 3. bezrealitky.cz — GraphQL (D3), регион CZ (id=161)
UPDATE sources
SET access_policy = '{"channel":"graphql","endpoint":"https://api.bezrealitky.cz/graphql/","robots_ok":true,"counter":"listAdverts.totalCount","region_id":"161"}',
    state = 'active',
    paused_at = NULL,
    pause_reason = NULL
WHERE id = 'bezrealitky';

INSERT INTO scan_windows (source_id, country, day_of_week, hour_start, hour_end, timezone, weight, max_requests_per_hour)
SELECT 'bezrealitky', 'CZ', d, 8, 20, 'Europe/Prague', 1.0000, 4
FROM generate_series(0, 6) AS d
WHERE NOT EXISTS (
    SELECT 1 FROM scan_windows WHERE source_id = 'bezrealitky' AND day_of_week = d
);

-- 4. lovec-realit.cz
INSERT INTO sources (id, name, domain, country, deal_types, kind, access_policy, state, url_check_allowed)
VALUES (
    'lovec-realit',
    'Lovec Realit',
    'lovec-realit.cz',
    'CZ',
    ARRAY['sale', 'rent'],
    'simple',
    '{"channel":"embedded_json","robots_ok":true,"counter":"ssrData.totalElements"}',
    'active',
    FALSE
)
ON CONFLICT (id) DO UPDATE SET
    state = 'active',
    access_policy = EXCLUDED.access_policy;

INSERT INTO search_configs (source_id, country, deal_type, property_type, active)
VALUES
    ('lovec-realit', 'CZ', 'rent', 'flat', TRUE),
    ('lovec-realit', 'CZ', 'rent', 'house', TRUE),
    ('lovec-realit', 'CZ', 'sale', 'flat', TRUE),
    ('lovec-realit', 'CZ', 'sale', 'house', TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO scan_windows (source_id, country, day_of_week, hour_start, hour_end, timezone, weight, max_requests_per_hour)
SELECT 'lovec-realit', 'CZ', d, 8, 20, 'Europe/Prague', 1.0000, 4
FROM generate_series(0, 6) AS d
WHERE NOT EXISTS (
    SELECT 1 FROM scan_windows WHERE source_id = 'lovec-realit' AND day_of_week = d
);

-- 5. Индексы raw_listings для быстрого сопоставления Order 1 (source_url / source_platform_url)
CREATE INDEX IF NOT EXISTS idx_raw_listings_source_url ON raw_listings (source_url) WHERE source_url IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_raw_listings_plat_url ON raw_listings ((attributes->>'source_platform_url')) WHERE attributes->>'source_platform_url' IS NOT NULL;

