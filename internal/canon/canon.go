// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-09

// Package canon — канонические значения атрибутов листингов (C53).
//
// raw_listings неизменяем: хранит значения площадок как есть
// (bezrealitky DISP_N_KK, ulovdomov onePlusKk, realingo FLATN_KK).
// Канонизируется значение при записи в objects — единый ключ
// `disposition` с каноническими формами (спецификация C53 §4, отчёт
// TZ-R1_C49a-C52). Функции идемпотентны: каноническое значение
// отображается в себя, поэтому канон, записанный коннектором,
// проходит шаг скана без изменений.
package canon

import (
	"regexp"
	"strconv"
	"strings"
)

// Канонические значения disposition (C53 §4). 6+1/7+1/6+kk/7+kk
// добавлены к перечню спеки по факту данных стенда: bezrealitky
// выдаёт DISP_6_KK/DISP_6_1/DISP_7_KK/DISP_7_1 (замер 2026-12-09).
var dispositionCanonical = map[string]bool{
	"0+kk":      true,
	"1+kk":      true,
	"2+kk":      true,
	"3+kk":      true,
	"4+kk":      true,
	"5+kk":      true,
	"6+kk":      true,
	"7+kk":      true,
	"1+1":       true,
	"2+1":       true,
	"3+1":       true,
	"4+1":       true,
	"5+1":       true,
	"6+1":       true,
	"7+1":       true,
	"6+":        true,
	"atypická":  true,
	"neuvedeno": true,
	"ostatní":   true,
}

var wordNum = map[string]int{
	"one": 1, "two": 2, "three": 3, "four": 4,
	"five": 5, "six": 6, "seven": 7,
}

var (
	// bezrealitky: DISP_N_KK / DISP_N_1 (N = 1..7).
	reBezrealitky = regexp.MustCompile(`^disp_([1-7])_(kk|1)$`)
	// ulovdomov: onePlusKk … sevenPlusOne / …PlusKitchenette.
	reWordPlus = regexp.MustCompile(`^(one|two|three|four|five|six|seven)plus(kk|one|kitchenette)$`)
	// realingo: FLATN_KK / FLATN1 (N = 1..6).
	reFlatKK  = regexp.MustCompile(`^FLAT([1-6])_KK$`)
	reFlatOne = regexp.MustCompile(`^FLAT([1-6])1$`)
	// Текст lovec-realit / bazos-reality: «byt 2+kk», «dispozice 3+1».
	reTextDisp = regexp.MustCompile(`([1-7])\+(kk|1)\b`)
)

// Disposition — значение планировки площадки → каноническая форма.
// Незнакомое или пустое значение → "" (вызывающий ключ не пишет).
func Disposition(raw string) string {
	v := strings.TrimSpace(raw)
	if v == "" {
		return ""
	}
	if dispositionCanonical[v] {
		return v
	}
	low := strings.ToLower(v)
	if m := reBezrealitky.FindStringSubmatch(low); m != nil {
		return m[1] + suffixOf(m[2])
	}
	if m := reWordPlus.FindStringSubmatch(low); m != nil {
		return strconv.Itoa(wordNum[m[1]]) + suffixOf(m[2])
	}
	switch low {
	case "garsoniera":
		return "0+kk"
	case "undefined":
		return "neuvedeno"
	case "ostatni":
		return "ostatní"
	case "sixandmore":
		return "6+"
	case "atypical":
		return "atypická"
	}
	return ""
}

// FromCategory — категория realingo → каноническая планировка.
// HOUSE_* и OTHERS_* (кроме OTHERS_FLAT) планировки не несут → "".
func FromCategory(category string) string {
	c := strings.ToUpper(strings.TrimSpace(category))
	if m := reFlatKK.FindStringSubmatch(c); m != nil {
		return m[1] + "+kk"
	}
	if m := reFlatOne.FindStringSubmatch(c); m != nil {
		return m[1] + "+1"
	}
	switch c {
	case "FLAT6_AND_MORE":
		return "6+"
	case "OTHERS_FLAT":
		return "ostatní"
	}
	return ""
}

// FromText — планировка из текста объявления («dispozice 2+kk»,
// заголовок «byt 2+kk»): у lovec-realit и bazos-reality структурированного
// поля планировки нет. Первая встречающаяся форма.
func FromText(text string) string {
	m := reTextDisp.FindStringSubmatch(strings.ToLower(text))
	if m == nil {
		return ""
	}
	return m[1] + suffixOf(m[2])
}

func suffixOf(kind string) string {
	if kind == "kk" || kind == "kitchenette" {
		return "+kk"
	}
	return "+1"
}
