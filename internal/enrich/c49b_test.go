// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-10

// c49b_test.go — H12-тесты remediation C49b (вердикт C49a, флаг 5:
// 1979 seller_type=developer из подстроки «developer» внутри
// «developments»/«developerské»). Developer-маркеры сопоставляются
// с границами букв: латинские слова в чешском тексте инфлектируются
// (developments, developerské, developera) — подстрочное совпадение
// = ложный застройщик. Остальные маркеры — чешские фразы, где
// хвостовые окончания полезны (kancelář/kanceláři), подстрока
// сохраняется.
package enrich

import "testing"

func TestClassifySellerDeveloperWordBoundary(t *testing.T) {
	sr := testSellerRules()
	cases := []struct {
		name, seller, desc, want string
	}{
		{
			// 1979: «novy projekt od spolecnosti Emperor developments» +
			// «Jsme realitni kancelar» — продавец агентством НЕ помечается
			// в описании (agency — только имя), developer по подстроке
			// «developments» больше не срабатывает → NULL (заполнит LLM).
			name:   "1979: developments/developerské не developer",
			seller: "",
			desc: "Jedna se o novy projekt od spolecnosti Emperor developments - " +
				"maji za sebou jiz 16 dokoncenych projektu. " +
				"Jsme realitni kancelar pusobici v Egypte jiz vice nez 12let.",
			want: "",
		},
		{
			name:   "developer как отдельное слово",
			seller: "",
			desc:   "Prodává developer, nové výstavby",
			want:   "developer",
		},
		{
			name:   "stavební společnost — фраза работает",
			seller: "Stavební společnost XYZ",
			desc:   "",
			want:   "developer",
		},
		{
			name:   "developerské projekty — не developer",
			seller: "",
			desc:   "peclive pro vas vybirame developerske projekty",
			want:   "",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, conf := classifySeller(sr, tc.seller, tc.desc)
			if got != tc.want {
				t.Fatalf("classifySeller(%q, %q) = %q, ожидалось %q", tc.seller, tc.desc, got, tc.want)
			}
			if tc.want == "developer" && conf != sr.ConfidenceDeveloper {
				t.Fatalf("conf %v, ожидалось %v", conf, sr.ConfidenceDeveloper)
			}
		})
	}
}
