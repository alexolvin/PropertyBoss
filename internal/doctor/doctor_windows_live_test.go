// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06

package doctor_test

import (
	"context"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"propertyboss/internal/config"
	"propertyboss/internal/doctor"
)

func setupScratchDB(t *testing.T) (*pgxpool.Pool, func()) {
	t.Helper()
	main := os.Getenv("PB_TEST_DSN")
	if main == "" {
		t.Skip("PB_TEST_DSN не задан — live-тест отключён")
	}
	u, err := url.Parse(main)
	if err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") {
		t.Fatalf("PB_TEST_DSN: нужна URL-форма: %v", err)
	}
	scratchDB := "pb_test_doctor_windows_scratch"

	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	maint := *u
	maint.Path = "/postgres"
	admin, err := pgxpool.New(ctx, maint.String())
	if err != nil {
		t.Fatal(err)
	}

	if _, err := admin.Exec(ctx, "DROP DATABASE IF EXISTS "+scratchDB+" WITH (FORCE)"); err != nil {
		admin.Close()
		t.Fatalf("DROP DATABASE: %v", err)
	}
	// pb_restore_test / pb_ui_v5_w3 — готовый шаблон со схемой и расширениями без активных сессий
	_, err = admin.Exec(ctx, "CREATE DATABASE "+scratchDB+" TEMPLATE pb_restore_test")
	if err != nil {
		_, err = admin.Exec(ctx, "CREATE DATABASE "+scratchDB+" TEMPLATE pb_ui_v5_w3")
	}
	if err != nil {
		admin.Close()
		t.Fatalf("CREATE DATABASE %s TEMPLATE: %v", scratchDB, err)
	}

	scratchURL := *u
	scratchURL.Path = "/" + scratchDB
	pool, err := pgxpool.New(ctx, scratchURL.String())
	if err != nil {
		admin.Close()
		t.Fatal(err)
	}

	cleanup := func() {
		pool.Close()
		c, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_, _ = admin.Exec(c, "DROP DATABASE IF EXISTS "+scratchDB+" WITH (FORCE)")
		admin.Close()
	}
	return pool, cleanup
}

// Каждый doctor.Run получает собственный дедлайн: полный прогон на scratch-БД,
// склонированной из шаблона с корпусом, занимает десятки секунд (на dev-БД —
// 20–46 с по замеру TestLiveDoctor), поэтому общий ctx на весь тест приводил
// к ложному "context deadline exceeded" на втором раунде.
func runDoctorRound(t *testing.T, pool *pgxpool.Pool, cfg *config.Config) *doctor.Report {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	rep, err := doctor.Run(ctx, pool, cfg, "CZ")
	if err != nil {
		t.Fatalf("doctor.Run: %v", err)
	}
	return rep
}

// TestDoctorSchedule_NoWindowsFails — активный источник со скан-конфигом и сканом, но БЕЗ окон.
// До фикса doctor возвращал OK (так как проверял только конфиги и сканы),
// игнорируя отсутствие окон. После фикса возвращает FAIL с "нет окон сканирования".
func TestDoctorSchedule_NoWindowsFails(t *testing.T) {
	pool, cleanup := setupScratchDB(t)
	defer cleanup()

	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Second)
	defer cancel()

	sourceID := "test-active-nowin"
	// 1. Активный источник
	if _, err := pool.Exec(ctx, `
		INSERT INTO sources (id, name, domain, country, deal_types, kind, access_policy, state)
		VALUES ($1, 'Test No Win', 'nowin.test', 'CZ', ARRAY['sale'], 'simple', '{}', 'active')`, sourceID); err != nil {
		t.Fatalf("insert source: %v", err)
	}

	// 2. Активный search_config
	var cfgID int64
	if err := pool.QueryRow(ctx, `
		INSERT INTO search_configs (source_id, country, deal_type, property_type, active)
		VALUES ($1, 'CZ', 'sale', 'flat', TRUE) RETURNING id`, sourceID).Scan(&cfgID); err != nil {
		t.Fatalf("insert search_config: %v", err)
	}

	// 3. Свежий scan_run
	if _, err := pool.Exec(ctx, `
		INSERT INTO scan_runs (source_id, search_config_id, started_at, finished_at, completeness, listings_found, new_objects)
		VALUES ($1, $2, now(), now(), 'complete', 10, 5)`, sourceID, cfgID); err != nil {
		t.Fatalf("insert scan_run: %v", err)
	}

	// 4. Гарантируем отсутствие окон
	if _, err := pool.Exec(ctx, `DELETE FROM scan_windows WHERE source_id = $1`, sourceID); err != nil {
		t.Fatalf("delete scan_windows: %v", err)
	}

	cfg := &config.Config{}
	cfg.Valuation.MaxNotModeledShare = 0.02
	cfg.Source.RequestIntervalMS = 2000

	rep := runDoctorRound(t, pool, cfg)

	var found *doctor.Check
	for _, c := range rep.Checks {
		if c.Name == "schedule:"+sourceID {
			checkCopy := c
			found = &checkCopy
			break
		}
	}
	if found == nil {
		t.Fatalf("не найден чек schedule:%s", sourceID)
	}

	if found.Status != doctor.FAIL {
		t.Errorf("ожидался FAIL для active-источника без окон, получено %s (detail: %s)", found.Status, found.Detail)
	}
	if !strings.Contains(found.Detail, "нет окон сканирования") {
		t.Errorf("ожидался текст 'нет окон сканирования', получено: %s", found.Detail)
	}

	// Добавляем окно сканирования — ошибка "нет окон сканирования" должна уйти
	if _, err := pool.Exec(ctx, `
		INSERT INTO scan_windows (source_id, country, day_of_week, hour_start, hour_end, timezone, max_requests_per_hour)
		VALUES ($1, 'CZ', 1, 8, 20, 'Europe/Prague', 4)`, sourceID); err != nil {
		t.Fatalf("insert scan_windows: %v", err)
	}

	rep2 := runDoctorRound(t, pool, cfg)
	for _, c := range rep2.Checks {
		if c.Name == "schedule:"+sourceID {
			if strings.Contains(c.Detail, "нет окон сканирования") {
				t.Errorf("после добавления окон чек не должен содержать 'нет окон сканирования': %s", c.Detail)
			}
			break
		}
	}
}

// TestDoctorSchedule_WindowsExist_NoActiveConfigFails — окна есть, но нет активного конфига поиска.
// Должен сохраняться прежний текст FAIL.
func TestDoctorSchedule_WindowsExist_NoActiveConfigFails(t *testing.T) {
	pool, cleanup := setupScratchDB(t)
	defer cleanup()

	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Second)
	defer cancel()

	sourceID := "test-active-noconfig"
	// 1. Активный источник
	if _, err := pool.Exec(ctx, `
		INSERT INTO sources (id, name, domain, country, deal_types, kind, access_policy, state)
		VALUES ($1, 'Test No Config', 'noconfig.test', 'CZ', ARRAY['sale'], 'simple', '{}', 'active')`, sourceID); err != nil {
		t.Fatalf("insert source: %v", err)
	}

	// 2. Окна сканирования есть
	if _, err := pool.Exec(ctx, `
		INSERT INTO scan_windows (source_id, country, day_of_week, hour_start, hour_end, timezone, max_requests_per_hour)
		VALUES ($1, 'CZ', 1, 8, 20, 'Europe/Prague', 4)`, sourceID); err != nil {
		t.Fatalf("insert scan_windows: %v", err)
	}

	// 3. Активных конфигов нет (удаляем)
	if _, err := pool.Exec(ctx, `DELETE FROM search_configs WHERE source_id = $1`, sourceID); err != nil {
		t.Fatalf("delete search_configs: %v", err)
	}

	cfg := &config.Config{}
	cfg.Valuation.MaxNotModeledShare = 0.02
	cfg.Source.RequestIntervalMS = 2000

	rep := runDoctorRound(t, pool, cfg)

	var found *doctor.Check
	for _, c := range rep.Checks {
		if c.Name == "schedule:"+sourceID {
			checkCopy := c
			found = &checkCopy
			break
		}
	}
	if found == nil {
		t.Fatalf("не найден чек schedule:%s", sourceID)
	}

	if found.Status != doctor.FAIL {
		t.Errorf("ожидался FAIL, получено %s (detail: %s)", found.Status, found.Detail)
	}
	wantText := "активный источник без активного конфига поиска — план расписания пуст, скан не запускается"
	if !strings.Contains(found.Detail, wantText) {
		t.Errorf("ожидался текст %q, получено: %s", wantText, found.Detail)
	}
}

// TestDoctorSchedule_CompleteScanOverdueFails — ТЗ-R1 R2.19:
// FAIL если со старта последнего окна прошло больше expected_interval * 1.5 без complete-скана.
// Incomplete/failed сканы не сбрасывают таймер; только complete-скан считается.
func TestDoctorSchedule_CompleteScanOverdueFails(t *testing.T) {
	pool, cleanup := setupScratchDB(t)
	defer cleanup()

	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Second)
	defer cancel()

	sourceID := "test-overdue-source"
	// 1. Активный источник
	if _, err := pool.Exec(ctx, `
		INSERT INTO sources (id, name, domain, country, deal_types, kind, access_policy, state)
		VALUES ($1, 'Test Overdue', 'overdue.test', 'CZ', ARRAY['sale'], 'simple', '{}', 'active')`, sourceID); err != nil {
		t.Fatalf("insert source: %v", err)
	}

	// 2. Активный search_config
	var cfgID int64
	if err := pool.QueryRow(ctx, `
		INSERT INTO search_configs (source_id, country, deal_type, property_type, active)
		VALUES ($1, 'CZ', 'sale', 'flat', TRUE) RETURNING id`, sourceID).Scan(&cfgID); err != nil {
		t.Fatalf("insert search_config: %v", err)
	}

	// 3. Окна сканирования: 7 дней (интервал 24ч, порог 1.5 × 24 = 36ч)
	for dow := 0; dow < 7; dow++ {
		if _, err := pool.Exec(ctx, `
			INSERT INTO scan_windows (source_id, country, day_of_week, hour_start, hour_end, timezone, max_requests_per_hour)
			VALUES ($1, 'CZ', $2, 8, 20, 'Europe/Prague', 4)`, sourceID, dow); err != nil {
			t.Fatalf("insert scan_windows: %v", err)
		}
	}

	// 4. Complete-скан 38 часов назад (> 36 ч)
	if _, err := pool.Exec(ctx, `
		INSERT INTO scan_runs (source_id, search_config_id, started_at, finished_at, completeness, listings_found, new_objects)
		VALUES ($1, $2, now() - INTERVAL '38 hours', now() - INTERVAL '38 hours', 'complete', 10, 5)`, sourceID, cfgID); err != nil {
		t.Fatalf("insert old complete scan_run: %v", err)
	}

	// 5. Недавний сбойный скан (1 час назад) — НЕ должен защитить от FAIL (нужен complete-скан)
	if _, err := pool.Exec(ctx, `
		INSERT INTO scan_runs (source_id, search_config_id, started_at, finished_at, completeness, listings_found, new_objects)
		VALUES ($1, $2, now() - INTERVAL '1 hour', now() - INTERVAL '1 hour', 'failed', 0, 0)`, sourceID, cfgID); err != nil {
		t.Fatalf("insert recent failed scan_run: %v", err)
	}

	cfg := &config.Config{}
	cfg.Valuation.MaxNotModeledShare = 0.02
	cfg.Source.RequestIntervalMS = 2000

	rep := runDoctorRound(t, pool, cfg)

	var found *doctor.Check
	for _, c := range rep.Checks {
		if c.Name == "schedule:"+sourceID {
			checkCopy := c
			found = &checkCopy
			break
		}
	}
	if found == nil {
		t.Fatalf("не найден чек schedule:%s", sourceID)
	}

	if found.Status != doctor.FAIL {
		t.Errorf("ожидался FAIL для просроченного complete-скана (>36ч), получено %s (detail: %s)", found.Status, found.Detail)
	}
	if !strings.Contains(found.Detail, "> 1.5 × интервал") {
		t.Errorf("ожидался текст о превышении 1.5 × интервал, получено: %s", found.Detail)
	}

	// 6. Добавляем свежий complete-скан (2 часа назад) — теперь должен быть OK
	if _, err := pool.Exec(ctx, `
		INSERT INTO scan_runs (source_id, search_config_id, started_at, finished_at, completeness, listings_found, new_objects)
		VALUES ($1, $2, now() - INTERVAL '2 hours', now() - INTERVAL '2 hours', 'complete', 15, 2)`, sourceID, cfgID); err != nil {
		t.Fatalf("insert fresh complete scan_run: %v", err)
	}

	rep2 := runDoctorRound(t, pool, cfg)
	for _, c := range rep2.Checks {
		if c.Name == "schedule:"+sourceID {
			if c.Status != doctor.OK {
				t.Errorf("после свежего complete-скана ожидался OK, получено %s (detail: %s)", c.Status, c.Detail)
			}
			break
		}
	}
}
