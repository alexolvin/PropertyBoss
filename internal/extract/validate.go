// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06

// validate.go — программная проверка ответа модели по реестру
// атрибутов (ТЗ v4 §4.3). Провалившее значение отбрасывается, а не
// «исправляется вручную»: догадка запрещена (ТЗ §0.3). Проверки:
//   - enum: значение из allowed_values (сравнение без учёта регистра;
//     в ответ сохраняется каноническая форма реестра — energy_class
//     хранит A–G в верхнем регистре, C49: «G» отбраковывался как «g»);
//   - int/float: число, целое для int, в диапазоне value_min..value_max.
//     Границы — данные реестра (ТЗ §0.10); NULL в реестре — граница не
//     задана, код домысливать её не вправе;
//   - bool: только true/false;
//   - пары (pairRules): первое значение не больше второго — жилая
//     площадь не больше общей (area_sqm ≤ total_area), этаж не больше
//     числа этажей дома (floor ≤ floors, C49 B2); если оба значения
//     известны (из ответа или из уже сохранённых), недостоверная пара
//     отбрасывается целиком.
//
// Поверх результата — evidenceGuards (C49 B1+B3+B4): цитата значения
// обязана быть дословно в тексте объявления (строгий контракт —
// условие владельца 2026-12-08); monthly_expenses, равный цене
// аренды, отбрасывается (вероятно, модель записала аренду как
// расходы); B4 (C49b.3) — признак дома не переносится на юнит
// (condition/panel_renovation с референтом дома при юнит-тексте).
// C49b.2: размер комнаты в цитате не записывается в ключи площади
// объекта (паттерн 28132). C49b.4: диакритика enum не значима для
// сопоставления с канонической формой реестра («osobní» → «osobni»).
//
// Confidence модели — число 0..1; сверху ограничивается max_confidence
// (ТЗ v4 §4.3: «уверенность модели, ограничена значением из конфига»).
// Ответ без confidence — без доказательной базы: значение отбрасывается.
//
// Значение сохраняется типизированным (bool/число/строка) — в
// objects.attributes JSONB; attribute_values хранит только provenance.
package extract

import (
	"fmt"
	"math"
	"strconv"
	"strings"

	"propertyboss/internal/attrules"
)

// attrSpec — атрибут реестра в виде, нужном проверке и промпту.
type attrSpec struct {
	Key      string
	DataType string // bool | enum | int | float
	Label    string // label_en из реестра — в промпт, чтобы не путать ключи
	Values   []string
	Min      *float64
	Max      *float64
}

// extractedAttr — атрибут из ответа модели: {value, confidence, quote,
// pattern}. quote/pattern — дословное доказательство (ТЗ v4 §4.3,
// гибридное извлечение): цитата из текста и кратчайшая её фраза-сигнал;
// нужны для мининга (attribute_templates). Отсутствие — значение
// записывается, но не минится (счётчик NoQuote).
type extractedAttr struct {
	Value      any      `json:"value"`
	Confidence *float64 `json:"confidence"`
	Quote      string   `json:"quote"`
	Pattern    string   `json:"pattern"`
}

// validated — прошедший проверку атрибут: типизированное значение для
// objects.attributes + уверенность для attribute_values.
type validated struct {
	Key        string
	Value      any
	Confidence float64 // min(confidence модели, max_confidence)
}

// pairRules — пары ключей реестра, где первое значение не должно
// превышать второе; недостоверная пара отбрасывается целиком.
// Площади: жилая ≤ общая. Этажи: этаж ≤ число этажей дома (C49 B2 —
// зеркало дефекта 7409: модель записала этаж как число этажей).
var pairRules = [][2]string{
	{"area_sqm", "total_area"},
	{"floor", "floors"},
}

// validateAttrs — проверяет атрибуты ответа по реестру. Возвращает
// прошедшие (типизированные значения) и число отброшенных. known —
// уже сохранённые значения объекта (attributes JSONB) для проверки
// консистентности пар (pairRules).
func validateAttrs(got map[string]*extractedAttr, specs map[string]attrSpec, maxConf float64, known map[string]any) (out []validated, dropped int) {
	for key, e := range got {
		if e == nil || e.Value == nil {
			dropped++
			continue
		}
		spec, ok := specs[key]
		if !ok {
			// Модели просят только атрибуты из реестра; чужой ключ —
			// галлюцинация. Реестр — единственный источник допустимых
			// атрибутов (ТЗ §0.10).
			dropped++
			continue
		}
		if e.Confidence == nil || *e.Confidence < 0 || *e.Confidence > 1 {
			dropped++
			continue
		}
		val, ok := normValue(e.Value, spec)
		if !ok {
			dropped++
			continue
		}
		// obytná/užitná plocha — жилая (area_sqm), не общая (total_area).
		// Модель на 23141 записала 57 m² из «obytnou plochu» как total_area.
		if key == "total_area" && quoteIsLivingArea(e.Quote+" "+e.Pattern) {
			dropped++
			continue
		}
		// C49b.2 (паттерн 28132): цитата, заявляющая размер КОМНАТЫ,
		// не записывается в ключи площади объекта — «Pokoje o velikosti
		// 10–15 m²» в объекте-посёлке есть размер комнаты, не объекта.
		if (key == "area_sqm" || key == "total_area") && quoteIsRoomArea(e.Quote+" "+e.Pattern) {
			dropped++
			continue
		}
		out = append(out, validated{
			Key:        key,
			Value:      val,
			Confidence: math.Min(*e.Confidence, maxConf),
		})
	}

	// Консистентность пар — по состоянию объекта ПОСЛЕ записи:
	// ответ плюс уже сохранённые.
	merged := make(map[string]any, len(known)+len(out))
	for k, v := range known {
		merged[k] = v
	}
	for _, v := range out {
		merged[v.Key] = v.Value
	}
	bad := map[string]bool{}
	for _, pair := range pairRules {
		a, ea := toFloat(merged[pair[0]])
		b, eb := toFloat(merged[pair[1]])
		if !ea || !eb {
			continue // не числа — проверить нечем
		}
		if a > b {
			// Пара недостоверна (первое больше второго) — оба значения
			// отбрасываем, а не «чиним».
			bad[pair[0]] = true
			bad[pair[1]] = true
		}
	}
	if len(bad) > 0 {
		kept := out[:0]
		for _, v := range out {
			if bad[v.Key] {
				dropped++
				continue
			}
			kept = append(kept, v)
		}
		out = kept
	}
	return out, dropped
}

// evidenceGuards — пост-валидация C49 (B1+B3) поверх результата
// validateAttrs. B1 (строгий контракт — условие владельца 2026-12-08):
// цитата значения обязана быть дословно в тексте объявления; сравнение
// через attrules.Normalize (тот же, что в CheckMine: регистр и кратность
// пробелов не значимы). Пустая цитата — та же отбраковка: без
// доказательства значение не записывается (дефолт-филл 0 без фразы в
// тексте умирает здесь). B3: monthly_expenses, равный цене аренды
// (в основных единицах — масштаб через money.Currency.Scale, экспонента
// из справочника currencies, не литерал), отбрасывается: на Rentals
// цена — это nájem, и совпадение «расходов» с ним почти наверняка
// запись аренды как расходов (дефект 28176). B4 (C49b.3, паттерн №3 /
// 14521): для ключей состояния юнита (condition, panel_renovation)
// цитата с референтом дома (dům/budova/objekt), тогда как текст
// объявления заявляет юнит (byt/apartmán), — признак не переносится:
// значение отбрасывается. building_material гвард не затрагивает:
// материал — атрибут дома по определению реестра.
func evidenceGuards(valid []validated, got map[string]*extractedAttr, text string, rentPrice *float64) (kept []validated, qMissing, qMismatch, rentDup, levelMismatch int) {
	normText := attrules.Normalize(text)
	kept = valid[:0]
	for _, v := range valid {
		e := got[v.Key]
		q := ""
		if e != nil {
			q = attrules.Normalize(e.Quote)
		}
		if q == "" {
			qMissing++
			continue
		}
		if !strings.Contains(normText, q) {
			qMismatch++
			continue
		}
		if rentPrice != nil && v.Key == "monthly_expenses" {
			if f, ok := toFloat(v.Value); ok && f == *rentPrice {
				rentDup++
				continue
			}
		}
		if levelKeys[v.Key] && quoteLevelMismatch(e.Quote, text) {
			levelMismatch++
			continue
		}
		kept = append(kept, v)
	}
	return kept, qMissing, qMismatch, rentDup, levelMismatch
}

// levelKeys — ключи, описывающие состояние ЮНИТА: признак дома не
// переносится на юнит (C49b.3). building_material сюда не входит:
// по реестру это материал здания.
var levelKeys = map[string]bool{
	"condition":        true,
	"panel_renovation": true,
}

// «dům»/«domů» не содержат stem «dom» (чешское ů ≠ o) — добавлен
// stem «ům»: в чешском он встречается только в словах семейства «dům».
var buildingStems = []string{"dom", "ům", "budov", "objekt", "house", "building"}
var unitStems = []string{"byt", "apartm", "apartment", "flat"}

// quoteLevelMismatch — цитата описывает здание (building-маркер есть,
// unit-маркера нет), а текст объявления заявляет юнит (unit-маркер):
// признак дома не переносится на юнит (14521).
func quoteLevelMismatch(quote, text string) bool {
	q := strings.ToLower(quote)
	t := strings.ToLower(text)
	hasBuilding := false
	for _, s := range buildingStems {
		if strings.Contains(q, s) {
			hasBuilding = true
			break
		}
	}
	if !hasBuilding {
		return false
	}
	for _, s := range unitStems {
		if strings.Contains(q, s) {
			return false
		}
	}
	for _, s := range unitStems {
		if strings.Contains(t, s) {
			return true
		}
	}
	return false
}

// roomStems — комната, размер которой заявлен в цитате; objectStems —
// референт-объект (или объектная формулировка площади). Гвард срабатывает
// только когда в цитате есть stem комнаты и нет stem объекта: размер
// комнаты — не площадь объекта (28132).
var roomStems = []string{
	"pokoj", "ložnic", "místnost", "mistnost", "kuchyn", "kuchyň",
	"obývák", "obvac", "koupeln", "room", "stanza", "habitaci", "dormitor",
}
var areaObjectStems = []string{
	"byt", "apartm", "apartment", "flat", "studio", "garsoni", "atolier",
	"obytn", "užitn", "uzitn", "celkov", "výměr", "vyměr",
}

func quoteIsRoomArea(q string) bool {
	s := strings.ToLower(q)
	hasRoom := false
	for _, stem := range roomStems {
		if strings.Contains(s, stem) {
			hasRoom = true
			break
		}
	}
	if !hasRoom {
		return false
	}
	for _, stem := range areaObjectStems {
		if strings.Contains(s, stem) {
			return false
		}
	}
	return true
}

func quoteIsLivingArea(q string) bool {
	s := strings.ToLower(q)
	living := strings.Contains(s, "obytn") || strings.Contains(s, "užitn") || strings.Contains(s, "uzitn")
	total := strings.Contains(s, "celkov") || strings.Contains(s, "total")
	return living && !total
}

// normValue — приводит значение ответа к типу реестра или сообщает,
// что проверка провалена. int → int64, float → float64, bool → bool,
// enum → каноническая строка реестра (сравнение без учёта регистра).
func normValue(v any, spec attrSpec) (any, bool) {
	switch spec.DataType {
	case "bool":
		switch t := v.(type) {
		case bool:
			return t, true
		case string:
			t = strings.ToLower(strings.TrimSpace(t))
			if t == "true" || t == "false" {
				return t == "true", true
			}
		}
		return nil, false
	case "enum":
		s, ok := v.(string)
		if !ok {
			return nil, false
		}
		s = strings.ToLower(strings.TrimSpace(s))
		fs := foldDiacritics(s)
		for _, allowed := range spec.Values {
			// Регистр значения модели не значим: сохраняется каноническая
			// форма реестра (для energy_class — A–G в верхнем регистре).
			// C49b.4: диакритика тоже не значима для сопоставления
			// («osobní» из ответа — каноническая форма «osobni» реестра;
			// EqualFold диакритику не сворачивает).
			if strings.EqualFold(s, allowed) || foldDiacritics(strings.ToLower(allowed)) == fs {
				return allowed, true
			}
		}
		return nil, false
	case "int":
		f, ok := toFloat(v)
		if !ok || f != math.Trunc(f) || !inRange(f, spec.Min, spec.Max) {
			return nil, false
		}
		return int64(f), true
	case "float":
		f, ok := toFloat(v)
		if !ok || !inRange(f, spec.Min, spec.Max) {
			return nil, false
		}
		return f, true
	}
	return nil, false
}

// foldDiacritics — орфографическая свёртка диакритики (C49b.4):
// «osobní» → «osobni». Это не догадка о значении, а нормализация
// написания: каноническая форма реестра — без диакритики.
var diacriticMap = map[rune]rune{
	'á': 'a', 'č': 'c', 'ď': 'd', 'é': 'e', 'ě': 'e', 'í': 'i',
	'ň': 'n', 'ó': 'o', 'ř': 'r', 'š': 's', 'ť': 't', 'ú': 'u',
	'ů': 'u', 'ý': 'y', 'ž': 'z',
}

func foldDiacritics(s string) string {
	return strings.Map(func(r rune) rune {
		if m, ok := diacriticMap[r]; ok {
			return m
		}
		return r
	}, s)
}

// inRange — значение в границах реестра; nil — граница не задана
// (проверка по ней не выполняется: домысливать нельзя, ТЗ §0.10).
func inRange(f float64, min, max *float64) bool {
	if min != nil && f < *min {
		return false
	}
	if max != nil && f > *max {
		return false
	}
	return true
}

// toFloat — число из ответа модели: number из unmarshal (float64/int64)
// или строка с числом. Модели иногда присылают числа в кавычках —
// принимаем, но дальше строгая проверка типа и диапазона.
func toFloat(v any) (float64, bool) {
	switch t := v.(type) {
	case float64:
		return t, true
	case int64:
		return float64(t), true
	case string:
		s, err := strconv.ParseFloat(strings.TrimSpace(t), 64)
		if err != nil {
			return 0, false
		}
		return s, true
	default:
		return 0, false
	}
}

// promptAttrs — описание запрошенных атрибутов для промпта: тип,
// допустимые значения, границы. Модель получает только реестр
// (ТЗ v4 §4.3), никаких «разумных значений» из кода.
func promptAttrs(specs []attrSpec) string {
	var b strings.Builder
	for _, s := range specs {
		fmt.Fprintf(&b, "- %s (%s)", s.Key, s.DataType)
		if s.Label != "" {
			fmt.Fprintf(&b, ": %s", s.Label)
		}
		if len(s.Values) > 0 {
			fmt.Fprintf(&b, "; allowed values: %s", strings.Join(s.Values, ", "))
		}
		if s.Min != nil {
			fmt.Fprintf(&b, "; min: %g", *s.Min)
		}
		if s.Max != nil {
			fmt.Fprintf(&b, "; max: %g", *s.Max)
		}
		b.WriteByte('\n')
	}
	return strings.TrimRight(b.String(), "\n")
}

var areaKeys = []string{"area_sqm", "total_area", "plot_area"}

func promptKnownAreas(attrs map[string]any) string {
	if len(attrs) == 0 {
		return ""
	}
	var lines []string
	for _, k := range areaKeys {
		v, ok := attrs[k]
		if !ok || v == nil {
			continue
		}
		lines = append(lines, fmt.Sprintf("- %s = %v", k, v))
	}
	if len(lines) == 0 {
		return ""
	}
	return "Already known area values (do not copy a number into a different area key unless the text names a different kind of area):\n" +
		strings.Join(lines, "\n") + "\n\n"
}

func buildUserPrompt(desc string, missing []attrSpec, known map[string]any) string {
	var b strings.Builder
	fmt.Fprintf(&b, "Listing text (original):\n\"\"\"%s\"\"\"\n\n", desc)
	b.WriteString(promptKnownAreas(known))
	fmt.Fprintf(&b, "Requested attributes (key (type); constraints from the attribute registry):\n%s\n\n", promptAttrs(missing))
	b.WriteString(`Respond with JSON: {"<key>": {"value": ..., "confidence": ..., "quote": <verbatim phrase from the listing>, "pattern": <shortest verbatim substring of quote carrying the signal>}, ...}`)
	return b.String()
}
