// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06

package schedule

import (
	"context"
	"errors"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Option — скан, который расписание готово выполнить прямо сейчас.
type Option struct {
	SourceID      string
	ConfigID      int64
	Country       string
	SlotKey       string
	Weight        float64
	Remaining     int // остаток бюджета в текущем часовом слоте
	WarmingUp     bool
	LastScannedAt *time.Time // время последнего complete-скана источника
}

// nextSearchConfig — конфигурация поиска источника для следующего
// скана: round-robin — та, чей последний скан старее (никогда не
// сканировалась — первой), при равенстве — меньший id. Все активные
// конфигурации источника по очереди получают бюджет.
func nextSearchConfig(ctx context.Context, pool *pgxpool.Pool, sourceID string) (int64, error) {
	var id int64
	err := pool.QueryRow(ctx, `
		SELECT sc.id
		FROM search_configs sc
		LEFT JOIN (
			SELECT search_config_id, max(started_at) AS last
			FROM scan_runs GROUP BY search_config_id
		) lr ON lr.search_config_id = sc.id
		WHERE sc.source_id = $1 AND sc.active
		ORDER BY lr.last ASC NULLS FIRST, sc.id
		LIMIT 1`, sourceID).Scan(&id)
	if err != nil {
		// Без активных конфигураций источник в плане не участвует
		// (сканировать нечего). pgx v5.10: текст ErrNoRows —
		// «no rows in result set» (без префикса «pgx: ») — сравнивать
		// строкой нельзя, только errors.Is.
		if errors.Is(err, pgx.ErrNoRows) {
			return 0, nil
		}
		return 0, err
	}
	return id, nil
}

// Plan — что сканировать сейчас (ТЗ §10): истёкшие кулдауны
// возвращены, для каждого active источника, у которого текущее время
// (в его часовом поясе, ТЗ §10.2) попадает в окно, вычисляется вес и
// остаток бюджета текущего часа. Потолок max_requests_per_hour ×
// rate_factor — жёсткий: остаток <= 0 — источник в плане не участвует
// (ТЗ §10.4).
//
// Сортировка (R2.19): приоритет источникам, которые дольше всего не
// проходили complete-скан (least recently scanned, fair round-robin).
// При равенстве — вес окна по убыванию (ТЗ §10.3), затем source_id.
func Plan(ctx context.Context, pool *pgxpool.Pool, s *Settings, now time.Time) ([]Option, error) {
	if _, err := RecoverCooldowns(ctx, pool, now); err != nil {
		return nil, err
	}
	sources, err := LoadSourceStates(ctx, pool)
	if err != nil {
		return nil, err
	}

	lastScans := make(map[string]time.Time)
	rows, err := pool.Query(ctx, `
		SELECT source_id, max(started_at)
		FROM scan_runs
		WHERE completeness = 'complete'
		GROUP BY source_id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var (
			sid string
			t   time.Time
		)
		if err := rows.Scan(&sid, &t); err != nil {
			return nil, err
		}
		lastScans[sid] = t
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	var opts []Option
	for _, ss := range sources {
		if ss.State != "active" {
			continue
		}
		loc, err := s.TZ(ss.Country)
		if err != nil {
			return nil, err
		}
		t := now.In(loc)
		windows, warmingUp, err := ComputeWeights(ctx, pool, s, ss.ID)
		if err != nil {
			return nil, err
		}
		// Окна одного дня недели не перекрываются (проверяется при
		// init-windows); если всё же несколько покрывают текущий час —
		// консервативно: вес макс., потолок мин.
		var (
			matchedWeight float64
			cap           int
			matched       bool
		)
		for _, w := range windows {
			if w.DOW == int(t.Weekday()) && t.Hour() >= w.HourStart && t.Hour() < w.HourEnd {
				if !matched {
					matched = true
					matchedWeight = w.Weight
					cap = EffectiveCap(w.MaxPerHour, ss.RateFactor)
				} else {
					if w.Weight > matchedWeight {
						matchedWeight = w.Weight
					}
					if c := EffectiveCap(w.MaxPerHour, ss.RateFactor); c < cap {
						cap = c
					}
				}
			}
		}
		if !matched {
			continue
		}
		already, err := ScansThisHour(ctx, pool, ss.ID, loc, now)
		if err != nil {
			return nil, err
		}
		remaining := cap - already
		if remaining <= 0 {
			continue
		}
		cfgID, err := nextSearchConfig(ctx, pool, ss.ID)
		if err != nil {
			return nil, err
		}
		if cfgID == 0 {
			continue // активных конфигураций нет
		}
		var lastPtr *time.Time
		if ls, ok := lastScans[ss.ID]; ok {
			lastPtr = &ls
		}
		opts = append(opts, Option{
			SourceID:      ss.ID,
			ConfigID:      cfgID,
			Country:       ss.Country,
			SlotKey:       SlotKey(int(t.Weekday()), t.Hour()),
			Weight:        matchedWeight,
			Remaining:     remaining,
			WarmingUp:     warmingUp,
			LastScannedAt: lastPtr,
		})
	}
	SortOptions(opts)
	return opts, nil
}

// SortOptions — сортировка вариантов сканирования (R2.19 starvation fix):
//  1. Приоритет источникам, которые дольше всего не сканировались (least recently scanned, fair round-robin).
//     Никогда не сканировавшиеся — первыми (NULLS FIRST).
//  2. При равенстве времени — вес окна по убыванию (ТЗ §10.3).
//  3. При равенстве веса — детерминированно по id источника.
func SortOptions(opts []Option) {
	sort.Slice(opts, func(i, j int) bool {
		if (opts[i].LastScannedAt == nil) != (opts[j].LastScannedAt == nil) {
			return opts[i].LastScannedAt == nil
		}
		if opts[i].LastScannedAt != nil && opts[j].LastScannedAt != nil {
			if !opts[i].LastScannedAt.Equal(*opts[j].LastScannedAt) {
				return opts[i].LastScannedAt.Before(*opts[j].LastScannedAt)
			}
		}
		if opts[i].Weight != opts[j].Weight {
			return opts[i].Weight > opts[j].Weight
		}
		return opts[i].SourceID < opts[j].SourceID
	})
}
