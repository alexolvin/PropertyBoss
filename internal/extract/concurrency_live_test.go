// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-10

package extract

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"
)

// --- Live-тест одновременности (ТЗ-R1 C54) ---

// TestLiveMaxConcurrency — extract.max_concurrency: при 1 в полёт не
// выходит больше одного запроса к шлюзу (счётчик одновременности внутри
// mock-сервера); при 3 — больше одного (ручка работает). Суточный бюджет
// отозван владельцем 10.12.2026: ограничивается одновременность, а не объём.
//
// Песочница VX (как остальные live-тесты extract): чужие страны не трогаем.
func TestLiveMaxConcurrency(t *testing.T) {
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
	var objIDs []int64
	for i := 1; i <= 4; i++ {
		var id int64
		if err := pool.QueryRow(ctx, `
			INSERT INTO objects
			    (country, deal_type, address, description_original, detail_fetched_at, first_seen_at, last_seen_at)
			VALUES ('VX', 'sale', 'Sample VX street 1', $1, now(), now(), now())
			RETURNING id`, fmt.Sprintf("Sample C54-%d listing", i)).Scan(&id); err != nil {
			t.Fatalf("объект %d: %v", i, err)
		}
		objIDs = append(objIDs, id)
	}

	// Mock-LLM: has_garden=true с цитатой; счётчик одновременности —
	// сколько запросов в полёт одновременно (пик за прогон).
	body := `{"model":"mock-model","choices":[{"message":{"role":"assistant","content":"{\"has_garden\":{\"value\":true,\"confidence\":0.8,\"quote\":\"Sample\",\"pattern\":\"Sample\"}}"}}],"usage":{"total_tokens":500}}`
	var (
		mu       sync.Mutex
		inFlight int
		maxInFl  int
		calls    int
	)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		calls++
		inFlight++
		if inFlight > maxInFl {
			maxInFl = inFlight
		}
		mu.Unlock()
		time.Sleep(50 * time.Millisecond) // окно пересечения параллельных воркеров
		mu.Lock()
		inFlight--
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, body)
	}))
	defer srv.Close()

	resetCounters := func() {
		mu.Lock()
		inFlight, maxInFl, calls = 0, 0, 0
		mu.Unlock()
	}
	// Объекты снова кандидатами: убрать следы прошлого прогона
	// (attribute_values, учёт вызовов и записанные атрибуты).
	clearTraces := func() {
		if _, err := pool.Exec(ctx, `
			DELETE FROM attribute_values WHERE object_id = ANY($1)`, objIDs); err != nil {
			t.Fatalf("чистка attribute_values: %v", err)
		}
		if _, err := pool.Exec(ctx, `
			DELETE FROM llm_extractions WHERE object_id = ANY($1)`, objIDs); err != nil {
			t.Fatalf("чистка llm_extractions: %v", err)
		}
		if _, err := pool.Exec(ctx, `
			UPDATE objects SET attributes = '{}'::jsonb WHERE id = ANY($1)`, objIDs); err != nil {
			t.Fatalf("чистка attributes: %v", err)
		}
	}

	// Сценарий 1: max_concurrency=1 — строго последовательно: пик
	// одновременности 1, все 4 объекта обработаны.
	cfg := &Config{
		BaseURL:         srv.URL,
		APIKey:          "test-key",
		Model:           "mock-model",
		TimeoutSec:      5,
		MaxConfidence:   0.9,
		AttrListVersion: "v-c54",
		MaxChars:        4000,
		MaxConcurrency:  1,
	}
	rep, err := Run(ctx, pool, cfg, 0, "VX", false)
	if err != nil {
		t.Fatalf("run (concurrency=1): %v", err)
	}
	if rep.Candidates != 4 || rep.Extracted != 4 {
		t.Fatalf("отчёт: %+v — ждали 4 кандидата и 4 извлечения", rep)
	}
	mu.Lock()
	p1Fl, p1Calls := maxInFl, calls
	mu.Unlock()
	if p1Fl != 1 {
		t.Fatalf("max_concurrency=1: пик одновременности %d, ждали 1", p1Fl)
	}
	if p1Calls != 4 {
		t.Fatalf("max_concurrency=1: вызовов %d, ждали 4", p1Calls)
	}

	// Сценарий 2: max_concurrency=3 — параллельные ворки: пик больше
	// одного (ручка одновременности работает).
	clearTraces()
	resetCounters()
	cfg.MaxConcurrency = 3
	rep, err = Run(ctx, pool, cfg, 0, "VX", false)
	if err != nil {
		t.Fatalf("run (concurrency=3): %v", err)
	}
	if rep.Candidates != 4 || rep.Extracted != 4 {
		t.Fatalf("отчёт: %+v — ждали 4 кандидата и 4 извлечения", rep)
	}
	mu.Lock()
	p2Fl := maxInFl
	mu.Unlock()
	if p2Fl < 2 {
		t.Fatalf("max_concurrency=3: пик одновременности %d, ждали >= 2 (ручка не работает)", p2Fl)
	}
}
