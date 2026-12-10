// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-10

package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Этап 6 (ТЗ §8.2): валидация блока delist — пороги живут в конфиге
// (ТЗ §0.1), и некорректный конфиг не должен доходить до пасса.

const cfgBase = `
database:
  dsn: "postgres://u:p@127.0.0.1:5432/db?sslmode=disable"
fx:
  base_url: "https://www.ecb.europa.eu"
  user_agent: "PropertyBoss-test"
  backfill_days: 30
dashboard:
  listen: "127.0.0.1:0"
  countries: [CZ]
  market_currencies:
    CZ: CZK
  deal_types: [sale]
  map:
    max_bbox_deg: 20
    min_zoom_wide: 10
dedupe:
  by_country:
    CZ: { radius_m: 50, area_tolerance_pct: 10, address_similarity: 0.9 }
scan:
  page_delay_ms: 100
valuation:
  min_obs_per_param: 10
  min_obs_per_zone: 30
  max_missing_rate: 0.5
  kfold: 5
  lambda_grid: [0.1, 1, 10]
delist:
  min_consecutive_misses: 2
  max_delisted_share_pct: 25
  min_objects_for_share: 30
  url_check_timeout_sec: 10
liquidity:
  min_events: 100
  max_calib_dev: 0.10
  horizon_days: 30
  holdout_ratio: 0.25
schedule:
  exploration_fraction: 0.10
  ma_window_days: 14
  min_obs_for_tuning: 14
  backoff_base_minutes: 60
  backoff_multiplier: 2
  backoff_max_hours: 72
  recovery_step: 1.5
  min_rate_factor: 0.25
  country_timezones:
    CZ: Europe/Prague
telegram:
  enabled: false
notify:
  flush_limit: 100
  disk_path: ""
  disk_critical_pct: 10
  disk_realert_minutes: 1440
`

const delistBlockDefault = "delist:\n  min_consecutive_misses: 2\n  max_delisted_share_pct: 25\n  min_objects_for_share: 30\n  url_check_timeout_sec: 10"

func writeCfg(t *testing.T, delistBlock string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "config.yaml")
	if err := os.WriteFile(p, []byte(strings.Replace(cfgBase, delistBlockDefault, delistBlock, 1)), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestLoadDelistValidation(t *testing.T) {
	cases := []struct {
		name  string
		block string
		want  string // ожидаемый фрагмент ошибки; "" — ошибки нет
	}{
		{"valid", delistBlockDefault, ""},
		{"misses_1", "delist:\n  min_consecutive_misses: 1\n  max_delisted_share_pct: 25\n  min_objects_for_share: 30\n  url_check_timeout_sec: 10", "min_consecutive_misses"},
		{"share_0", "delist:\n  min_consecutive_misses: 2\n  max_delisted_share_pct: 0\n  min_objects_for_share: 30\n  url_check_timeout_sec: 10", "max_delisted_share_pct"},
		{"share_101", "delist:\n  min_consecutive_misses: 2\n  max_delisted_share_pct: 101\n  min_objects_for_share: 30\n  url_check_timeout_sec: 10", "max_delisted_share_pct"},
		{"timeout_0", "delist:\n  min_consecutive_misses: 2\n  max_delisted_share_pct: 25\n  min_objects_for_share: 30\n  url_check_timeout_sec: 0", "url_check_timeout_sec"},
		// D18: минимальный знаменатель раунда обязателен (>= 1).
		{"minshare_0", "delist:\n  min_consecutive_misses: 2\n  max_delisted_share_pct: 25\n  min_objects_for_share: 0\n  url_check_timeout_sec: 10", "min_objects_for_share"},
		// Блок delist отсутствует — поля 0 — валидация должна сработать.
		{"missing", "", "min_consecutive_misses"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := Load(writeCfg(t, c.block))
			if c.want == "" {
				if err != nil {
					t.Fatalf("Load: %v, ждали успех", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("Load: %v, ждали ошибку про %q", err, c.want)
			}
		})
	}
}

// Этап 7 (ТЗ §9): валидация блока liquidity — пороги min_events и
// калибровки живут в конфиге (ТЗ §0.1).

const liquidityBlockDefault = "liquidity:\n  min_events: 100\n  max_calib_dev: 0.10\n  horizon_days: 30\n  holdout_ratio: 0.25"

func writeCfgLiq(t *testing.T, block string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "config.yaml")
	if err := os.WriteFile(p, []byte(strings.Replace(cfgBase, liquidityBlockDefault, block, 1)), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestLoadLiquidityValidation(t *testing.T) {
	cases := []struct {
		name  string
		block string
		want  string // ожидаемый фрагмент ошибки; "" — ошибки нет
	}{
		{"valid", liquidityBlockDefault, ""},
		{"events_5", "liquidity:\n  min_events: 5\n  max_calib_dev: 0.10\n  horizon_days: 30\n  holdout_ratio: 0.25", "min_events"},
		{"calib_0", "liquidity:\n  min_events: 100\n  max_calib_dev: 0\n  horizon_days: 30\n  holdout_ratio: 0.25", "max_calib_dev"},
		{"calib_2", "liquidity:\n  min_events: 100\n  max_calib_dev: 2\n  horizon_days: 30\n  holdout_ratio: 0.25", "max_calib_dev"},
		{"horizon_3", "liquidity:\n  min_events: 100\n  max_calib_dev: 0.10\n  horizon_days: 3\n  holdout_ratio: 0.25", "horizon_days"},
		{"holdout_0", "liquidity:\n  min_events: 100\n  max_calib_dev: 0.10\n  horizon_days: 30\n  holdout_ratio: 0", "holdout_ratio"},
		{"holdout_05", "liquidity:\n  min_events: 100\n  max_calib_dev: 0.10\n  horizon_days: 30\n  holdout_ratio: 0.5", "holdout_ratio"},
		{"missing", "", "min_events"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := Load(writeCfgLiq(t, c.block))
			if c.want == "" {
				if err != nil {
					t.Fatalf("Load: %v, ждали успех", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("Load: %v, ждали ошибку про %q", err, c.want)
			}
		})
	}
}

// Этап 11 (ТЗ §10): валидация блока schedule.

const scheduleBlockDefault = `schedule:
  exploration_fraction: 0.10
  ma_window_days: 14
  min_obs_for_tuning: 14
  backoff_base_minutes: 60
  backoff_multiplier: 2
  backoff_max_hours: 72
  recovery_step: 1.5
  min_rate_factor: 0.25
  country_timezones:
    CZ: Europe/Prague`

func writeCfgSched(t *testing.T, block string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "config.yaml")
	if err := os.WriteFile(p, []byte(strings.Replace(cfgBase, scheduleBlockDefault, block, 1)), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestLoadScheduleValidation(t *testing.T) {
	cases := []struct {
		name  string
		block string
		want  string // ожидаемый фрагмент ошибки; "" — ошибки нет
	}{
		{"valid", scheduleBlockDefault, ""},
		{"eps_0", schedBlock("exploration_fraction: 0"), "exploration_fraction"},
		{"eps_06", schedBlock("exploration_fraction: 0.6"), "exploration_fraction"},
		{"ma_0", schedBlock("ma_window_days: 0"), "ma_window_days"},
		{"minobs_0", schedBlock("min_obs_for_tuning: 0"), "min_obs_for_tuning"},
		{"base_0", schedBlock("backoff_base_minutes: 0"), "backoff_base_minutes"},
		{"mult_05", schedBlock("backoff_multiplier: 0.5"), "backoff_multiplier"},
		{"max_0", schedBlock("backoff_max_hours: 0"), "backoff_max_hours"},
		{"base_gt_max", schedBlock("backoff_base_minutes: 120", "backoff_max_hours: 1"), "backoff_base_minutes"},
		{"recovery_1", schedBlock("recovery_step: 1"), "recovery_step"},
		{"rate_1", schedBlock("min_rate_factor: 1"), "min_rate_factor"},
		{"rate_0", schedBlock("min_rate_factor: 0"), "min_rate_factor"},
		{"tz_missing", "schedule:\n  exploration_fraction: 0.10\n  ma_window_days: 14\n  min_obs_for_tuning: 14\n  backoff_base_minutes: 60\n  backoff_multiplier: 2\n  backoff_max_hours: 72\n  recovery_step: 1.5\n  min_rate_factor: 0.25", "country_timezones"},
		{"tz_bad", schedBlock("CZ: Mars/Olympus"), "неизвестный IANA-пояс"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := Load(writeCfgSched(t, c.block))
			if c.want == "" {
				if err != nil {
					t.Fatalf("Load: %v, ждали успех", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("Load: %v, ждали ошибку про %q", err, c.want)
			}
		})
	}
}

// schedBlock — schedule-блок из scheduleBlockDefault с заменёнными
// строками (по одной или две): schedBlock("backoff_max_hours: 1").
func schedBlock(lines ...string) string {
	out := scheduleBlockDefault
	// Ключ — имя параметра (до «:»), значение — строка блока по умолчанию.
	defaults := map[string]string{
		"exploration_fraction": "exploration_fraction: 0.10",
		"ma_window_days":       "ma_window_days: 14",
		"min_obs_for_tuning":   "min_obs_for_tuning: 14",
		"backoff_base_minutes": "backoff_base_minutes: 60",
		"backoff_multiplier":   "backoff_multiplier: 2",
		"backoff_max_hours":    "backoff_max_hours: 72",
		"recovery_step":        "recovery_step: 1.5",
		"min_rate_factor":      "min_rate_factor: 0.25",
		"CZ":                   "CZ: Europe/Prague",
	}
	for _, line := range lines {
		name := line[:len(line)-len(valueOf(line))]
		old := line
		if d, ok := defaults[name]; ok {
			old = d
		}
		out = strings.Replace(out, old, line, 1)
	}
	return out
}

// valueOf — хвост строки «key: value» после первого ':'.
func valueOf(line string) string {
	if i := strings.IndexByte(line, ':'); i >= 0 {
		return line[i:]
	}
	return ""
}

// Этап 8 (ТЗ §2, §3.2): валидация блоков telegram и notify.

const notifyBlockDefault = `notify:
  flush_limit: 100
  disk_path: ""
  disk_critical_pct: 10
  disk_realert_minutes: 1440`

const telegramBlockDefault = "telegram:\n  enabled: false"

func writeCfgNotify(t *testing.T, notifyBlock, telegramBlock string) string {
	t.Helper()
	out := strings.Replace(cfgBase, notifyBlockDefault, notifyBlock, 1)
	if telegramBlock != "" {
		out = strings.Replace(out, telegramBlockDefault, telegramBlock, 1)
	}
	p := filepath.Join(t.TempDir(), "config.yaml")
	if err := os.WriteFile(p, []byte(out), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestLoadNotifyValidation(t *testing.T) {
	telegramEnabledNoToken := "telegram:\n  enabled: true"
	cases := []struct {
		name          string
		notifyBlock   string
		telegramBlock string
		want          string // ожидаемый фрагмент ошибки; "" — ошибки нет
	}{
		{"valid", notifyBlockDefault, "", ""},
		{"flush_0_default", `notify:
  flush_limit: 0
  disk_path: ""
  disk_critical_pct: 10
  disk_realert_minutes: 1440`, "", ""},
		{"crit_0", `notify:
  flush_limit: 100
  disk_path: ""
  disk_critical_pct: 0
  disk_realert_minutes: 1440`, "", "disk_critical_pct"},
		{"crit_100", `notify:
  flush_limit: 100
  disk_path: ""
  disk_critical_pct: 100
  disk_realert_minutes: 1440`, "", "disk_critical_pct"},
		{"realert_neg", `notify:
  flush_limit: 100
  disk_path: ""
  disk_critical_pct: 10
  disk_realert_minutes: -5`, "", "disk_realert_minutes"},
		{"missing", "", "", "disk_critical_pct"},
		{"telegram_no_token", notifyBlockDefault, telegramEnabledNoToken, "telegram.token"},
		{"telegram_bad_url", notifyBlockDefault, "telegram:\n  enabled: false\n  base_url: \"ftp://x\"", "telegram.base_url"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := Load(writeCfgNotify(t, c.notifyBlock, c.telegramBlock))
			if c.want != "" {
				if err == nil || !strings.Contains(err.Error(), c.want) {
					t.Fatalf("Load: %v, ждали ошибку про %q", err, c.want)
				}
				return
			}
			if err != nil {
				t.Fatalf("Load: %v, ждали успех", err)
			}
		})
	}
	t.Run("defaults", func(t *testing.T) {
		cfg, err := Load(writeCfgNotify(t, `notify:
  disk_path: ""
  disk_critical_pct: 10
  disk_realert_minutes: 0`, ""))
		if err != nil {
			t.Fatalf("Load: %v", err)
		}
		if cfg.Notify.FlushLimit != 100 {
			t.Errorf("flush_limit по умолчанию = %d, ждали 100", cfg.Notify.FlushLimit)
		}
		if cfg.Telegram.BaseURL != "https://api.telegram.org" {
			t.Errorf("base_url по умолчанию = %q", cfg.Telegram.BaseURL)
		}
	})
}

// Этап 10 (ТЗ §11): валидация блока translate. Блок опциональный (без
// api_key переводчик просто не настроен — явная ошибка при `pb translate
// run`, не на загрузке), но заданное некорректно — фиксация на загрузке.

const translateBlockDefault = "translate:\n  api_key: \"sk-test\"\n  base_url: \"https://api.openai.com/v1\"\n  model: \"gpt-4o-mini\"\n  timeout_sec: 60\n  max_chars: 4000\n  max_concurrency: 1"

func writeCfgTranslate(t *testing.T, block string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "config.yaml")
	out := cfgBase
	if block != "" {
		out += block
	}
	if err := os.WriteFile(p, []byte(out), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestLoadTranslateValidation(t *testing.T) {
	cases := []struct {
		name  string
		block string
		want  string // ожидаемый фрагмент ошибки; "" — ошибки нет
	}{
		{"valid", translateBlockDefault, ""},
		// Блок отсутствует — переводчик не настроен, но конфиг валиден
		// (дефолты применяются, явная ошибка — при `pb translate run`).
		{"missing", "", ""},
		{"no_key", "translate:\n  base_url: \"https://api.openai.com/v1\"\n  model: \"gpt-4o-mini\"\n  max_concurrency: 1", ""},
		{"bad_base_url", "translate:\n  base_url: \"ftp://x\"\n  model: \"m\"\n  max_concurrency: 1", "translate.base_url"},
		{"max_chars_99", "translate:\n  max_chars: 99\n  max_concurrency: 1", "translate.max_chars"},
		{"key_no_model", "translate:\n  api_key: \"sk-test\"\n  max_concurrency: 1", "translate.model"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := Load(writeCfgTranslate(t, c.block))
			if c.want == "" {
				if err != nil {
					t.Fatalf("Load: %v, ждали успех", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("Load: %v, ждали ошибку про %q", err, c.want)
			}
		})
	}
	t.Run("defaults", func(t *testing.T) {
		cfg, err := Load(writeCfgTranslate(t, ""))
		if err != nil {
			t.Fatalf("Load: %v", err)
		}
		if cfg.Translate.BaseURL != "https://api.openai.com/v1" {
			t.Errorf("base_url по умолчанию = %q", cfg.Translate.BaseURL)
		}
		if cfg.Translate.TimeoutSec != 60 {
			t.Errorf("timeout_sec по умолчанию = %d, ждали 60", cfg.Translate.TimeoutSec)
		}
		if cfg.Translate.MaxChars != 4000 {
			t.Errorf("max_chars по умолчанию = %d, ждали 4000", cfg.Translate.MaxChars)
		}
	})
}

// D20 (C27): валидация блока source — общий ограничитель частоты
// запросов к источнику. Блок опциональный: отсутствие (0) — дефолт
// 2000мс (демонстрированно безопасный темп), отрицательное — ошибка.

func writeCfgSource(t *testing.T, block string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "config.yaml")
	out := cfgBase
	if block != "" {
		out += block
	}
	if err := os.WriteFile(p, []byte(out), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestLoadSourceValidation(t *testing.T) {
	cases := []struct {
		name  string
		block string
		want  string // ожидаемый фрагмент ошибки; "" — ошибки нет
	}{
		{"absent", "", ""},
		{"valid", "source:\n  request_interval_ms: 2000", ""},
		{"negative", "source:\n  request_interval_ms: -5", "source.request_interval_ms"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := Load(writeCfgSource(t, c.block))
			if c.want == "" {
				if err != nil {
					t.Fatalf("Load: %v, ждали успех", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("Load: %v, ждали ошибку про %q", err, c.want)
			}
		})
	}
	t.Run("defaults", func(t *testing.T) {
		cfg, err := Load(writeCfgSource(t, ""))
		if err != nil {
			t.Fatalf("Load: %v", err)
		}
		if cfg.Source.RequestIntervalMS != 2000 {
			t.Errorf("request_interval_ms по умолчанию = %d, ждали 2000", cfg.Source.RequestIntervalMS)
		}
		if cfg.Source.UserAgent != "PropertyBoss/0.3 (real-estate price monitoring)" {
			t.Errorf("user_agent по умолчанию = %q", cfg.Source.UserAgent)
		}
	})
}

// C25: валидация valuation.max_not_modeled_share — порога доли
// not_modeled (объекты без уровня геокода). Отсутствие (0) — дефолт
// 0.02 (оператор, регламент §12), вне [0,1] — ошибка.

func writeCfgNotModeled(t *testing.T, value string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "config.yaml")
	out := cfgBase
	if value != "" {
		// «  kfold: 5» уникален в cfgBase — вставляем поле в блок valuation.
		out = strings.Replace(out, "  kfold: 5", "  kfold: 5\n  max_not_modeled_share: "+value, 1)
	}
	if err := os.WriteFile(p, []byte(out), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestLoadNotModeledShareValidation(t *testing.T) {
	cases := []struct {
		name  string
		value string
		want  string // ожидаемый фрагмент ошибки; "" — ошибки нет
	}{
		{"absent", "", ""},
		{"valid", "0.02", ""},
		{"negative", "-0.1", "max_not_modeled_share"},
		{"above_one", "1.5", "max_not_modeled_share"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := Load(writeCfgNotModeled(t, c.value))
			if c.want == "" {
				if err != nil {
					t.Fatalf("Load: %v, ждали успех", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("Load: %v, ждали ошибку про %q", err, c.want)
			}
		})
	}
	t.Run("defaults", func(t *testing.T) {
		cfg, err := Load(writeCfgNotModeled(t, ""))
		if err != nil {
			t.Fatalf("Load: %v", err)
		}
		if cfg.Valuation.MaxNotModeledShare != 0.02 {
			t.Errorf("max_not_modeled_share по умолчанию = %v, ждали 0.02", cfg.Valuation.MaxNotModeledShare)
		}
	})
}

func writeCfgMap(t *testing.T, mapBlock string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "config.yaml")
	const defaultMapBlock = "  map:\n    max_bbox_deg: 20\n    min_zoom_wide: 10"
	out := strings.Replace(cfgBase, defaultMapBlock, mapBlock, 1)
	if err := os.WriteFile(p, []byte(out), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestLoadMapValidation(t *testing.T) {
	cases := []struct {
		name     string
		mapBlock string
		want     string
	}{
		{"valid", "  map:\n    max_bbox_deg: 20\n    min_zoom_wide: 10", ""},
		{"missing_map", "", "dashboard.map.max_bbox_deg"},
		{"max_deg_zero", "  map:\n    max_bbox_deg: 0\n    min_zoom_wide: 10", "dashboard.map.max_bbox_deg"},
		{"max_deg_negative", "  map:\n    max_bbox_deg: -5\n    min_zoom_wide: 10", "dashboard.map.max_bbox_deg"},
		{"min_zoom_zero", "  map:\n    max_bbox_deg: 20\n    min_zoom_wide: 0", "dashboard.map.min_zoom_wide"},
		{"min_zoom_negative", "  map:\n    max_bbox_deg: 20\n    min_zoom_wide: -1", "dashboard.map.min_zoom_wide"},
		// PB-22 §1: style_url — self-hosted root-relative путь или http(s).
		{"style_url_relative", "  map:\n    max_bbox_deg: 20\n    min_zoom_wide: 10\n    style_url: \"/valuo-map-style.json\"", ""},
		{"style_url_https", "  map:\n    max_bbox_deg: 20\n    min_zoom_wide: 10\n    style_url: \"https://tiles.openfreemap.org/styles/positron\"", ""},
		{"style_url_bare_relative", "  map:\n    max_bbox_deg: 20\n    min_zoom_wide: 10\n    style_url: \"valuo-map-style.json\"", "dashboard.map.style_url"},
		{"style_url_protocol_relative", "  map:\n    max_bbox_deg: 20\n    min_zoom_wide: 10\n    style_url: \"//evil.example/x.json\"", "dashboard.map.style_url"},
		{"style_url_non_http_scheme", "  map:\n    max_bbox_deg: 20\n    min_zoom_wide: 10\n    style_url: \"ftp://tiles.example/x.json\"", "dashboard.map.style_url"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := Load(writeCfgMap(t, c.mapBlock))
			if c.want == "" {
				if err != nil {
					t.Fatalf("Load: %v, ждали успех", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("Load: %v, ждали ошибку про %q", err, c.want)
			}
		})
	}
}

// C54 (ТЗ-R1): потолок одновременности LLM — обязательный ключ заданного
// блока extract/translate: отсутствие или <1 — ошибка загрузки. Суточный
// бюджет отозван владельцем 10.12.2026: для локальной модели через RunPilot
// ограничивается одновременность, а не объём. Блок целиком отсутствует
// (LLM не настроен) — конфиг валиден: явная ошибка будет на
// `pb extract run` / `pb translate run` (ТЗ §0.4).
func TestLoadLLMConcurrencyRequired(t *testing.T) {
	const conc = "max_concurrency: 1"
	extractBase := "extract:\n  base_url: \"https://api.openai.com/v1\"\n  model: \"m-extract\"\n  max_confidence: 0.9\n  attr_list_version: \"cz-test-v1\"\n"
	translateBase := "translate:\n  base_url: \"https://api.openai.com/v1\"\n  model: \"m-translate\"\n"
	cases := []struct {
		name  string
		block string
		want  string // ожидаемый фрагмент ошибки; "" — ошибки нет
	}{
		{"extract_no_concurrency", extractBase, "extract.max_concurrency"},
		{"extract_concurrency_zero", extractBase + "  max_concurrency: 0\n", "extract.max_concurrency"},
		{"extract_concurrency_negative", extractBase + "  max_concurrency: -5\n", "extract.max_concurrency"},
		{"extract_valid", extractBase + "  " + conc + "\n", ""},
		{"translate_no_concurrency", translateBase, "translate.max_concurrency"},
		{"translate_concurrency_zero", translateBase + "  max_concurrency: 0\n", "translate.max_concurrency"},
		{"translate_concurrency_negative", translateBase + "  max_concurrency: -1\n", "translate.max_concurrency"},
		{"translate_valid", translateBase + "  " + conc + "\n", ""},
		{"llm_blocks_missing", "", ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			p := filepath.Join(t.TempDir(), "config.yaml")
			if err := os.WriteFile(p, []byte(cfgBase+c.block), 0o644); err != nil {
				t.Fatal(err)
			}
			_, err := Load(p)
			if c.want == "" {
				if err != nil {
					t.Fatalf("Load: %v, ждали успех", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("Load: %v, ждали ошибку про %q", err, c.want)
			}
		})
	}
}
