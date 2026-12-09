// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-09

package canon

import "testing"

// Значения площадок из замера стенда 2026-12-09 (top unmapped/legacy)
// плюс граничные: неизвестный код, пустая строка, регистр.
func TestDisposition(t *testing.T) {
	cases := map[string]string{
		// bezrealitky.
		"DISP_1_KK":  "1+kk",
		"DISP_2_KK":  "2+kk",
		"DISP_7_1":   "7+1",
		"DISP_1_1":   "1+1",
		"DISP_6_KK":  "6+kk",
		"GARSONIERA": "0+kk",
		"UNDEFINED":  "neuvedeno",
		"OSTATNI":    "ostatní",
		// ulovdomov.
		"onePlusKk":    "1+kk",
		"twoPlusKk":    "2+kk",
		"fivePlusKk":   "5+kk",
		"onePlusOne":   "1+1",
		"threePlusOne": "3+1",
		"fivePlusOne":  "5+1",
		"sixAndMore":   "6+",
		"atypical":     "atypická",
		// Регистр площадки не важен.
		"disp_3_kk": "3+kk",
		"TWoplusKK": "2+kk",
		// Незнакомое и пустое — ключ не пишется.
		"":               "",
		"sevenPlusRooms": "",
		"garbage":        "",
	}
	for raw, want := range cases {
		if got := Disposition(raw); got != want {
			t.Errorf("Disposition(%q) = %q, ждали %q", raw, got, want)
		}
	}
}

// Идемпотентность: канон → себя (значение, записанное коннектором,
// проходит шаг скана без изменений).
func TestDispositionIdempotent(t *testing.T) {
	for _, v := range []string{
		"0+kk", "1+kk", "2+kk", "6+kk", "7+kk",
		"1+1", "5+1", "6+1", "7+1", "6+",
		"atypická", "neuvedeno", "ostatní",
	} {
		if got := Disposition(v); got != v {
			t.Errorf("Disposition(%q) = %q — канон не идемпотентен", v, got)
		}
	}
}

func TestFromCategory(t *testing.T) {
	cases := map[string]string{
		"FLAT1_KK":       "1+kk",
		"FLAT2_KK":       "2+kk",
		"FLAT5_KK":       "5+kk",
		"FLAT6_KK":       "6+kk",
		"FLAT11":         "1+1",
		"FLAT21":         "2+1",
		"FLAT51":         "5+1",
		"FLAT6_AND_MORE": "6+",
		"OTHERS_FLAT":    "ostatní",
		// Дома и не-квартиры планировки не несут.
		"HOUSE_FAMILY":    "",
		"HOUSE_APARTMENT": "",
		"OTHERS_HUT":      "",
		"":                "",
	}
	for cat, want := range cases {
		if got := FromCategory(cat); got != want {
			t.Errorf("FromCategory(%q) = %q, ждали %q", cat, got, want)
		}
	}
}

func TestFromText(t *testing.T) {
	cases := map[string]string{
		"Prodej bytu 2+kk v centru Brna":        "2+kk",
		"dispozice 3+1, kompletní rekonstrukce": "3+1",
		"BYT 2+KK+ZAHRÁDKA":                     "2+kk",
		"Pronájem 1+kk, 28 m²":                  "1+kk",
		"5+100 m²":                              "",
		"Bez dispozice":                         "",
		"":                                      "",
	}
	for text, want := range cases {
		if got := FromText(text); got != want {
			t.Errorf("FromText(%q) = %q, ждали %q", text, got, want)
		}
	}
}
