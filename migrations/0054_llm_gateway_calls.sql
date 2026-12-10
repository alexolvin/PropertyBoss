-- Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
-- Last modified: 2026-12-10

-- C54 (владелец отзывает суточный бюджет токенов C48.4, 10.12.2026):
-- метрики вместо лимитов. Таблица наблюдений за обращениями к LLM
-- шлюзу: задержка ответа и HTTP-статус каждого вызова extract и
-- translate. Источники: `pb doctor` (INFO llm — средняя задержка за
-- последний час), часовой прогон очередей (pb extract run /
-- pb translate run: объекты, токены, задержки, ошибки).
--
-- kind: 'extract' | 'translate'. http_status: NULL — сетевой сбой
-- (ответ шлюза не получен); latency_ms — от отправки запроса до
-- получения ответа.

CREATE TABLE IF NOT EXISTS llm_gateway_calls (
    id          bigserial PRIMARY KEY,
    kind        TEXT    NOT NULL CHECK (kind IN ('extract', 'translate')),
    latency_ms  INTEGER NOT NULL CHECK (latency_ms >= 0),
    http_status INTEGER,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS llm_gateway_calls_created_at_idx
    ON llm_gateway_calls (created_at);