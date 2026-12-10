// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-09

// c49b_test.go — H12-тесты remediation C49b (вердикт C49a,
// .a/reports/c49a/verify_adjudication49a.md, решения владельца 09.12):
//   - C49b.1 save(): LLM заполняет только отсутствующие ключи
//     objects.attributes; существующие значения (rule/structured) не
//     перезаписываются; зеркальные колонки заполняются только для
//     записанных ключей (зеркало — проекция attributes, расхождение
//     колонок с JSONB недопустимо);
//   - C49b.2 гвард «площадь комнаты ≠ площадь объекта» (паттерн 28132:
//     «Pokoje o velikosti 10–15 m²» в объекте-посёлке — размер комнаты);
//   - C49b.3 evidence уровня объекта для ключей состояния юнита
//     (паттерн №3 / 14521: признак дома «panelovém domě» не переносится
//     на квартиру);
//   - C49b.4 диакритика в enum: «osobní» → каноническая форма реестра
//     «osobni» (пропуск 13697 восполним);
//   - C49b.5 промпт: канонические формы enum, rooms по свободному
//     перечислению, condition не переносится с дома на юнит.
package extract

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

// --- C49b.2: гвард «площадь комнаты ≠ площадь объекта» ---

func TestValidateAttrsRoomAreaGuard(t *testing.T) {
	cases := []struct {
		name     string
		key      string
		value    any
		quote    string
		wantKept bool
	}{
		{
			// 28132 (realingo, Vamberk): объект-посёлок из 6 комнат;
			// «10–15 m²» — размер ОДНОЙ комнаты, не площадь объекта.
			name:     "размер комнаты в посёлке (28132)",
			key:      "area_sqm",
			value:    float64(10),
			quote:    "Pokoje o velikosti přibližně 10–15 m²",
			wantKept: false,
		},
		{
			// 14089: «byt 3+1 s lodžií o výměru 71 m²» — референт квартира.
			name:     "площадь квартиры с планировкой (14089)",
			key:      "area_sqm",
			value:    float64(71),
			quote:    "byt 3+1 s lodžií o výměru 71 m²",
			wantKept: true,
		},
		{
			// Жилая площадь с перечислением комнат: референт — объект.
			name:     "жилая площадь с перечислением комнат",
			key:      "area_sqm",
			value:    float64(60),
			quote:    "obytná plocha 60 m², v tom ložnice 15 m²",
			wantKept: true,
		},
		{
			name:     "размер спальни как площадь объекта (EN)",
			key:      "area_sqm",
			value:    float64(20),
			quote:    "bedroom 20 m²",
			wantKept: false,
		},
		{
			name:     "площадь апартамента (EN)",
			key:      "total_area",
			value:    float64(70),
			quote:    "apartment 70 m²",
			wantKept: true,
		},
		{
			name:     "размер кухни как площадь объекта",
			key:      "total_area",
			value:    float64(12),
			quote:    "kuchyň 12 m²",
			wantKept: false,
		},
		{
			// 28881: сál — сам объект; ни Room-, ни object-маркера не
			// должно мешать: генеричное «plocha» без маркеров комнаты.
			name:     "площадь сала без маркеров комнаты (28881)",
			key:      "area_sqm",
			value:    float64(120),
			quote:    "Plocha sálu činní 120m²",
			wantKept: true,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := map[string]*extractedAttr{tc.key: {
				Value:      tc.value,
				Confidence: pf(0.9),
				Quote:      tc.quote,
				Pattern:    tc.quote,
			}}
			out, dropped := validateAttrs(got, testSpecs(), 0.9, nil)
			if tc.wantKept && (len(out) != 1 || dropped != 0) {
				t.Fatalf("значение отброшено: kept %d, dropped %d", len(out), dropped)
			}
			if !tc.wantKept && (len(out) != 0 || dropped != 1) {
				t.Fatalf("значение площади комнаты записано: kept %d, dropped %d", len(out), dropped)
			}
		})
	}
}

// --- C49b.3: evidence уровня объекта (паттерн №3, 14521) ---

func TestEvidenceGuardsLevelMismatch(t *testing.T) {
	// 14521: признак дома перенесён на квартиру в объявлении о вымене
	// двух квартир.
	textUnit := "Výměna dvou bytů v Bruntále. " +
		"byt v udržovaném a čistém tříposchoďovém panelovém domě"
	textHouse := "Prodej rodinného domu v obci. " +
		"rodinný dům v původním stavu, zahrada 250 m2"
	cases := []struct {
		name       string
		key        string
		value      any
		quote      string
		text       string
		wantKept   bool
		wantLevelM int
	}{
		{
			name:       "признак дома → квартира (14521)",
			key:        "condition",
			value:      "good",
			quote:      "v udržovaném a čistém tříposchoďovém panelovém domě",
			text:       textUnit,
			wantKept:   false,
			wantLevelM: 1,
		},
		{
			name:       "реформула panel_renovation с дома на юнит",
			key:        "panel_renovation",
			value:      "revitalized",
			quote:      "dům prošel revitalizací",
			text:       "Výměna dvou bytů. dům prošel revitalizací",
			wantKept:   false,
			wantLevelM: 1,
		},
		{
			name:     "объект — сам дом: признак дома законен",
			key:      "condition",
			value:    "original",
			quote:    "rodinný dům v původním stavu",
			text:     textHouse,
			wantKept: true,
		},
		{
			name:     "цитата про юнит: признак переноса нет",
			key:      "condition",
			value:    "renovated",
			quote:    "byt po kompletní rekonstrukci",
			text:     "Výměna dvou bytů. byt po kompletní rekonstrukci",
			wantKept: true,
		},
		{
			// building_material — атрибут ДОМА по определению реестра
			// (label «Building material»): гвард его не затрагивает.
			name:     "building_material не под гвардом",
			key:      "building_material",
			value:    "panelova",
			quote:    "panelovém domě",
			text:     "Výměna dvou bytů. dům v panelovém domě",
			wantKept: true,
		},
		{
			name:     "цитата содержит и дом и юнит",
			key:      "condition",
			value:    "good",
			quote:    "byt v udržovaném domě",
			text:     "Výměna dvou bytů. byt v udržovaném domě",
			wantKept: true,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := map[string]*extractedAttr{tc.key: {
				Value:      tc.value,
				Confidence: pf(0.9),
				Quote:      tc.quote,
			}}
			valid := []validated{{Key: tc.key, Value: tc.value, Confidence: 0.9}}
			kept, _, _, _, level := evidenceGuards(valid, got, tc.text, nil)
			if tc.wantKept && len(kept) != 1 {
				t.Fatalf("значение отброшено: %+v", kept)
			}
			if !tc.wantKept && len(kept) != 0 {
				t.Fatalf("признак дома записан на юнит: %+v", kept)
			}
			if level != tc.wantLevelM {
				t.Fatalf("levelMismatch %d, ожидалось %d", level, tc.wantLevelM)
			}
		})
	}
}

// --- C49b.4: диакритика в enum ---

func TestNormValueEnumDiacritics(t *testing.T) {
	spec := attrSpec{Key: "ownership_type", DataType: "enum",
		Values: []string{"osobni", "druzstevni"}}
	cases := []struct {
		in   string
		want string
		ok   bool
	}{
		{"osobní", "osobni", true}, // 13697: «osobní» (диакритика) дропался
		{"Osobní", "osobni", true}, // регистр + диакритика
		{"družstevní", "druzstevni", true},
		{"osobni", "osobni", true},
		{"cizí", "", false}, // вне реестра — по-прежнему дроп
	}
	for _, tc := range cases {
		v, ok := normValue(tc.in, spec)
		if ok != tc.ok {
			t.Fatalf("%q: ok %v, ожидалось %v", tc.in, ok, tc.ok)
		}
		if ok && v != tc.want {
			t.Fatalf("%q: %v, ожидалось %q", tc.in, v, tc.want)
		}
	}
}

// --- C49b.5: промпт (пининг guidance, H12) ---

func TestSystemPromptC49b(t *testing.T) {
	for _, want := range []string{
		// Канонические формы enum (флаг 4 вердикта: «realitní kancelář»,
		// «personal», «osobní» вместо agency/private/osobni).
		"agency ← realitní kancelář",
		"osobni ← osobní vlastnictví",
		// rooms: свободное перечисление без планировки — omit (14919).
		"omit rooms",
		// condition: признак дома не переносится на юнит (14521).
		"omit condition/panel_renovation",
	} {
		if !strings.Contains(systemPrompt, want) {
			t.Fatalf("systemPrompt без %q", want)
		}
	}
}

// --- C49b.1: save() заполняет только отсутствующие ключи ---

func TestLiveSaveFillOnlyAbsent(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()

	var id int64
	if err := pool.QueryRow(ctx, `
		INSERT INTO objects
		    (country, deal_type, address, description_original, detail_fetched_at,
		     first_seen_at, last_seen_at, attributes)
		VALUES ('VX', 'sale', 'Test VX fill-only', 'test', now(), now(), now(),
		        '{"area_sqm": 34}'::jsonb)
		RETURNING id`).Scan(&id); err != nil {
		t.Fatalf("объект: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM objects WHERE id = $1`, id)
	})
	// rule-провенанс существующего значения: ON CONFLICT DO NOTHING
	// в save() не должен его перезаписать.
	if _, err := pool.Exec(ctx, `
		INSERT INTO attribute_values
		    (object_id, attr_key, extracted_by, confidence)
		VALUES ($1, 'area_sqm', 'rule_text', 1.0)`, id); err != nil {
		t.Fatalf("rule-провенанс: %v", err)
	}

	valid := []validated{
		{Key: "area_sqm", Value: float64(99), Confidence: 0.9}, // уже есть → skip
		{Key: "rooms", Value: int64(4), Confidence: 0.9},       // нет → fill + mirror
		{Key: "condition", Value: "good", Confidence: 0.9},     // нет → fill
	}
	mirrors, skipped, err := save(ctx, pool, id, valid, "mock-model", "v1", strings.Repeat("a", 64))
	if err != nil {
		t.Fatalf("save: %v", err)
	}
	if skipped != 1 {
		t.Fatalf("skipped %d, ожидалось 1 (area_sqm)", skipped)
	}
	if mirrors != 1 {
		t.Fatalf("mirrors %d, ожидалось 1 (rooms)", mirrors)
	}

	var attrsRaw []byte
	if err := pool.QueryRow(ctx, `SELECT attributes FROM objects WHERE id = $1`, id).Scan(&attrsRaw); err != nil {
		t.Fatal(err)
	}
	var attrs map[string]any
	if err := json.Unmarshal(attrsRaw, &attrs); err != nil {
		t.Fatal(err)
	}
	if attrs["area_sqm"] != float64(34) {
		t.Fatalf("rule-значение area_sqm перезаписано: %v", attrs["area_sqm"])
	}
	if attrs["rooms"] != float64(4) || attrs["condition"] != "good" {
		t.Fatalf("отсутствующие ключи не заполнены: %v", attrs)
	}

	// Зеркало area_sqм: ключ пропущен (в attributes есть 34) — зеркало
	// остаётся NULL; проекция attributes не должна расходиться с ним.
	var areaSqm, rooms interface{}
	if err := pool.QueryRow(ctx, `SELECT area_sqm, rooms FROM objects WHERE id = $1`, id).
		Scan(&areaSqm, &rooms); err != nil {
		t.Fatal(err)
	}
	if areaSqm != nil {
		t.Fatalf("зеркало area_sqm заполнено для пропущенного ключа: %v", areaSqm)
	}
	if rooms == nil {
		t.Fatalf("зеркало rooms не заполнено: %v", rooms)
	}

	// rule-провенанс не перезатёрт; llm-провенанс для новых ключей есть.
	rows, err := pool.Query(ctx, `
		SELECT attr_key, extracted_by FROM attribute_values
		WHERE object_id = $1 ORDER BY attr_key`, id)
	if err != nil {
		t.Fatal(err)
	}
	by := map[string]string{}
	for rows.Next() {
		var k, src string
		if err := rows.Scan(&k, &src); err != nil {
			rows.Close()
			t.Fatal(err)
		}
		by[k] = src
	}
	rows.Close()
	if by["area_sqm"] != "rule_text" {
		t.Fatalf("rule-провенанс area_sqm перезаписан: %v", by)
	}
	if by["rooms"] != "llm_extraction" || by["condition"] != "llm_extraction" {
		t.Fatalf("llm-провенанс новых ключей: %v", by)
	}
}
