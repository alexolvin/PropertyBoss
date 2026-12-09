// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-09

package translate

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

// --- Live-тест дневного бюджета (C48.4, H12: RED → GREEN) ---

// budgetEchoLLM — ответ mock стоимостью 500 токенов за вызов (echoLLM — 15):
// бюджет 600 исчерпывается после первого объекта (ru+en = 2 вызова).
func budgetEchoLLM(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Messages []struct {
			Role    string `json:"role"`
			Content string `json:"content"`
		} `json:"messages"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "тело: "+err.Error(), http.StatusBadRequest)
		return
	}
	target := "ru"
	if len(req.Messages) > 0 && strings.Contains(req.Messages[0].Content, "(en)") {
		target = "en"
	}
	var orig string
	if len(req.Messages) > 1 {
		orig = req.Messages[1].Content
	}
	body, _ := json.Marshal(map[string]any{
		"model":   "mock-llm-1",
		"choices": []any{map[string]any{"message": map[string]any{"role": "assistant", "content": target + "> " + orig}}},
		"usage":   map[string]any{"prompt_tokens": 300, "completion_tokens": 200, "total_tokens": 500},
	})
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(body)
}

// TestLiveDailyBudget — дневная остановка переводчика по бюджету
// translate.budget_tokens_per_day: расход — SUM(object_translations.token_cost)
// за ТЕКУЩИЙ день (translated_at >= now()::date); вчерашняя строка (999 999
// токенов) в дневное окно не попадает. Бюджет 600 при 500 токенах за вызов:
// первый объект переводится целиком (ru+en = 1000 >= 600 после объекта),
// второй не трогается. Второй сценарий: сегодняшний расход уже >= бюджета —
// останов до выборки кандидатов (0 вызовов).
//
// Песочница QQ (как остальные live-тесты переводчика).
func TestLiveDailyBudget(t *testing.T) {
	pool := translatePool(t)
	ctx := context.Background()

	obj1 := insertQQObject(t, pool, "Zahrada Sample praha", "cs")
	obj2 := insertQQObject(t, pool, "Byt 2+kk Sample", "cs")

	// Вчерашний расход: устаревший перевод с 999 999 токенов — объект 2
	// остаётся кандидатом (хеш не текущий), но в дневное окно не попадает.
	if _, err := pool.Exec(ctx, `
		INSERT INTO object_translations (object_id, lang, source_hash, text, model, token_cost, translated_at)
		VALUES ($1, 'ru', $2, 'старый перевод', 'mock-llm-1', 999999, now() - interval '2 days')`,
		obj2, HashDescription("старый текст объявления")); err != nil {
		t.Fatalf("вчерашняя строка переводов: %v", err)
	}

	srv, n := mockLLM(t, func(w http.ResponseWriter, r *http.Request, i int) {
		budgetEchoLLM(w, r)
	})
	rep, err := Run(ctx, pool, llmClient(srv.URL, nil), NewDetector(), 4000, 0, "QQ", 600)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if !rep.BudgetHit {
		t.Fatalf("отчёт: бюджет дня не исчерпан: %+v", rep)
	}
	if rep.Translated != 2 {
		t.Fatalf("переводов %d, ожидалось 2 (ru+en первого объекта): %+v", rep.Translated, rep)
	}
	if got := *n; got != 2 {
		t.Fatalf("вызовов к mock: %d, ожидалось 2", got)
	}
	// Объект 2 не тронут: строк за сегодня нет, вчерашняя на месте.
	var today, yesterday int
	if err := pool.QueryRow(ctx, `
		SELECT count(*) FILTER (WHERE translated_at >= now()::date),
		       count(*) FILTER (WHERE translated_at < now()::date)
		FROM object_translations WHERE object_id = $1`, obj2).Scan(&today, &yesterday); err != nil {
		t.Fatalf("учёт переводов объекта 2: %v", err)
	}
	if today != 0 || yesterday != 1 {
		t.Fatalf("объект 2: строк сегодня %d (ждали 0), вчера %d (ждали 1)", today, yesterday)
	}

	// Второй сценарий: сегодняшний расход уже >= бюджета — останов до выборки.
	if _, err := pool.Exec(ctx, `
		DELETE FROM object_translations WHERE object_id = $1`, obj1); err != nil {
		t.Fatalf("чистка переводов объекта 1: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO object_translations (object_id, lang, source_hash, text, model, token_cost, translated_at)
		VALUES ($1, 'en', $2, 'перевод', 'mock-llm-1', 600, now())`,
		obj2, HashDescription("Byt 2+kk Sample")); err != nil {
		t.Fatalf("сегодняшняя строка переводов: %v", err)
	}
	*n = 0
	rep, err = Run(ctx, pool, llmClient(srv.URL, nil), NewDetector(), 4000, 0, "QQ", 600)
	if err != nil {
		t.Fatalf("run precheck: %v", err)
	}
	if !rep.BudgetHit || rep.Objects != 0 {
		t.Fatalf("пред-проверка бюджета: останов до выборки не сработал: %+v", rep)
	}
	if got := *n; got != 0 {
		t.Fatalf("вызовов к mock при исчерпанном бюджете: %d, ожидалось 0", got)
	}
	if _, err := pool.Exec(ctx, `
		DELETE FROM object_translations WHERE object_id = $1 AND translated_at >= now()::date`, obj2); err != nil {
		t.Fatalf("чистка сегодняшних переводов: %v", err)
	}

	// Третий сценарий (C48.5): «следующий день» — расход вынесен из
	// дневного окна; остаток накопленной очереди обрабатывается под тем
	// же дневным бюджетом (очередь дорабатывается в темпе бюджета).
	// Объект 1 — свежий (не кандидат), в очереди только объект 2.
	for _, lang := range []string{"ru", "en"} {
		if _, err := pool.Exec(ctx, `
			INSERT INTO object_translations (object_id, lang, source_hash, text, model, token_cost, translated_at)
			VALUES ($1, $2, $3, 'готово', 'mock-llm-1', 10, now() - interval '1 day')`,
			obj1, lang, HashDescription("Zahrada Sample praha")); err != nil {
			t.Fatalf("свежие переводы объекта 1: %v", err)
		}
	}
	// Расход на 'en': строка ru объекта 2 занята вчерашней записью
	// (PK object_id, lang — по строке на язык).
	if _, err := pool.Exec(ctx, `
		INSERT INTO object_translations (object_id, lang, source_hash, text, model, token_cost, translated_at)
		VALUES ($1, 'en', $2, 'расход', 'mock-llm-1', 600, now())`,
		obj2, HashDescription("Byt 2+kk Sample")); err != nil {
		t.Fatalf("сегодняшняя строка расхода: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		UPDATE object_translations SET translated_at = now() - interval '1 day'
		WHERE object_id = $1 AND lang = 'en' AND token_cost = 600 AND translated_at >= now()::date`, obj2); err != nil {
		t.Fatalf("вынос расхода из дневного окна: %v", err)
	}
	*n = 0
	rep, err = Run(ctx, pool, llmClient(srv.URL, nil), NewDetector(), 4000, 0, "QQ", 600)
	if err != nil {
		t.Fatalf("run next day: %v", err)
	}
	if rep.BudgetHit {
		t.Fatalf("прогон следующего дня остановлен при пустом дневном окне: %+v", rep)
	}
	if rep.Translated != 1 {
		t.Fatalf("следующий день: переводов %d, ожидалось 1 (остаток очереди): %+v", rep.Translated, rep)
	}
	if got := *n; got != 1 {
		t.Fatalf("вызовов к mock в следующий день: %d, ожидалось 1", got)
	}
	if _, err := pool.Exec(ctx, `
		DELETE FROM object_translations WHERE object_id = ANY($1)`, []int64{obj1, obj2}); err != nil {
		t.Fatalf("чистка переводов: %v", err)
	}
}
