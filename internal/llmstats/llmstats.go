// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-10

// Package llmstats — метрики обращений к LLM-шлюзу (ТЗ-R1 C54):
// задержка и HTTP-статус каждого вызова (llm_gateway_calls, миграция
// 0054) и расход за последние 24 часа для extract и translate.
//
// Замена суточного бюджета токенов (C48.4, отозван владельцем
// 10.12.2026): для локальной модели через RunPilot ограничивается
// одновременность (extract/translate max_concurrency), а не объём;
// объём становится наблюдаемым (метрики), а не запрещённым (лимит).
package llmstats

import (
	"context"
	"log"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Record — одна строка llm_gateway_calls: обращение к шлюзу.
// kind — 'extract' | 'translate'; status — HTTP-код ответа шлюза
// (0 — сетевой сбой, ответ не получен).
func Record(ctx context.Context, pool *pgxpool.Pool, kind string, latency time.Duration, status int) error {
	if latency < 0 {
		latency = 0
	}
	_, err := pool.Exec(ctx, `
		INSERT INTO llm_gateway_calls (kind, latency_ms, http_status)
		VALUES ($1, $2, $3)`, kind, latency.Milliseconds(), status)
	return err
}

// Observer — хук LLM-клиента (extract.Client.Observe /
// translate.Client.Observe): вызывается на каждый ответ шлюза или
// сетевую ошибку. Ошибка записи метрики не прерывает обращение —
// метрика не на критическом пути, но и не проглатывается молча.
func Observer(ctx context.Context, pool *pgxpool.Pool, kind string) func(time.Duration, int) {
	return func(latency time.Duration, status int) {
		if err := Record(ctx, pool, kind, latency, status); err != nil {
			log.Printf("llmstats: запись llm_gateway_calls (%s): %v", kind, err)
		}
	}
}

// Usage — расход за последние 24 часа: вызовы и токены для каждой
// очереди. Токены extract — llm_extractions.tokens, translate —
// object_translations.token_cost (NULL в сумме = 0).
type Usage struct {
	ExtractCalls    int
	ExtractTokens   int
	TranslateCalls  int
	TranslateTokens int
}

// Usage24h — расход за последние 24 часа (created >= now() - 24ч).
func Usage24h(ctx context.Context, pool *pgxpool.Pool) (Usage, error) {
	var u Usage
	if err := pool.QueryRow(ctx, `
		SELECT count(*), COALESCE(SUM(tokens), 0)
		FROM llm_extractions
		WHERE extracted_at >= now() - interval '24 hours'`).
		Scan(&u.ExtractCalls, &u.ExtractTokens); err != nil {
		return u, err
	}
	if err := pool.QueryRow(ctx, `
		SELECT count(*), COALESCE(SUM(token_cost), 0)
		FROM object_translations
		WHERE translated_at >= now() - interval '24 hours'`).
		Scan(&u.TranslateCalls, &u.TranslateTokens); err != nil {
		return u, err
	}
	return u, nil
}

// Latency1h — средняя задержка ответа шлюза за последний час: суммарная
// и по kind. N — число наблюдений (0 — наблюдений нет, средняя не
// считается).
type Latency1h struct {
	AllMs     float64
	AllN      int
	ExtractMs float64
	ExtractN  int
	TransMs   float64
	TransN    int
}

// LatencyHour — средняя задержка из llm_gateway_calls за последний час.
func LatencyHour(ctx context.Context, pool *pgxpool.Pool) (Latency1h, error) {
	var l Latency1h
	err := pool.QueryRow(ctx, `
		SELECT count(*), COALESCE(avg(latency_ms), 0),
		       count(*) FILTER (WHERE kind = 'extract'),
		       COALESCE(avg(latency_ms) FILTER (WHERE kind = 'extract'), 0),
		       count(*) FILTER (WHERE kind = 'translate'),
		       COALESCE(avg(latency_ms) FILTER (WHERE kind = 'translate'), 0)
		FROM llm_gateway_calls
		WHERE created_at >= now() - interval '1 hour'`).
		Scan(&l.AllN, &l.AllMs, &l.ExtractN, &l.ExtractMs, &l.TransN, &l.TransMs)
	return l, err
}
