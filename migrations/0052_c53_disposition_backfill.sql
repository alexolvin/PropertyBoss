-- Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
-- Last modified: 2026-12-09

-- C53.4: бэкфилл канонической `disposition` на существующих данных
-- (замер стенда 2026-12-09):
--   a) 18 217 объектов — значение в attributes_unmapped (формат
--      площадок: twoPlusKk, DISP_2_KK, UNDEFINED, …) → канон в
--      attributes, ключ из unmapped убирается;
--   b) 86 легаси-объектов — значение уже в attributes (формат
--      площадок, волны импорта 11.09/11.11) → канон на месте;
--   c) те же 86 — вне-реестровые ключи (offer_type, price_placeholder,
--      ruian_id, charges, geo_confidence) из attributes → unmapped
--      (размещение как у текущего кода; данные идентичны);
--   d) 116 461 объектов с realingo_category — канон из категории
--      (FLATN_KK/FLATN1/FLAT6_AND_MORE/OTHERS_FLAT; HOUSE_* и
--      OTHERS_* планировки не несут — ключ не пишется).
-- raw_listings не трогаем: значения площадок неизменяемы (C53 §4).

CREATE OR REPLACE FUNCTION c53_disp(raw text) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    v text := lower(btrim(coalesce(raw, '')));
    m text[];
    n int;
BEGIN
    IF v = '' THEN
        RETURN NULL;
    END IF;
    -- Канон проходит как есть (идемпотентность).
    IF v ~ '^(0\+kk|[1-7]\+kk|[1-7]\+1|6\+|atypická|neuvedeno|ostatní)$' THEN
        RETURN v;
    END IF;
    -- bezrealitky: DISP_N_KK / DISP_N_1.
    IF v ~ '^disp_[1-7]_(kk|1)$' THEN
        m := regexp_match(v, '^disp_([1-7])_(kk|1)$');
        RETURN m[1] || CASE WHEN m[2] = 'kk' THEN '+kk' ELSE '+1' END;
    END IF;
    -- ulovdomov: onePlusKk … sevenPlusOne / …PlusKitchenette.
    IF v ~ '^(one|two|three|four|five|six|seven)plus(kk|one|kitchenette)$' THEN
        m := regexp_match(v, '^(one|two|three|four|five|six|seven)plus(kk|one|kitchenette)$');
        n := CASE m[1]
                 WHEN 'one' THEN 1 WHEN 'two' THEN 2 WHEN 'three' THEN 3
                 WHEN 'four' THEN 4 WHEN 'five' THEN 5 WHEN 'six' THEN 6
                 ELSE 7
             END;
        RETURN n::text || CASE WHEN m[2] IN ('kk', 'kitchenette') THEN '+kk' ELSE '+1' END;
    END IF;
    -- lossy-классы площадок.
    IF v = 'garsoniera' THEN
        RETURN '0+kk';
    END IF;
    IF v = 'undefined' THEN
        RETURN 'neuvedeno';
    END IF;
    IF v = 'ostatni' THEN
        RETURN 'ostatní';
    END IF;
    IF v = 'sixandmore' THEN
        RETURN '6+';
    END IF;
    IF v = 'atypical' THEN
        RETURN 'atypická';
    END IF;
    -- realingo: FLATN_KK / FLATN1 / FLAT6_AND_MORE / OTHERS_FLAT.
    IF upper(raw) ~ '^FLAT[1-6]_KK$' THEN
        m := regexp_match(upper(raw), '^FLAT([1-6])_KK$');
        RETURN m[1] || '+kk';
    END IF;
    IF upper(raw) ~ '^FLAT[1-6]1$' THEN
        m := regexp_match(upper(raw), '^FLAT([1-6])1$');
        RETURN m[1] || '+1';
    END IF;
    IF upper(raw) = 'FLAT6_AND_MORE' THEN
        RETURN '6+';
    END IF;
    IF upper(raw) = 'OTHERS_FLAT' THEN
        RETURN 'ostatní';
    END IF;
    RETURN NULL;
END $$;

-- b) легаси-атрибуты: канон на месте (до шага a — иначе b задевает и
--    только что записанные a канонические значения).
UPDATE objects
SET attributes = jsonb_set(attributes, '{disposition}', to_jsonb(c53_disp(attributes->>'disposition')))
WHERE attributes ? 'disposition'
  AND c53_disp(attributes->>'disposition') IS NOT NULL;

-- a) unmapped → канон в attributes.
UPDATE objects
SET attributes = attributes || jsonb_build_object('disposition', c53_disp(attributes_unmapped->>'disposition')),
    attributes_unmapped = attributes_unmapped - 'disposition'
WHERE attributes_unmapped ? 'disposition'
  AND c53_disp(attributes_unmapped->>'disposition') IS NOT NULL;

-- c) легаси: вне-реестровые ключи attributes → unmapped.
WITH moved AS (
    SELECT o.id, jsonb_object_agg(e.k, e.v) AS mv
    FROM objects o
    CROSS JOIN LATERAL jsonb_each(o.attributes) AS e(k, v)
    WHERE o.attributes ? 'disposition'
      AND e.k <> 'disposition'
      AND e.k NOT IN (SELECT key FROM attribute_registry WHERE country = 'CZ')
    GROUP BY o.id
)
UPDATE objects o
SET attributes_unmapped = o.attributes_unmapped || m.mv,
    attributes = o.attributes - (SELECT array_agg(ek.key) FROM jsonb_each(m.mv) AS ek)
FROM moved m
WHERE o.id = m.id;

-- d) realingo_category → каноническая disposition.
UPDATE objects
SET attributes = attributes || jsonb_build_object('disposition', c53_disp(attributes_unmapped->>'realingo_category'))
WHERE attributes_unmapped ? 'realingo_category'
  AND NOT (attributes ? 'disposition')
  AND c53_disp(attributes_unmapped->>'realingo_category') IS NOT NULL;

DROP FUNCTION c53_disp(text);