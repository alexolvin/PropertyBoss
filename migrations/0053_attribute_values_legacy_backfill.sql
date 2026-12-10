-- Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
-- Last modified: 2026-12-10

-- D1 (аудит state-S provenance, решение владельца 2026-12-10):
-- новый provenance- ярлык 'legacy_backfill' в CHECK
-- attribute_values.extracted_by_check.
--
-- Предыстория: 317 735 ключей objects.attributes (69,7% корпуса)
-- записаны системным слоем (bulk-импорт Realingo волна 13.11,
-- бэкфилл disposition C53 09.12, rule/зеркальный слой) без строк
-- provenance в attribute_values. Read-only аудит измерил пробел;
-- владелец одобрил backfill строк provenance для этих ключей
-- (значения attributes не меняются; поведение fill-only не меняется —
-- ключ присутствует в attributes, LLM-предложения по-прежнему
-- пропускаются).
--
-- confidence для legacy_backfill = 0.5: значение legacy, качество
-- не верифицировано; тот же порог, что у rule_text (нижняя граница
-- диапазона 0.5–0.9).
--
-- Отчёт аудита: .a/reports/state-s-audit/audit_state_s_2026-12-10.md
-- (каталог .a/ в gitignore; в публичный репозиторий не попадает).

ALTER TABLE attribute_values DROP CONSTRAINT attribute_values_extracted_by_check;
ALTER TABLE attribute_values ADD CONSTRAINT attribute_values_extracted_by_check
    CHECK (extracted_by = ANY (ARRAY['source_field', 'rule_markup', 'rule_text', 'llm_extraction', 'legacy_backfill']));