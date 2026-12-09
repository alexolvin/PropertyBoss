-- Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
-- Last modified: 2026-12-09

-- C53.1: канонический ключ `disposition` в реестр атрибутов CZ
-- (спецификация C53 §4, отчёт TZ-R1_C49a-C52_2026-12-08).
--
-- После вставки splitAttributes (internal/scan) автоматически
-- маршрутизирует disposition из attributes листинга в objects.attributes
-- (ключ реестра), а коннекторы пишут каноническую форму при записи.
--
-- Значения площадок (замер стенда 2026-12-09): bezrealitky DISP_N_KK /
-- DISP_N_1 / GARSONIERA / UNDEFINED / OSTATNI; ulovdomov onePlusKk… /
-- sixAndMore / atypical; realingo FLATN_KK / FLATN1 / FLAT6_AND_MORE /
-- OTHERS_FLAT; текст lovec-realit / bazos-reality «N+kk» / «N+N».
-- 6+kk/7+kk/6+1/7+1 добавлены к перечню спеки по факту данных
-- (DISP_6_KK 11, DISP_6_1 14, DISP_7_KK 5, DISP_7_1 5 объектов).
--
-- used_in_pricing = false: гедоническая модель использует rooms и
-- площадь (решение C52.3 — фильтр планировки по rooms, не по
-- disposition).

INSERT INTO attribute_registry
    (country, key, data_type, allowed_values, used_in_pricing, label_ru, label_en, source_evidence)
VALUES
    ('CZ', 'disposition', 'enum',
     '["0+kk","1+kk","2+kk","3+kk","4+kk","5+kk","6+kk","7+kk","1+1","2+1","3+1","4+1","5+1","6+1","7+1","6+","atypická","neuvedeno","ostatní"]', false,
     'Планировка (диспозиция)', 'Layout (disposition)',
     'Коды планировки площадок: bezrealitky «DISP_2_KK» (raw_listings/objects), ulovdomov «twoPlusKk» (параметр disposition детальной страницы), realingo «FLAT2_KK» (category), текст bazos «BYT 2+KK+ZAHRÁDKA» — https://reality.bazos.cz/inzerat/222871645/ и «byt OV 1+kk» — https://reality.bazos.cz/inzerat/223071667/. Канонические формы — C53 §4 (отчёт TZ-R1_C49a-C52_2026-12-08); значения на стенде измерены 2026-12-09 (18 217 unmapped + 86 легаси + 116 461 realingo_category).');