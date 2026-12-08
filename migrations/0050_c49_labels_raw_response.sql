-- Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
-- Last modified: 2026-12-08

-- 0050 — C49 (доработка промпта и пост-валидации LLM-извлечения):
--   1) A4: label_en реестра уточняет сущности — метки уходят в
--      промпт через promptAttrs, и однословные метки не различали
--      этаж квартиры / этажи дома, форму собственности / продавца,
--      операционные расходы / аренду, состояние квартиры / дома;
--   2) B4: llm_extractions.raw_response — сырой ответ модели;
--      цитаты числовых атрибутов невосстановимы из шаблонов
--      мининга (цифры в pattern запрещены), вердикция повторного
--      прогона обязана видеть полный ответ.

UPDATE attribute_registry SET label_en = 'Floor of the unit'
WHERE country = 'CZ' AND key = 'floor';

UPDATE attribute_registry SET label_en = 'Who sells'
WHERE country = 'CZ' AND key = 'seller_type';

UPDATE attribute_registry SET label_en = 'Legal ownership form'
WHERE country = 'CZ' AND key = 'ownership_type';

UPDATE attribute_registry SET label_en = 'Monthly operating costs — not rent'
WHERE country = 'CZ' AND key = 'monthly_expenses';

UPDATE attribute_registry SET label_en = 'Condition of the unit'
WHERE country = 'CZ' AND key = 'condition';

ALTER TABLE llm_extractions ADD COLUMN raw_response TEXT;

COMMENT ON COLUMN llm_extractions.raw_response IS
    'Сырой JSON-ответ модели (C49 B4): доказательная база вердикции — '
    'цитаты всех значений, включая числовые (шаблоны мининга их не '
    'хранят). NULL — строки до миграции 0050 или вызов без ответа.';