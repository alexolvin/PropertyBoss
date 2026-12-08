// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-07

// sample.go — пропорциональная случайная выборка кандидатов по источникам
// (C48.1: калибровочный прогон `pb extract run --limit N --sample`).
//
// Кандидаты выбираются пропорционально составу очереди по источникам, а не
// по порядку id (candidates() выбирает ORDER BY o.id — для калибровки это
// нерепрезентативно). Атрибуция объекта источнику — по последнему
// listing-у (object_listings → raw_listings, fetched_at DESC — тот же
// механизм, что в отчёте C47.1); объекты без listing-ов образуют бакет ""
// (в продакшен-очереди их 0 — C47.1 §8b, но выборка не имеет права их
// молча терять). Квоты — метод наибольших остатков (детерминированно,
// ничьи — по имени источника); внутри бакета — ORDER BY random().
package extract

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

// allocateProportional — распределяет limit по источникам пропорционально
// counts (метод наибольших остатков): база = limit*n_i/total (целочисленно),
// остаток (limit - сумма баз) уходит источникам с наибольшими дробными
// частями ((limit*n_i) mod total), ничьи — по имени источника по возрастанию
// (детерминированность). limit >= total → вся очередь (квоты = счётчики);
// limit <= 0 или пустые counts → пустая карта. Источники с нулевым счётчиком
// и источники с нулевой квотой в результат не попадают — про них не
// выполняется запросов отбора.
func allocateProportional(counts map[string]int, limit int) map[string]int {
	out := map[string]int{}
	if limit <= 0 || len(counts) == 0 {
		return out
	}
	total := 0
	for _, n := range counts {
		if n > 0 {
			total += n
		}
	}
	if total == 0 {
		return out
	}
	type bucket struct {
		name string
		n    int
		base int
		rem  int
	}
	var bs []bucket
	for name, n := range counts {
		if n <= 0 {
			continue
		}
		base := limit * n / total
		if base > n {
			base = n // limit >= total: квота не больше наличия
		}
		bs = append(bs, bucket{name: name, n: n, base: base, rem: (limit * n) % total})
	}
	sort.Slice(bs, func(i, j int) bool {
		if bs[i].rem != bs[j].rem {
			return bs[i].rem > bs[j].rem
		}
		return bs[i].name < bs[j].name
	})
	sum := 0
	for _, b := range bs {
		if b.base > 0 {
			out[b.name] = b.base
		}
		sum += b.base
	}
	// limit < total (иначе все базы упираются в счётчики): база < n у каждого
	// бакета, остаток раздаётся +1 по одному на бакет — сумма дробных частей
	// меньше числа бакетов, одного прохода достаточно.
	for i := 0; sum < limit && i < len(bs); i++ {
		if bs[i].base >= bs[i].n {
			continue
		}
		out[bs[i].name]++
		sum++
	}
	return out
}

// latestSourceLateral — атрибуция объекта источнику: последний listing
// (ORDER BY fetched_at DESC LIMIT 1 — тот же механизм, что DISTINCT ON
// в отчёте C47.1). У объекта без listing-ов строки не даёт — COALESCE
// в запросах ниже превращает NULL в бакет "".
const latestSourceLateral = `
		LEFT JOIN LATERAL (
		    SELECT rl.source_id
		    FROM object_listings ol
		    JOIN raw_listings rl ON rl.id = ol.raw_listing_id
		    WHERE ol.object_id = o.id
		    ORDER BY rl.fetched_at DESC
		    LIMIT 1
		) ls ON true`

// candidatesSample — пропорциональная случайная выборка кандидатов по
// источникам (C48.1): счётчики бакетов → квоты → случайный отбор внутри
// бакета → полные строки выбранных объектов. limit > 0 (проверяется на
// уровне CLI). Гонка с enrich допустима так же, как у candidates(): между
// отбором и чтением объект может перестать быть кандидатом — extractOne
// учтёт его как NoMissing.
func candidatesSample(ctx context.Context, pool *pgxpool.Pool, limit int, country string) ([]candObj, error) {
	// 1. Счётчики кандидатов по бакетам источников.
	countArgs := []any{country}
	countRows, err := pool.Query(ctx, `
SELECT COALESCE(ls.source_id, '') AS source, count(*) AS n
FROM objects o
`+latestSourceLateral+`
WHERE `+candidateFilter("$1")+`
GROUP BY 1`, countArgs...)
	if err != nil {
		return nil, fmt.Errorf("extract: выборка: счётчики по источникам: %w", err)
	}
	counts := map[string]int{}
	for countRows.Next() {
		var src string
		var n int
		if err := countRows.Scan(&src, &n); err != nil {
			countRows.Close()
			return nil, fmt.Errorf("extract: выборка: чтение счётчиков: %w", err)
		}
		counts[src] = n
	}
	countRows.Close()
	if err := countRows.Err(); err != nil {
		return nil, fmt.Errorf("extract: выборка: чтение счётчиков: %w", err)
	}

	// 2. Квоты (метод наибольших остатков).
	quota := allocateProportional(counts, limit)

	// 3. Случайный отбор внутри бакетов (порядок источников — по имени,
	// для детерминированного журнала квот).
	sources := make([]string, 0, len(quota))
	for src := range quota {
		sources = append(sources, src)
	}
	sort.Strings(sources)
	var plan []string
	var ids []int64
	for _, src := range sources {
		k := quota[src]
		if k <= 0 {
			continue
		}
		plan = append(plan, fmt.Sprintf("%s=%d", src, k))
		selArgs := []any{country, src, k}
		rows, err := pool.Query(ctx, `
SELECT o.id
FROM objects o
`+latestSourceLateral+`
WHERE `+candidateFilter("$1")+`
  AND COALESCE(ls.source_id, '') = $2
ORDER BY random()
LIMIT $3`, selArgs...)
		if err != nil {
			return nil, fmt.Errorf("extract: выборка: отбор по источнику %s: %w", src, err)
		}
		for rows.Next() {
			var id int64
			if err := rows.Scan(&id); err != nil {
				rows.Close()
				return nil, fmt.Errorf("extract: выборка: чтение id источника %s: %w", src, err)
			}
			ids = append(ids, id)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return nil, fmt.Errorf("extract: выборка: чтение id источника %s: %w", src, err)
		}
	}

	total := 0
	for _, n := range counts {
		total += n
	}
	log.Printf("extract: выборка: очередь %d, limit %d, квоты: %s", total, limit, strings.Join(plan, ", "))

	// 4. Полные строки выбранных объектов (тот же SELECT, что у candidates()).
	if len(ids) == 0 {
		return nil, nil
	}
	idStrs := make([]string, len(ids))
	sorted := append([]int64(nil), ids...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i] < sorted[j] })
	for i, id := range sorted {
		idStrs[i] = fmt.Sprintf("%d", id)
	}
	log.Printf("extract: выборка: id (%d): %s", len(ids), strings.Join(idStrs, ", "))

	frows, err := pool.Query(ctx, `
SELECT o.id, o.country, o.description_original, o.attributes,
       o.deal_type, o.current_price_minor, o.currency, c.exponent
FROM objects o
LEFT JOIN currencies c ON c.code = o.currency
WHERE o.id = ANY($1)
ORDER BY o.id`, []any{ids}...)
	if err != nil {
		return nil, fmt.Errorf("extract: выборка: чтение объектов: %w", err)
	}
	defer frows.Close()
	var out []candObj
	for frows.Next() {
		var o candObj
		var attrsRaw []byte
		if err := frows.Scan(&o.id, &o.country, &o.desc, &attrsRaw,
			&o.dealType, &o.priceMinor, &o.currency, &o.exponent); err != nil {
			return nil, fmt.Errorf("extract: выборка: чтение объектов: %w", err)
		}
		o.attrs = map[string]any{}
		if len(attrsRaw) > 0 {
			if err := json.Unmarshal(attrsRaw, &o.attrs); err != nil {
				return nil, fmt.Errorf("extract: выборка: attributes объекта %d: %w", o.id, err)
			}
		}
		out = append(out, o)
	}
	if err := frows.Err(); err != nil {
		return nil, fmt.Errorf("extract: выборка: чтение объектов: %w", err)
	}
	return out, nil
}
