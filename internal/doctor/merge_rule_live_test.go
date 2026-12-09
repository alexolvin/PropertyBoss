// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-07

package doctor

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// TestCheckMergeRuleLive — H12 (TZ-R1 C41, 2026-12-07): инвариант
// checkMergeRule над реальной БД (PB_TEST_DSN).
//
// До исправления проверка сравнивала ПОСЛЕДНЕЕ сырое состояние
// (latest_raw DISTINCT ON по fetched_at DESC) с текущими значениями
// объектов: после правок цен/площадей/координат источниками давала 335
// ложных нарушений (дрейф данных после слияния, а не ошибки слияния).
// После перевода на as-of реконструкцию по ссылкам слияния (состояние на
// момент first_matched_at) — 0 нарушений. Тест падал до исправления
// (merge_rule = FAIL: 335).
func TestCheckMergeRuleLive(t *testing.T) {
	dsn := os.Getenv("PB_TEST_DSN")
	if dsn == "" {
		t.Skip("PB_TEST_DSN не задан — live-тест отключён")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()

	rep := &Report{}
	if err := checkMergeRule(ctx, pool, rep); err != nil {
		t.Fatal(err)
	}
	if len(rep.Checks) != 1 {
		t.Fatalf("ждали 1 чек, получили %d", len(rep.Checks))
	}
	c := rep.Checks[0]
	if c.Name != "merge_rule" {
		t.Fatalf("ждали чек merge_rule, получили %s", c.Name)
	}
	if c.Status != OK {
		t.Errorf("merge_rule: ожидается OK, получено %s: %s", c.Status, c.Detail)
	}
}
