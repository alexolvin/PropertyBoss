// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-07

package extract

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

// --- allocateProportional (C48.1: калибровочная выборка) ---

func TestAllocateProportionalQueueComposition(t *testing.T) {
	// Состав очереди из C47.1 (2026-12-07, .a/reports/c47/q2.txt): 23626 кандидатов.
	counts := map[string]int{
		"bazos-reality": 8017,
		"lovec-realit":  7505,
		"ulovdomov":     7293,
		"realingo":      809,
		"bezrealitky":   2,
	}
	q := allocateProportional(counts, 200)
	// Метод наибольших остатков: целые части 67/63/61/6/0 = 197; остатка 3 —
	// у bazos (20458), realingo (20044), ulovdomov (17414) дробных частей.
	want := map[string]int{"bazos-reality": 68, "lovec-realit": 63, "ulovdomov": 62, "realingo": 7}
	if len(q) != len(want) {
		t.Fatalf("источников в квоте: %d, ожидалось %d: %v", len(q), len(want), q)
	}
	for k, v := range want {
		if q[k] != v {
			t.Fatalf("%s: %d, ожидалось %d (всё: %v)", k, q[k], v, q)
		}
	}
	// bezrealitky (0.008% очереди) — 0: пропорционально, а не округлением вверх.
	sum := 0
	for _, v := range q {
		sum += v
	}
	if sum != 200 {
		t.Fatalf("сумма квот: %d, ожидалось 200", sum)
	}
}

func TestAllocateProportionalEdges(t *testing.T) {
	// limit >= total — вся очередь в Samples (квоты = полные счётчики).
	q := allocateProportional(map[string]int{"a": 3, "b": 4}, 10)
	if q["a"] != 3 || q["b"] != 4 {
		t.Fatalf("limit >= total: %v", q)
	}
	// limit <= 0 — пусто (вызов с limit=0 запрещён на уровне CLI, но функция
	// не должна делить на ноль или возвращать мусор).
	if q := allocateProportional(map[string]int{"a": 5}, 0); len(q) != 0 {
		t.Fatalf("limit=0: %v", q)
	}
	if q := allocateProportional(map[string]int{"a": 5}, -3); len(q) != 0 {
		t.Fatalf("limit<0: %v", q)
	}
	// Пустой счёт — пусто.
	if q := allocateProportional(map[string]int{}, 200); len(q) != 0 {
		t.Fatalf("пустой счёт: %v", q)
	}
	// Нулевой счёт источника — в результат не попадает (отбор не делает
	// запросов по нему).
	q = allocateProportional(map[string]int{"a": 10, "zero": 0}, 5)
	if _, has := q["zero"]; has {
		t.Fatalf("нулевой источник в квоте: %v", q)
	}
	if q["a"] != 5 {
		t.Fatalf("а: %d, ожидалось 5: %v", q["a"], q)
	}
	// Микроскопический источник — 0 (доля < остатка).
	q = allocateProportional(map[string]int{"big": 1000, "tiny": 1}, 10)
	if q["tiny"] != 0 || q["big"] != 10 {
		t.Fatalf("tiny: %v", q)
	}
	// Ничья дробных частей — детерминированный порядок по имени источника.
	// Два источника по 50, limit=1: базы 0/0, остатки равны → +1 имени 'a'.
	q1 := allocateProportional(map[string]int{"a": 50, "b": 50}, 1)
	q2 := allocateProportional(map[string]int{"b": 50, "a": 50}, 1)
	if q1["a"] != 1 || q1["b"] != 0 || q2["a"] != 1 || q2["b"] != 0 {
		t.Fatalf("ничья: %v и %v (ожидалось a=1 в обоих)", q1, q2)
	}
}

func TestAllocateProportionalSumInvariant(t *testing.T) {
	// Сумма квот = limit (при limit < total) и ни одна квота не больше
	// счётчика источника — на наборе счётчиков.
	countSets := []map[string]int{
		{"s1": 3, "s2": 7, "s3": 11, "s4": 29, "s5": 50},
		{"": 1, "src": 6},
		{"x": 100, "y": 1, "z": 42},
		{"only": 7},
	}
	for _, counts := range countSets {
		total := 0
		for _, n := range counts {
			total += n
		}
		for limit := 1; limit < total; limit++ {
			q := allocateProportional(counts, limit)
			sum := 0
			for src, n := range q {
				if n <= 0 {
					t.Fatalf("отрицательная/нулевая квота %s=%d (счётчики %v, limit %d)", src, n, counts, limit)
				}
				if n > counts[src] {
					t.Fatalf("квота %s=%d больше счётчика %d (limit %d)", src, n, counts[src], limit)
				}
				sum += n
			}
			if sum != limit {
				t.Fatalf("сумма %d != limit %d (счётчики %v)", sum, limit, counts)
			}
		}
	}
}

// --- Live-тест выборки (PB_TEST_DSN) ---

// TestLiveSampleRun — пропорциональная случайная выборка по источникам (C48.1).
// Атрибуция объекта — по последнему listing-у (тот же механизм, что в отчёте
// C47.1); объекты без listing-ов — бакет "" (в продакшен-очереди их 0,
// проверено C47.1 §8b, но выборка не имеет права их молча терять).
//
// Песочница VX: 4 объекта → источник vx-sample-a, 2 → vx-sample-b,
// 1 — без listing-ов. limit=3 → базы квот: a=1 (12/7), b=0 (6/7), ""=0 (3/7);
// остаток 2 идёт наибольшим остаткам: b (6) → 1, a (5) → 2. Итог: a=2, b=1,
// ""=0. Состав детерминирован, конкретные id — случайны внутри бакетов.
func TestLiveSampleRun(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()

	// До прогона чистим песочный контур VX и псевдо-источники выборки
	// (как TestLiveMining): чужие страны не трогаем.
	_, _ = pool.Exec(ctx, `DELETE FROM attribute_templates WHERE country = 'VX'`)
	_, _ = pool.Exec(ctx, `DELETE FROM objects WHERE country = 'VX'`)
	_, _ = pool.Exec(ctx, `DELETE FROM attribute_registry WHERE country = 'VX'`)
	sweepSampleSources(ctx, pool)

	srcA, srcB := "vx-sample-a", "vx-sample-b"
	// Реестр VX: один bool-атрибут — все 7 объектов — кандидаты.
	if _, err := pool.Exec(ctx, `
		INSERT INTO attribute_registry
		    (country, key, data_type, allowed_values, label_ru, label_en, source_evidence, value_min, value_max)
		VALUES ('VX', 'has_garden', 'bool', 'null', 'тест', 'test', 'test', NULL, NULL)`); err != nil {
		t.Fatalf("реестр: %v", err)
	}

	// Цепочка источников: sources → search_configs → scan_runs → raw_listings.
	seed := func(srcID, extPrefix string, n int) []int64 {
		if _, err := pool.Exec(ctx, `
			INSERT INTO sources (id, name, domain, country, deal_types, kind, access_policy, state)
			VALUES ($1, 'vx sample source', 'vx.invalid', 'CZ', ARRAY['sale'], 'simple',
			        '{"note":"песочница теста выборки C48.1"}', 'active')`, srcID); err != nil {
			t.Fatalf("seed source %s: %v", srcID, err)
		}
		var cfgID int64
		if err := pool.QueryRow(ctx, `
			INSERT INTO search_configs (source_id, country, deal_type, currency)
			VALUES ($1, 'CZ', 'sale', 'CZK') RETURNING id`, srcID).Scan(&cfgID); err != nil {
			t.Fatalf("seed search_configs %s: %v", srcID, err)
		}
		var runID int64
		if err := pool.QueryRow(ctx, `
			INSERT INTO scan_runs (source_id, search_config_id, started_at, completeness, finished_at)
			VALUES ($1, $2, now(), 'complete', now()) RETURNING id`, srcID, cfgID).Scan(&runID); err != nil {
			t.Fatalf("seed scan_runs %s: %v", srcID, err)
		}
		ids := make([]int64, 0, n)
		for i := 1; i <= n; i++ {
			var rlID int64
			if err := pool.QueryRow(ctx, `
				INSERT INTO raw_listings (scan_run_id, source_id, external_id, fetched_at)
				VALUES ($1, $2, $3, now()) RETURNING id`, runID, srcID, fmt.Sprintf("%s-%d", extPrefix, i)).Scan(&rlID); err != nil {
				t.Fatalf("seed raw_listings %s/%d: %v", srcID, i, err)
			}
			ids = append(ids, rlID)
		}
		return ids
	}
	rawA := seed(srcA, "vx-a", 4)
	rawB := seed(srcB, "vx-b", 2)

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
	link := func(objID, rawID int64, srcID string) {
		var ext string
		if err := pool.QueryRow(ctx, `SELECT external_id FROM raw_listings WHERE id = $1`, rawID).Scan(&ext); err != nil {
			t.Fatalf("external_id: %v", err)
		}
		if _, err := pool.Exec(ctx, `
			INSERT INTO object_listings (object_id, raw_listing_id, source_id, external_id, match_method)
			VALUES ($1, $2, $3, $4, 'source_external')`, objID, rawID, srcID, ext); err != nil {
			t.Fatalf("object_listings: %v", err)
		}
	}
	objA := []int64{insObj("Sample A1 listing"), insObj("Sample A2 listing"), insObj("Sample A3 listing"), insObj("Sample A4 listing")}
	objB := []int64{insObj("Sample B1 listing"), insObj("Sample B2 listing")}
	_ = insObj("Sample no-listing object") // бакет "": в квоту не попадает
	for i, id := range objA {
		link(id, rawA[i], srcA)
	}
	for i, id := range objB {
		link(id, rawB[i], srcB)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM attribute_templates WHERE country = 'VX'`)
		_, _ = pool.Exec(ctx, `DELETE FROM objects WHERE country = 'VX'`)
		_, _ = pool.Exec(ctx, `DELETE FROM attribute_registry WHERE country = 'VX'`)
		sweepSampleSources(ctx, pool)
	})

	// Mock-LLM: has_garden=true с цитатой на любой запрос.
	body := `{"model":"mock-model","choices":[{"message":{"role":"assistant","content":"{\"has_garden\":{\"value\":true,\"confidence\":0.8,\"quote\":\"Sample\",\"pattern\":\"Sample\"}}"}}],"usage":{"total_tokens":100}}`
	var (
		mu    sync.Mutex
		calls int
	)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		calls++
		var req chatReq
		_ = json.NewDecoder(r.Body).Decode(&req)
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, body)
	}))
	defer srv.Close()

	cfg := &Config{
		BaseURL:         srv.URL,
		APIKey:          "test-key",
		Model:           "mock-model",
		TimeoutSec:      5,
		MaxConfidence:   0.9,
		AttrListVersion: "v-sample",
		MaxChars:        4000,
	}
	rep, err := Run(ctx, pool, cfg, 3, "VX", true)
	if err != nil {
		t.Fatalf("run sample: %v", err)
	}
	if rep.Candidates != 3 || rep.Extracted != 3 || rep.Valid != 3 || rep.BudgetHit {
		t.Fatalf("отчёт: %+v", rep)
	}
	mu.Lock()
	if calls != 3 {
		t.Fatalf("вызовов к mock: %d, ожидалось 3", calls)
	}
	mu.Unlock()

	// Состав выборки: 2 из бакета a, 1 из бакета b, 0 из "" (квоты
	// детерминированы; id внутри бакетов случайны).
	rows, err := pool.Query(ctx, `
		SELECT le.object_id, COALESCE(ls.source_id, '') AS src
		FROM llm_extractions le
		JOIN objects o ON o.id = le.object_id
		LEFT JOIN LATERAL (
		    SELECT rl.source_id
		    FROM object_listings ol
		    JOIN raw_listings rl ON rl.id = ol.raw_listing_id
		    WHERE ol.object_id = o.id
		    ORDER BY rl.fetched_at DESC
		    LIMIT 1
		) ls ON true
		WHERE o.country = 'VX' AND le.model = 'mock-model'`)
	if err != nil {
		t.Fatalf("запрос состава: %v", err)
	}
	defer rows.Close()
	bySrc := map[string]int{}
	for rows.Next() {
		var id int64
		var src string
		if err := rows.Scan(&id, &src); err != nil {
			t.Fatalf("чтение состава: %v", err)
		}
		bySrc[src]++
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("чтение состава: %v", err)
	}
	if bySrc[srcA] != 2 || bySrc[srcB] != 1 || bySrc[""] != 0 {
		t.Fatalf("состав выборки: %v (ожидалось %s=2, %s=1, \"\"=0)", bySrc, srcA, srcB)
	}
}

func sweepSampleSources(ctx context.Context, pool *pgxpool.Pool) {
	for _, q := range []string{
		`DELETE FROM object_listings WHERE source_id IN ('vx-sample-a', 'vx-sample-b')`,
		`DELETE FROM raw_listings WHERE source_id IN ('vx-sample-a', 'vx-sample-b')`,
		`DELETE FROM scan_runs WHERE source_id IN ('vx-sample-a', 'vx-sample-b')`,
		`DELETE FROM search_configs WHERE source_id IN ('vx-sample-a', 'vx-sample-b')`,
		`DELETE FROM sources WHERE id IN ('vx-sample-a', 'vx-sample-b')`,
	} {
		_, _ = pool.Exec(ctx, q)
	}
}
