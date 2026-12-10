// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-10

// c49c_test.go — H12-тесты remediation C49c (вердикт гейта 100×2,
// .a/reports/c49c/verify_adjudication_c49c.md; решение владельца 10.12:
// remediation + re-gate). Пининг трёх правил приоритета в systemPrompt
// (класс (б) гейта — 3 пары: 14866 energy_class, 133049 disposition,
// 138905 monthly_expenses; все значения stated в тексте, расхождения —
// интерпретационные, корень — отсутствие конвенции в промпте):
//   - energy_class: буква класса приоритетнее дескриптора
//     (14866: «C - Úsporná» → run1=usporne, run2=c);
//   - disposition: явная каноническая форма приоритетнее atypická
//     (133049: «dispozici 5+KK+šatna + technická místnost»);
//   - monthly_expenses: размеченный итог приоритетнее цифр блока
//     «Poznámka k ceně» (138905: 13.000 в теле vs 1.800 в блоке фида).
package extract

import (
	"strings"
	"testing"
)

func TestSystemPromptC49c(t *testing.T) {
	for _, want := range []string{
		"«C - Úsporná» → \"C\"",
		"Output usporne/nesporne only when the descriptor stands alone",
		"atypická only when the layout maps to no canonical enum value",
		"«Poznámka k ceně» block are structured-feed artifacts",
	} {
		if !strings.Contains(systemPrompt, want) {
			t.Fatalf("systemPrompt без %q", want)
		}
	}
}
