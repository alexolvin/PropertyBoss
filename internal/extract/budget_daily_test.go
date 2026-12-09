// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-09

package extract

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// --- Live-тест дневного бюджета (C48.4, H12: RED → GREEN) ---

// TestLiveDailyBudget — дневная остановка прогона по бюджету
// extract.budget_tokens_per_day: расход считается за ТЕКУЩИЙ день
// (extracted_at >= now()::date); вчерашний расход (999 999 токенов) не
// попадает в дневное окно и не останавливает сегодняшний прогон.
// Прогон с бюджетом 600 и mock-LLM по 500 токенов за вызов обрабатывает
// ровно 2 объекта из 3 (после второго 1000 >= 600 — останов, третий
// остаётся в очереди).
// Второй сценарий: расход СЕГОДНЯ уже >= бюджета — прогон останавливается
// до выборки кандидатов (0 вызовов к mock).
//
// Песочница VX (как TestLiveSampleRun): чужие страны не трогаем.
func TestLiveDailyBudget(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()

	_, _ = pool.Exec(ctx, `DELETE FROM attribute_templates WHERE country = 'VX'`)
	_, _ = pool.Exec(ctx, `DELETE FROM objects WHERE country = 'VX'`)
	_, _ = pool.Exec(ctx, `DELETE FROM attribute_registry WHERE country = 'VX'`)
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM attribute_templates WHERE country = 'VX'`)
		_, _ = pool.Exec(ctx, `DELETE FROM objects WHERE country = 'VX'`)
		_, _ = pool.Exec(ctx, `DELETE FROM attribute_registry WHERE country = 'VX'`)
	})

	if _, err := pool.Exec(ctx, `
		INSERT INTO attribute_registry
		    (country, key, data_type, allowed_values, label_ru, label_en, source_evidence, value_min, value_max)
		VALUES ('VX', 'has_garden', 'bool', 'null', 'тест', 'test', 'test', NULL, NULL)`); err != nil {
		t.Fatalf("реестр: %v", err)
	}
	insObj := func(desc string) int64 {
		var id int64
		if err := pool.QueryRow(ctx, `
			INSERT INTO objects
			    (country, deal_type, address, description_original, detail_fetched_at, first_seen_at, last_seen_at)
			VALUES ('VX', 'sale', 'Sample VX street 1', $1, now(), now(), now())
			RETURNING id`, desc).Scan(&id); err != nil {
			t.Fatalf("объект: %v", err)
		}
		return id
	}
	obj1 := insObj("Sample D1 listing")
	obj2 := insObj("Sample D2 listing")
	obj3 := insObj("Sample D3 listing")

	// Вчерашний расход: 999 999 токенов за две суток до сегодня — в дневное
	// окно не попадает и не должен останавливать сегодняшний прогон.
	if _, err := pool.Exec(ctx, `
		INSERT INTO llm_extractions (object_id, model, attr_list_version, source_hash, tokens, extracted_at)
		VALUES ($1, 'mock-model', 'v-daily-old', $2, 999999, now() - interval '2 days')`,
		obj1, strings.Repeat("a", 64)); err != nil {
		t.Fatalf("вчерашняя строка учёта: %v", err)
	}

	// Mock-LLM: has_garden=true с цитатой на любой запрос, 500 токенов за вызов.
	body := `{"model":"mock-model","choices":[{"message":{"role":"assistant","content":"{\"has_garden\":{\"value\":true,\"confidence\":0.8,\"quote\":\"Sample\",\"pattern\":\"Sample\"}}"}}],"usage":{"total_tokens":500}}`
	var (
		mu    sync.Mutex
		calls int
	)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		calls++
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, body)
	}))
	defer srv.Close()

	cfg := &Config{
		BaseURL:            srv.URL,
		APIKey:             "test-key",
		Model:              "mock-model",
		TimeoutSec:         5,
		MaxConfidence:      0.9,
		AttrListVersion:    "v-daily",
		MaxChars:           4000,
		BudgetTokensPerDay: 600,
	}
	rep, err := Run(ctx, pool, cfg, 0, "VX", false)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if !rep.BudgetHit {
		t.Fatalf("отчёт: бюджет дня не исчерпан: %+v", rep)
	}
	if rep.Extracted != 2 {
		t.Fatalf("обработано объектов %d, ожидалось 2 (бюджет 600, 500 за вызов): %+v", rep.Extracted, rep)
	}
	mu.Lock()
	nCalls := calls
	mu.Unlock()
	if nCalls != 2 {
		t.Fatalf("вызовов к mock: %d, ожидалось 2", nCalls)
	}
	// Объект 2 обработан (бюджет исчерпался после него).
	var n2 int
	if err := pool.QueryRow(ctx, `
		SELECT count(*) FROM llm_extractions
		WHERE object_id = $1 AND attr_list_version = 'v-daily'`, obj2).Scan(&n2); err != nil {
		t.Fatalf("учёт объекта 2: %v", err)
	}
	if n2 != 1 {
		t.Fatalf("объект 2: строк учёта %d, ожидалось 1", n2)
	}
	// Третий объект — в очереди: строки учёта за сегодняшний прогон нет.
	var n int
	if err := pool.QueryRow(ctx, `
		SELECT count(*) FROM llm_extractions
		WHERE object_id = $1 AND attr_list_version = 'v-daily'`, obj3).Scan(&n); err != nil {
		t.Fatalf("учёт объекта 3: %v", err)
	}
	if n != 0 {
		t.Fatalf("объект 3 извлечён несмотря на останов: %d строк учёта", n)
	}

	// Второй сценарий: сегодняшний расход уже >= бюджета — останов ДО выборки.
	if _, err := pool.Exec(ctx, `
		DELETE FROM llm_extractions WHERE attr_list_version = 'v-daily'`); err != nil {
		t.Fatalf("чистка учёта: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO llm_extractions (object_id, model, attr_list_version, source_hash, tokens, extracted_at)
		VALUES ($1, 'mock-model', 'v-daily-pre', $2, 600, now())`,
		obj1, strings.Repeat("b", 64)); err != nil {
		t.Fatalf("сегодняшняя строка учёта: %v", err)
	}
	mu.Lock()
	calls = 0
	mu.Unlock()
	rep, err = Run(ctx, pool, cfg, 0, "VX", false)
	if err != nil {
		t.Fatalf("run precheck: %v", err)
	}
	if !rep.BudgetHit || rep.Candidates != 0 {
		t.Fatalf("пред-проверка бюджета: бюджет не сработал до выборки: %+v", rep)
	}
	mu.Lock()
	nCalls = calls
	mu.Unlock()
	if nCalls != 0 {
		t.Fatalf("вызовов к mock при исчерпанном бюджете: %d, ожидалось 0", nCalls)
	}

	// Третий сценарий (C48.5): «следующий день» — сегодняшний расход
	// вынесен из дневного окна; остаток накопленной очереди обрабатывается
	// под тем же дневным бюджетом (очередь дорабатывается в темпе бюджета).
	if _, err := pool.Exec(ctx, `
		UPDATE llm_extractions SET extracted_at = now() - interval '1 day'
		WHERE attr_list_version = 'v-daily-pre'`); err != nil {
		t.Fatalf("вынос расхода из дневного окна: %v", err)
	}
	mu.Lock()
	calls = 0
	mu.Unlock()
	rep, err = Run(ctx, pool, cfg, 0, "VX", false)
	if err != nil {
		t.Fatalf("run next day: %v", err)
	}
	if rep.BudgetHit {
		t.Fatalf("прогон следующего дня остановлен при пустом дневном окне: %+v", rep)
	}
	if rep.Extracted != 1 {
		t.Fatalf("следующий день: обработано объектов %d, ожидалось 1 (остаток очереди): %+v", rep.Extracted, rep)
	}
	mu.Lock()
	nCalls = calls
	mu.Unlock()
	if nCalls != 1 {
		t.Fatalf("вызовов к mock в следующий день: %d, ожидалось 1", nCalls)
	}
	if err := pool.QueryRow(ctx, `
		SELECT count(*) FROM llm_extractions
		WHERE object_id = $1 AND attr_list_version = 'v-daily'`, obj3).Scan(&n); err != nil {
		t.Fatalf("учёт объекта 3: %v", err)
	}
	if n != 1 {
		t.Fatalf("объект 3: строк учёта %d, ожидалось 1 (очередь доработана)", n)
	}
}
