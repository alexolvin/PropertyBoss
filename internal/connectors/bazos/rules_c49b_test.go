// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-10

// rules_c49b_test.go — H12-тесты remediation C49b (аудит rule-слоя по
// вердикту C49a, .a/reports/c49a/verify_adjudication49a.md, флаги 1 и 5,
// решения владельца 09.12):
//   - reEnergyText: «třída energetické náročnosti budovy: B» не должен
//     давать класс A — optional-разделитель старый шаблон схватывал
//     «a» самого слова «třída» как класс ([A-G] при (?i) совпадает
//     с «a»); класс — только после явного разделителя (двоеточие/тире
//     или пробел);
//   - явные поля разметки «číslo podlaží v objektu: N» / «počet podlaží
//     objektu: M» — структурированное заявление, приоритет над прозой
//     (13697: проза «prvním patře» противоречит полю; проза «typ bytu:
//     Jednopodlažní» — планировка ЮНИТА, не этажность дома).
package bazos

import "testing"

func TestEnergyTextNoFalseLetter(t *testing.T) {
	cases := []struct {
		name string
		text string
		want string // "" — совпадения нет
	}{
		{
			// 13697: старый шаблон ловил «a» слова «třída» как класс.
			name: "тřída energetické náročnosti budovy: B",
			text: "třída energetické náročnosti budovy: B - Velmi úsporná",
			want: "",
		},
		{
			name: "заřazen v energetické třídě A",
			text: "zařazen v energetické třídě A",
			want: "A",
		},
		{
			name: "třída: C",
			text: "třída: C",
			want: "C",
		},
		{
			name: "energetická třída G",
			text: "energetická třída G",
			want: "G",
		},
		{
			name: "třída B через пробел",
			text: "třída B",
			want: "B",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			m := reEnergyText.FindStringSubmatch(tc.text)
			got := ""
			if m != nil {
				got = m[1]
			}
			if got != tc.want {
				t.Fatalf("reEnergyText(%q) = %q, ожидалось %q", tc.text, got, tc.want)
			}
		})
	}
}

// desc13697 — фрагмент объявления 13697 (Korzo Lipno): проза с
// «prvním patře» и «typ bytu: Jednopodlažní» + разметка с явными
// полями этажности и классом B.
const desc13697 = "Nachází se v prvním patře cihlové budovy s výtahem. " +
	"PENB B, třída energetické náročnosti budovy: B - Velmi úsporná.\n" +
	"vlastnictví: Osobní\n" +
	"typ bytu: Jednopodlažní\n" +
	"užitná plocha (m2): 34\n" +
	"číslo podlaží v objektu: 3\n" +
	"počet podlaží objektu: 6\n" +
	"celková podlahová plocha (m2): 44"

func TestDeriveC49b13697Fields(t *testing.T) {
	d := &Detail{Description: desc13697, Block: map[string]string{}}
	rc := RuleConfidence{Title: 0.8, Description: 0.8}
	r := Derive(d, rc)

	if r.Floor == nil || r.Floor.Value != 3 {
		t.Fatalf("Floor = %v, ожидалось 3 (явное поле разметки)", r.Floor)
	}
	if r.Floor.Method != "rule_markup" {
		t.Fatalf("Floor provenance = %s", r.Floor.Method)
	}
	if r.Floors == nil || r.Floors.Value != 6 {
		t.Fatalf("Floors = %v, ожидалось 6 (явное поле разметки)", r.Floors)
	}
	// «třída energetické náročnosti budovy: B» — класс не извлекается
	// старым шаблоном как A; после фикса — nil (LLM-слой fills B).
	if r.EnergyClass != nil {
		t.Fatalf("EnergyClass = %v, ожидалось nil (ложное «A» из «třída»)", r.EnergyClass)
	}
}

func TestDeriveC49bJednopodlažníGuard(t *testing.T) {
	// Разметка без явного поля «počet podlaží»: «typ bytu: Jednopodlažní»
	// — планировка ЮНИТА, не этажность дома: floors не извлекается.
	d := &Detail{Description: "byt v cihlovém domě\n" +
		"typ bytu: Jednopodlažní\n" +
		"užitná plocha (m2): 34", Block: map[string]string{}}
	rc := RuleConfidence{Title: 0.8, Description: 0.8}
	r := Derive(d, rc)
	if r.Floors != nil {
		t.Fatalf("Floors = %v (планировка юнита как этажность дома), ожидалось nil", r.Floors)
	}
}
