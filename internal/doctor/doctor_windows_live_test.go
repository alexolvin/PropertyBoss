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

func TestDoctorSchedule_NoWindowsFails(t *testing.T) {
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
	defer admin.Close()

	if _, err := admin.Exec(ctx, "DROP DATABASE IF EXISTS "+scratchDB+" WITH (FORCE)"); err != nil {
		t.Fatalf("DROP DATABASE: %v", err)
	}
	// pb_ui_v5_w3 — готовый шаблон со схемой и расширениями без активных сессий
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+scratchDB+" TEMPLATE pb_ui_v5_w3"); err != nil {
		t.Fatalf("CREATE DATABASE %s TEMPLATE pb_ui_v5_w3: %v", scratchDB, err)
	}
	t.Cleanup(func() {
		c, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_, _ = admin.Exec(c, "DROP DATABASE IF EXISTS "+scratchDB+" WITH (FORCE)")
	})

	scratchURL := *u
	scratchURL.Path = "/" + scratchDB
	pool, err := pgxpool.New(ctx, scratchURL.String())
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()

	// Вставляем active-источник БЕЗ окон сканирования
	sourceID := "test-active-nowin"
	if _, err := pool.Exec(ctx, `
		INSERT INTO sources (id, name, domain, country, deal_types, kind, access_policy, state)
		VALUES ($1, 'Test No Win', 'nowin.test', 'CZ', ARRAY['sale'], 'simple', '{}', 'active')`, sourceID); err != nil {
		t.Fatalf("insert source: %v", err)
	}
	// Добавляем активный search_config (чтобы проверить, что даже при наличии конфига отсутствие окон даёт FAIL)
	if _, err := pool.Exec(ctx, `
		INSERT INTO search_configs (source_id, country, deal_type, property_type, active)
		VALUES ($1, 'CZ', 'sale', 'flat', TRUE)`, sourceID); err != nil {
		t.Fatalf("insert search_config: %v", err)
	}
	// Гарантируем отсутствие окон
	if _, err := pool.Exec(ctx, `DELETE FROM scan_windows WHERE source_id = $1`, sourceID); err != nil {
		t.Fatalf("delete scan_windows: %v", err)
	}

	cfg := &config.Config{}
	cfg.Valuation.MaxNotModeledShare = 0.02
	cfg.Source.RequestIntervalMS = 2000

	rep, err := doctor.Run(ctx, pool, cfg, "CZ")
	if err != nil {
		t.Fatalf("doctor.Run: %v", err)
	}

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

	// Теперь добавляем окно сканирования — ошибка "нет окон сканирования" должна исчезнуть
	if _, err := pool.Exec(ctx, `
		INSERT INTO scan_windows (source_id, country, day_of_week, hour_start, hour_end, timezone, max_requests_per_hour)
		VALUES ($1, 'CZ', 1, 8, 20, 'Europe/Prague', 4)`, sourceID); err != nil {
		t.Fatalf("insert scan_windows: %v", err)
	}

	rep2, err := doctor.Run(ctx, pool, cfg, "CZ")
	if err != nil {
		t.Fatalf("doctor.Run round 2: %v", err)
	}
	for _, c := range rep2.Checks {
		if c.Name == "schedule:"+sourceID {
			if strings.Contains(c.Detail, "нет окон сканирования") {
				t.Errorf("после добавления окон чек не должен содержать 'нет окон сканирования': %s", c.Detail)
			}
			break
		}
	}
}
