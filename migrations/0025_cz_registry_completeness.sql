-- Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
-- Last modified: 2026-12-06

-- TZ v4 §4.1: дополнение CZ-реестра — строки, отсутствовавшие в 0024,
-- но обязательные по ТЗ (§4.1: тип продавца, площадь участка, год
-- постройки) + столбец object_photos.download_error (сбой скачивания
-- помечается и не ретраится вечно).

-- seller_type — ТЗ v4 §4.7: «входит в ценовую модель как атрибут».
-- used_in_pricing=true по ТЗ; при доле пропусков выше valuation.max_missing_rate
-- модель честно отклоняется с причиной (ТЗ v2 §7.3) — это сигнал, что
-- покрытие требует LLM-извлечения (этап 2), а не манипуляция реестром.
INSERT INTO attribute_registry
    (country, key, data_type, allowed_values, used_in_pricing, label_ru, label_en, source_evidence)
VALUES
    ('CZ', 'seller_type', 'enum', '["private","agency","developer"]', true,
     'Тип продавца', 'Seller type',
     'ТЗ v4 §4.7: обязательный атрибут, входит в ценовую модель. Структурного поля на площадке нет: определяется правилом по признакам (маркеры в config.seller_rules), затем LLM-извлечением (этап 2). Доказательства признаков: «Mgr. Veronika Hradilová (Realitní kancelář - poboč…» (agency) — https://reality.bazos.cz/inzerat/223071667/; «REALITNÍ kanceláře NEVOLAT» (private) — https://reality.bazos.cz/inzerat/222453921/. Проверено 2026-09-06.'),
    ('CZ', 'plot_area', 'float', NULL, false,
     'Площадь участка, м²', 'Plot area, m²',
     'ТЗ v4 §4.1: «площадь участка» в обязательном минимуме. На 4 проверенных страницах (квартирный раздел) отсутствует; публикуется площадкой в описаниях объявлений о домах/участках. Парсер-правило на месте (rePlot/rePlotAr); used_in_pricing=false: покрытие в квартирном сегменте низкое, решение зафиксировано в отчёте этапа. Проверено 2026-09-06.'),
    ('CZ', 'year_built', 'int', NULL, false,
     'Год постройки', 'Year built',
     'ТЗ v4 §4.1: «год постройки» в обязательном минимуме. Формулировки «stavební rok», «postaven … v roce X» встречаются в описаниях (новостройки/реконструкции), на 4 проверенных страницах отсутствует. used_in_pricing=false: покрытие низкое, а сырой год (1950–2026) — неудачная шкала для линейного члена модели; атрибут хранится для отображения и фильтров. Решение зафиксировано в отчёте этапа. Проверено 2026-09-06.');

-- Сбой скачивания фото: строка помечается причиной и не ретраится
-- (мёртвая ссылка не оживёт); NULL — не пробовали или успех.
ALTER TABLE object_photos
    ADD COLUMN download_error TEXT;

COMMENT ON COLUMN object_photos.download_error IS
    'Причина отсутствия локальной копии (NULL — не пробовали или успех). '
    'Строки с причиной не ретраятся `pb photos run`.';
