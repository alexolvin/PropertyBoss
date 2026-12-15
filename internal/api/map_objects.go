// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-15

package api

// U30 (TZ UI v5): эндпоинт карты — points/cells/areas для bbox вьюпорта
// со всеми фильтрами U27. Выгрузка всего корпуса не выполняется ни при
// каких параметрах (TZ v4 §9): dense-вьюпорты агрегируются в cells,
// area-объекты — в зоны.

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"
)

// mapPoint — объект-точка (building/street) в режиме points.
type mapPoint struct {
	ID           int64   `json:"id"`
	Lat          float64 `json:"lat"`
	Lng          float64 `json:"lng"`
	DevClass     string  `json:"dev_class"`
	HasValuation bool    `json:"has_valuation"`
	// PB-1 (пункты 6/7): цена, площадь и цена за м² — для попапа пина,
	// aria-label и вес слоя тепловой карты. NULL — у объекта нет цены/площади.
	PriceMinor *int64   `json:"price_minor"`
	Currency   *string  `json:"currency"`
	AreaSqM    *float64 `json:"area_sqm"`
	PpsmMinor  *int64   `json:"ppsm_minor"`
}

// mapObjectPoint — PB-23: per-object-ряд слоя close-zoom (z ≥ 16):
// point-пригодный объект (building/street) с ценой и точным адресом
// для object-карточки. Additive-ряд рядом с points/cells/areas —
// режимы points/cells и areas не изменены (решение владельца 10.12:
// пины — активные объявления).
type mapObjectPoint struct {
	ID         int64    `json:"id"`
	Lat        float64  `json:"lat"`
	Lng        float64  `json:"lng"`
	PriceMinor *int64   `json:"price_minor"`
	Currency   *string  `json:"currency"`
	AreaSqM    *float64 `json:"area_sqm"`
	PpsmMinor  *int64   `json:"ppsm_minor"`
	Address    *string  `json:"address"`
	// PB-62 (ось 3): наличие оценки модели — фронт рисует estimate-круг
	// violet-палитры у объекта без цены листинга (has_valuation=true,
	// price_minor=null).
	HasValuation bool `json:"has_valuation"`
}

// mapCell — агрегированная ячейка point-объектов (ST_SnapToGrid), режим cells.
type mapCell struct {
	Lat      float64 `json:"lat"`
	Lng      float64 `json:"lng"`
	Count    int64   `json:"count"`
	DevClass *string `json:"dev_class"`
	Mixed    bool    `json:"mixed"`
}

// mapArea — зональная группа area-объектов (заполняется всегда,
// независимо от режима; точками не отдаются ни при каком total).
// PB-6 (пункт 1): PpsmMinor — средняя цена за м² внутри зоны для
// ценового choropleth (additive-поле; зоны без площади/цены — null).
type mapArea struct {
	ZoneID    int64   `json:"zone_id"`
	Count     int64   `json:"count"`
	DevClass  *string `json:"dev_class"`
	Mixed     bool    `json:"mixed"`
	PpsmMinor *int64  `json:"ppsm_minor"`
}

// mapDistrict — PB-11 (пункт 1): district-агрегат — зона и метрики по
// ВСЕМ объектам зоны в bbox (любой geo_confidence): количество, класс
// большинства, цена за м² (sum price / sum area), средняя цена.
// Additive-поле рядом с areas (не заменяет его — areas считаются
// только по area-типам объектов).
type mapDistrict struct {
	ZoneID        int64   `json:"zone_id"`
	Count         int64   `json:"count"`
	DevClass      *string `json:"dev_class"`
	Mixed         bool    `json:"mixed"`
	PpsmMinor     *int64  `json:"ppsm_minor"`
	AvgPriceMinor *int64  `json:"avg_price_minor"`
	// PB-19 (пункт 1): устойчивая цена региона — winsorized-медиана
	// муниципалитетных ppsm (sum price / sum area по муниципалитету) с
	// обрезкой выбросов на p05/p95 выборки. Additive-поле рядом с
	// ppsm_minor (средневзвешенное среднее): одиночный дорогой объект
	// больше не сдвигает цену региона целиком.
	PpsmMedMinor *int64 `json:"ppsm_med_minor"`
}

// devClassCount — (класс, количество) для подсчёта большинства.
type devClassCount struct {
	DevClass string `json:"dc"`
	Count    int64  `json:"n"`
}

// devClassOf — единственный источник границ классов отклонения (доли,
// не проценты). Ключи определены Волной 3 (в ТЗ только русские имена):
// far_below ≤ −15 %, below (−15, −5), near [−5, 5], above (5, 15),
// far_above ≥ 15 %, none — отклонения нет. SQL-дубли: devClassFilter
// (фильтр U27) и mapDevCase (агрегация U30) — те же числа.
func devClassOf(d *float64) string {
	if d == nil {
		return "none"
	}
	switch {
	case *d <= -0.15:
		return "far_below"
	case *d < -0.05:
		return "below"
	case *d <= 0.05:
		return "near"
	case *d < 0.15:
		return "above"
	default:
		return "far_above"
	}
}

// mapDevCase — класс отклонения в SQL (границы — devClassOf).
const mapDevCase = `CASE
		WHEN v.price_deviation IS NULL THEN 'none'
		WHEN v.price_deviation <= -0.15 THEN 'far_below'
		WHEN v.price_deviation < -0.05 THEN 'below'
		WHEN v.price_deviation <= 0.05 THEN 'near'
		WHEN v.price_deviation < 0.15 THEN 'above'
		ELSE 'far_above'
	END`

// mapLatestValuation — последняя оценка (тот же LATERAL-джойн, что в списке).
// PB-62 (ось 3): v2.object_id — признак наличия оценки для per-object-ряда
// (has_valuation); джойн общий, добавочная колонка остальные запросы не
// затрагивает (выбирают по имени).
const mapLatestValuation = `LEFT JOIN LATERAL (
		SELECT v2.object_id, v2.model_version, v2.price_deviation FROM valuations v2
		WHERE v2.object_id = objects.id
		ORDER BY v2.computed_at DESC, v2.id DESC
		LIMIT 1
	) v ON true`

// mapBaseFrom — FROM для карты: dжойн оценки обязателен (dev_class
// фильтров U27 и агрегация ссылаются на v.*).
const mapBaseFrom = " FROM objects " + mapLatestValuation

// mapBBox — вьюпорт (градусы WGS84: lng — x, lat — y).
type mapBBox struct {
	minLng, minLat, maxLng, maxLat float64
}

func (b mapBBox) width() float64  { return b.maxLng - b.minLng }
func (b mapBBox) height() float64 { return b.maxLat - b.minLat }

func parseBBox(raw string) (mapBBox, error) {
	if raw == "" {
		return mapBBox{}, httpError(http.StatusBadRequest, "bbox: обязателен параметр minLng,minLat,maxLng,maxLat")
	}
	p := strings.Split(raw, ",")
	if len(p) != 4 {
		return mapBBox{}, httpError(http.StatusBadRequest, "bbox: формат minLng,minLat,maxLng,maxLat")
	}
	v := make([]float64, 4)
	for i, s := range p {
		f, err := strconv.ParseFloat(strings.TrimSpace(s), 64)
		if err != nil {
			return mapBBox{}, httpError(http.StatusBadRequest, "bbox: координата %d не число", i+1)
		}
		v[i] = f
	}
	b := mapBBox{v[0], v[1], v[2], v[3]}
	if b.minLng > b.maxLng || b.minLat > b.maxLat {
		return mapBBox{}, httpError(http.StatusBadRequest, "bbox: minLng > maxLng или minLat > maxLat")
	}
	if b.minLng < -180 || b.maxLng > 180 || b.minLat < -90 || b.maxLat > 90 {
		return mapBBox{}, httpError(http.StatusBadRequest, "bbox: координаты вне диапазона (lng −180..180, lat −90..90)")
	}
	return b, nil
}

func parseZoom(raw string) (int, error) {
	if raw == "" {
		return 0, httpError(http.StatusBadRequest, "zoom: обязателен целочисленный 0..22")
	}
	z, err := strconv.Atoi(raw)
	if err != nil || z < 0 || z > 22 {
		return 0, httpError(http.StatusBadRequest, "zoom: целое 0..22")
	}
	return z, nil
}

// cellSize — размер ячейки cells в градусах: 8 ячеек на ширину 256 px
// плитки → видимый фрагмент смартфона (~1.7 плитки) составляет ~13×13
// ячеек при любом zoom (решение Волны 3, обоснование — в отчёте).
func cellSize(zoom int) float64 {
	return 360.0 / math.Pow(2, float64(zoom)) / 8
}

// PB-23: per-object-ряд отдаётся только на близком зуме (тот же порог,
// что у фронтового ZONE_PIN_MIN_ZOOM — пины видимы на городском зуме);
// PB-29: порог 16 → 15 (Valuo: пины объектов появляются с z15).
// Потолок ряда — как pointsMax режима points (dense-вьюпорт не
// выгружается целиком; решение задокументировано в отчёте PB-23).
const objectPointsMinZoom = 15
const objectPointsMax = 500

// majorityDev — класс большинства; при равенстве максимумов — (nil, true):
// mixed = true, dev_class = null (контракт U30).
func majorityDev(classes []devClassCount) (*string, bool) {
	if len(classes) == 0 {
		return nil, true
	}
	best := classes[0]
	for _, c := range classes[1:] {
		if c.Count > best.Count || (c.Count == best.Count && c.DevClass < best.DevClass) {
			best = c
		}
	}
	ties := 0
	for _, c := range classes {
		if c.Count == best.Count {
			ties++
		}
	}
	if ties > 1 {
		return nil, true
	}
	dc := best.DevClass
	return &dc, false
}

// parsePointWKT — "POINT(lng lat)" → (lng, lat).
func parsePointWKT(s string) (lng, lat float64, ok bool) {
	inner := strings.TrimSuffix(strings.TrimPrefix(s, "POINT("), ")")
	p := strings.Fields(inner)
	if len(p) != 2 {
		return 0, 0, false
	}
	x, err1 := strconv.ParseFloat(p[0], 64)
	y, err2 := strconv.ParseFloat(p[1], 64)
	if err1 != nil || err2 != nil {
		return 0, 0, false
	}
	return x, y, true
}

// GET /api/objects/map?bbox=minLng,minLat,maxLng,maxLat&zoom=N — U30.
// Режим (Р4): total ≤ 500 → points (cells пуст), иначе → cells
// (points пуст). areas — всегда. Отсечка широкого bbox при низком zoom —
// 400 (значения предела/порога — решение Волны 3, в отчёте).
func (s *Server) handleMapObjects(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	for name := range r.URL.Query() {
		if !listParams[name] && name != "bbox" && name != "zoom" {
			writeErr(w, httpError(http.StatusBadRequest, "неизвестный параметр: %s", name))
			return
		}
	}

	bbox, err := parseBBox(r.URL.Query().Get("bbox"))
	if err != nil {
		writeErr(w, err)
		return
	}
	zoom, err := parseZoom(r.URL.Query().Get("zoom"))
	if err != nil {
		writeErr(w, err)
		return
	}
	maxDeg := s.Cfg.Dashboard.Map.MaxBBoxDeg
	minZ := s.Cfg.Dashboard.Map.MinZoomWide
	if (bbox.width() > maxDeg || bbox.height() > maxDeg) && zoom < minZ {
		writeErr(w, httpError(http.StatusBadRequest,
			"область слишком велика: bbox %g°×%g° при zoom %d — нужен zoom ≥ %d для bbox шире %g°",
			bbox.width(), bbox.height(), zoom, minZ, maxDeg))
		return
	}

	// Бокс через оператор && + ST_MakeEnvelope (geography) — идёт по
	// GIST-индексу objects_geom_idx (приёмка: EXPLAIN).
	var conds []string
	var args []any
	// Сфера: integer 0 (установленная сборка PostGIS 3.4.2 не имеет
	// перегрузки с boolean-сфероидом), касты — pgx шлёт параметры
	// unknown, ::geography — оператор && только geography/geography,
	// смешанного geometry/geography нет.
	conds = append(conds, "objects.geom && ST_MakeEnvelope($1::float8, $2::float8, $3::float8, $4::float8, 0)::geography")
	args = append(args, bbox.minLng, bbox.minLat, bbox.maxLng, bbox.maxLat)
	if err := listFilters(r, &conds, &args); err != nil {
		writeErr(w, err)
		return
	}
	where := " WHERE " + strings.Join(conds, " AND ")

	var total int
	if err := s.Pool.QueryRow(ctx, "SELECT count(*)"+mapBaseFrom+where, args...).Scan(&total); err != nil {
		writeErr(w, err)
		return
	}

	// PB-1 (пункт 7): KPI области — среднее/медиана/min–max цены за м² по
	// всему отфильтрованному множеству (не только по отображаемым точкам),
	// валюта — мода по множеству (при равенстве частот — любая из них).
	// Объекты без цены или площади в метрику не входят; при пустом
	// множестве агрегаты — NULL (n = 0).
	// PB-5 (пункт 2): квантили p02/p98 — «реалистичный» диапазон для
	// legend-pill: сырые min/max — выбросы единичных объектов (1 Kč/м² и
	// миллионы), шкала на них нечитаема; KPI по-прежнему показывает сырые
	// min–max (полнота данных не теряется).
	var stN int64
	var stAvg, stMedian, stMin, stMax, stP02, stP98 *int64
	var stCurrency *string
	if err := s.Pool.QueryRow(ctx,
		"SELECT count(*), round(avg(ppsm))::bigint,"+
			" round(percentile_cont(0.5) WITHIN GROUP (ORDER BY ppsm))::bigint,"+
			" round(min(ppsm))::bigint, round(max(ppsm))::bigint,"+
			" round(percentile_cont(0.02) WITHIN GROUP (ORDER BY ppsm))::bigint,"+
			" round(percentile_cont(0.98) WITHIN GROUP (ORDER BY ppsm))::bigint,"+
			" mode() WITHIN GROUP (ORDER BY currency)"+
			" FROM ( SELECT objects.current_price_minor::numeric / objects.area_sqm AS ppsm, objects.currency"+
			mapBaseFrom+where+" AND objects.current_price_minor IS NOT NULL AND objects.area_sqm > 0 ) s",
		args...).Scan(&stN, &stAvg, &stMedian, &stMin, &stMax, &stP02, &stP98, &stCurrency); err != nil {
		writeErr(w, err)
		return
	}

	points := []mapPoint{}
	cells := []mapCell{}
	areas := []mapArea{}

	pointsMax := s.Cfg.Dashboard.Map.PointsMax
	if pointsMax <= 0 {
		pointsMax = 500
	}
	if total <= pointsMax {
		rows, err := s.Pool.Query(ctx,
			"SELECT objects.id, ST_Y(objects.geom::geometry), ST_X(objects.geom::geometry), v.model_version, v.price_deviation,"+
				" objects.current_price_minor, objects.currency, objects.area_sqm,"+
				" round(objects.current_price_minor::numeric / NULLIF(objects.area_sqm, 0))::bigint"+
				mapBaseFrom+where+" AND objects.geo_confidence IN ('building', 'street') ORDER BY objects.id",
			args...)
		if err != nil {
			writeErr(w, err)
			return
		}
		defer rows.Close()
		for rows.Next() {
			var p mapPoint
			var mv *string
			var dev *float64
			if err := rows.Scan(&p.ID, &p.Lat, &p.Lng, &mv, &dev,
				&p.PriceMinor, &p.Currency, &p.AreaSqM, &p.PpsmMinor); err != nil {
				writeErr(w, err)
				return
			}
			p.DevClass = devClassOf(dev)
			p.HasValuation = mv != nil
			points = append(points, p)
		}
		if err := rows.Err(); err != nil {
			writeErr(w, err)
			return
		}
	} else {
		cellArgs := append(append([]any{}, args...), cellSize(zoom))
		rows, err := s.Pool.Query(ctx,
			"SELECT ST_AsText(g), sum(n), json_agg(json_build_object('dc', dc, 'n', n))"+
				" FROM ( SELECT ST_SnapToGrid(objects.geom::geometry, $"+strconv.Itoa(len(cellArgs))+") AS g, "+mapDevCase+
				" AS dc, count(*) AS n"+mapBaseFrom+
				where+" AND objects.geo_confidence IN ('building', 'street') GROUP BY 1, 2 ) s GROUP BY g",
			cellArgs...)
		if err != nil {
			writeErr(w, err)
			return
		}
		defer rows.Close()
		for rows.Next() {
			var gText string
			var n int64
			var classesJSON []byte
			if err := rows.Scan(&gText, &n, &classesJSON); err != nil {
				writeErr(w, err)
				return
			}
			var classes []devClassCount
			if err := json.Unmarshal(classesJSON, &classes); err != nil {
				writeErr(w, fmt.Errorf("map: cells: %w", err))
				return
			}
			lng, lat, ok := parsePointWKT(gText)
			if !ok {
				writeErr(w, fmt.Errorf("map: cells: не распознан WKT %q", gText))
				return
			}
			dc, mixed := majorityDev(classes)
			cells = append(cells, mapCell{Lat: lat, Lng: lng, Count: n, DevClass: dc, Mixed: mixed})
		}
		if err := rows.Err(); err != nil {
			writeErr(w, err)
			return
		}
	}

	// areas — всегда: area-объекты (ниже уровня «улица») по зонам.
	// Объект area без zone_id в группы не входит (некем группировать —
	// решение Волны 3, в отчёте).
	rows, err := s.Pool.Query(ctx,
		"SELECT objects.zone_id, "+mapDevCase+" AS dc, count(*)"+
			mapBaseFrom+
			where+" AND objects.geo_confidence IN ('municipality', 'postcode', 'zone') AND objects.zone_id IS NOT NULL"+
			" GROUP BY objects.zone_id, 2 ORDER BY objects.zone_id",
		args...)
	if err != nil {
		writeErr(w, err)
		return
	}
	defer rows.Close()
	byZone := map[int64][]devClassCount{}
	var zoneOrder []int64
	for rows.Next() {
		var zoneID int64
		var dc string
		var n int64
		if err := rows.Scan(&zoneID, &dc, &n); err != nil {
			writeErr(w, err)
			return
		}
		if _, ok := byZone[zoneID]; !ok {
			zoneOrder = append(zoneOrder, zoneID)
		}
		byZone[zoneID] = append(byZone[zoneID], devClassCount{DevClass: dc, Count: n})
	}
	if err := rows.Err(); err != nil {
		writeErr(w, err)
		return
	}
	for _, z := range zoneOrder {
		cls := byZone[z]
		var sum int64
		for _, c := range cls {
			sum += c.Count
		}
		dc, mixed := majorityDev(cls)
		areas = append(areas, mapArea{ZoneID: z, Count: sum, DevClass: dc, Mixed: mixed})
	}

	// PB-6 (пункт 1): цена за м² по зонам для ценового choropleth —
	// тот же набор фильтров и тех же area-объектов, что и у areas.
	// Зона без объектов с площадью > 0 остаётся с null (нейтральная
	// заливка на карте).
	ppsmByZone := map[int64]*int64{}
	rowsP, err := s.Pool.Query(ctx,
		"SELECT objects.zone_id, "+
			"(sum(objects.current_price_minor) FILTER (WHERE objects.area_sqm > 0)"+
			" / NULLIF(sum(objects.area_sqm) FILTER (WHERE objects.area_sqm > 0), 0))::bigint"+
			mapBaseFrom+
			where+" AND objects.geo_confidence IN ('municipality', 'postcode', 'zone') AND objects.zone_id IS NOT NULL"+
			" GROUP BY objects.zone_id",
		args...)
	if err != nil {
		writeErr(w, err)
		return
	}
	defer rowsP.Close()
	for rowsP.Next() {
		var zoneID int64
		var ppsm *int64
		if err := rowsP.Scan(&zoneID, &ppsm); err != nil {
			writeErr(w, err)
			return
		}
		ppsmByZone[zoneID] = ppsm
	}
	if err := rowsP.Err(); err != nil {
		writeErr(w, err)
		return
	}
	for i := range areas {
		areas[i].PpsmMinor = ppsmByZone[areas[i].ZoneID]
	}

	// PB-11 (пункт 1): district-level агрегаты для choropleth — зоны
	// (районы) по ВСЕМ отфильтрованным объектам bbox (любой
	// geo_confidence), а не только по area-типам (areas сохранены
	// как есть — additive-only). Новая таблица/представление не
	// нужны: полигоны уже в zones.geom, агрегаты считаются на лету
	// тем же паттерном, что и ppsm по зонам (evidence в отчёте PB-11).
	rowsD, err := s.Pool.Query(ctx,
		"SELECT objects.zone_id, "+mapDevCase+" AS dc, count(*)"+
			mapBaseFrom+
			where+" AND objects.zone_id IS NOT NULL"+
			" GROUP BY objects.zone_id, 2 ORDER BY objects.zone_id",
		args...)
	if err != nil {
		writeErr(w, err)
		return
	}
	defer rowsD.Close()
	dByZone := map[int64][]devClassCount{}
	var dOrder []int64
	for rowsD.Next() {
		var zoneID int64
		var dc string
		var n int64
		if err := rowsD.Scan(&zoneID, &dc, &n); err != nil {
			writeErr(w, err)
			return
		}
		if _, ok := dByZone[zoneID]; !ok {
			dOrder = append(dOrder, zoneID)
		}
		dByZone[zoneID] = append(dByZone[zoneID], devClassCount{DevClass: dc, Count: n})
	}
	if err := rowsD.Err(); err != nil {
		writeErr(w, err)
		return
	}
	districts := []mapDistrict{}
	for _, z := range dOrder {
		cls := dByZone[z]
		var sum int64
		for _, c := range cls {
			sum += c.Count
		}
		dc, mixed := majorityDev(cls)
		districts = append(districts, mapDistrict{ZoneID: z, Count: sum, DevClass: dc, Mixed: mixed})
	}

	// PB-11 (пункт 1): цена за м² (sum price / sum area) и средняя
	// цена района — тот же набор фильтров и тех же объектов.
	ppsmDByZone := map[int64]*int64{}
	avgByZone := map[int64]*int64{}
	rowsDP, err := s.Pool.Query(ctx,
		"SELECT objects.zone_id,"+
			"(sum(objects.current_price_minor) FILTER (WHERE objects.area_sqm > 0)"+
			" / NULLIF(sum(objects.area_sqm) FILTER (WHERE objects.area_sqm > 0), 0))::bigint,"+
			"(round(avg(objects.current_price_minor) FILTER (WHERE objects.current_price_minor IS NOT NULL)))::bigint"+
			mapBaseFrom+
			where+" AND objects.zone_id IS NOT NULL"+
			" GROUP BY objects.zone_id",
		args...)
	if err != nil {
		writeErr(w, err)
		return
	}
	defer rowsDP.Close()
	for rowsDP.Next() {
		var zoneID int64
		var ppsm, avg *int64
		if err := rowsDP.Scan(&zoneID, &ppsm, &avg); err != nil {
			writeErr(w, err)
			return
		}
		ppsmDByZone[zoneID] = ppsm
		avgByZone[zoneID] = avg
	}
	if err := rowsDP.Err(); err != nil {
		writeErr(w, err)
		return
	}
	for i := range districts {
		districts[i].PpsmMinor = ppsmDByZone[districts[i].ZoneID]
		districts[i].AvgPriceMinor = avgByZone[districts[i].ZoneID]
	}

	// PB-15 (пункт 2): полное покрытие муниципалитетов — additive-ряд
	// districts_all: ВСЕ municipality-зоны ЧР (country='CZ',
	// level='municipality', geom не NULL), включая зоны без объектов
	// (count=0) — фронт красит их самым светлым tint-ом рампы, белые
	// «дырки» на карте закрыты (zones: все 13090 CZ-муниципалитетов с
	// geom — evidence в отчёте PB-15). Ряд districts сохранён как есть
	// (additive-only); зоны вне ЧР не входят — у них голый basemap.
	dByZoneID := make(map[int64]mapDistrict, len(districts))
	for _, d := range districts {
		dByZoneID[d.ZoneID] = d
	}
	rowsAll, err := s.Pool.Query(ctx,
		"SELECT z.id FROM zones z WHERE z.country = 'CZ' AND z.level = 'municipality'"+
			" AND z.geom IS NOT NULL ORDER BY z.id")
	if err != nil {
		writeErr(w, err)
		return
	}
	defer rowsAll.Close()
	districtsAll := []mapDistrict{}
	for rowsAll.Next() {
		var zoneID int64
		if err := rowsAll.Scan(&zoneID); err != nil {
			writeErr(w, err)
			return
		}
		if d, ok := dByZoneID[zoneID]; ok {
			districtsAll = append(districtsAll, d)
			continue
		}
		districtsAll = append(districtsAll, mapDistrict{ZoneID: zoneID})
	}
	if err := rowsAll.Err(); err != nil {
		writeErr(w, err)
		return
	}

	// PB-12 (пункт 1): region-level агрегаты — choropleth крупным
	// уровнем (Valuo: smooth district shading вместо мелкой мозаики
	// муниципалитетов). Объекты привязаны к municipality-зонам
	// (objects.zone_id); агрегат считается по РОДИТЕЛЮ-региону через
	// zones.parent_id (иерархия region → municipality, 0004). Новый ряд
	// regions РЯДОМ с districts/areas (additive; тип mapDistrict —
	// zone_id здесь = id региона). Evidence по уровню — в отчёте PB-12:
	// municipality 20 991 зон (14 CZ-регионов над ними).
	mapRegionFrom := mapBaseFrom +
		" JOIN zones z ON objects.zone_id = z.id" +
		" JOIN zones rp ON z.parent_id = rp.id"
	rowsR, err := s.Pool.Query(ctx,
		"SELECT z.parent_id, "+mapDevCase+" AS dc, count(*)"+
			mapRegionFrom+
			where+" AND objects.zone_id IS NOT NULL AND rp.level = 'region'"+
			" GROUP BY z.parent_id, 2 ORDER BY z.parent_id",
		args...)
	if err != nil {
		writeErr(w, err)
		return
	}
	defer rowsR.Close()
	rByZone := map[int64][]devClassCount{}
	var rOrder []int64
	for rowsR.Next() {
		var zoneID int64
		var dc string
		var n int64
		if err := rowsR.Scan(&zoneID, &dc, &n); err != nil {
			writeErr(w, err)
			return
		}
		if _, ok := rByZone[zoneID]; !ok {
			rOrder = append(rOrder, zoneID)
		}
		rByZone[zoneID] = append(rByZone[zoneID], devClassCount{DevClass: dc, Count: n})
	}
	if err := rowsR.Err(); err != nil {
		writeErr(w, err)
		return
	}
	regions := []mapDistrict{}
	for _, z := range rOrder {
		cls := rByZone[z]
		var sum int64
		for _, c := range cls {
			sum += c.Count
		}
		dc, mixed := majorityDev(cls)
		regions = append(regions, mapDistrict{ZoneID: z, Count: sum, DevClass: dc, Mixed: mixed})
	}

	// PB-12 (пункт 1): цена за м² (sum price / sum area) и средняя цена
	// региона — тот же набор фильтров и тех же объектов.
	ppsmRByZone := map[int64]*int64{}
	avgRByZone := map[int64]*int64{}
	rowsRP, err := s.Pool.Query(ctx,
		"SELECT z.parent_id,"+
			"(sum(objects.current_price_minor) FILTER (WHERE objects.area_sqm > 0)"+
			" / NULLIF(sum(objects.area_sqm) FILTER (WHERE objects.area_sqm > 0), 0))::bigint,"+
			"(round(avg(objects.current_price_minor) FILTER (WHERE objects.current_price_minor IS NOT NULL)))::bigint"+
			mapRegionFrom+
			where+" AND objects.zone_id IS NOT NULL AND rp.level = 'region'"+
			" GROUP BY z.parent_id",
		args...)
	if err != nil {
		writeErr(w, err)
		return
	}
	defer rowsRP.Close()
	for rowsRP.Next() {
		var zoneID int64
		var ppsm, avg *int64
		if err := rowsRP.Scan(&zoneID, &ppsm, &avg); err != nil {
			writeErr(w, err)
			return
		}
		ppsmRByZone[zoneID] = ppsm
		avgRByZone[zoneID] = avg
	}
	if err := rowsRP.Err(); err != nil {
		writeErr(w, err)
		return
	}

	// PB-19 (пункт 1): устойчивый агрегат региона — медиана
	// winsorized муниципалитетных ppsm. Средневзвешенное среднее
	// ppsm_minor чувствительно к одиночным дорогим объектам (PB-18:
	// vision видел 146 и 199 667 Kč/m² в легенде — шум одной
	// недвижимости); медиана с обрезкой выбросов на p05/p95 по всей
	// выборке устойчива. Тот же набор фильтров и тех же объектов
	// (mapRegionFrom + where), что и у ppsm_minor.
	medRByZone := map[int64]*int64{}
	rowsRM, err := s.Pool.Query(ctx,
		"WITH muni AS ("+
			"SELECT z.parent_id AS region_id, z.id AS muni_id,"+
			"(sum(objects.current_price_minor) FILTER (WHERE objects.area_sqm > 0)"+
			" / NULLIF(sum(objects.area_sqm) FILTER (WHERE objects.area_sqm > 0), 0))::float8 AS ppsm"+
			mapRegionFrom+
			where+" AND objects.zone_id IS NOT NULL AND rp.level = 'region'"+
			" GROUP BY z.parent_id, z.id"+
			"), clipped AS ("+
			"SELECT m.region_id,"+
			" CASE WHEN m.ppsm < b.lo THEN b.lo WHEN m.ppsm > b.hi THEN b.hi"+
			" ELSE m.ppsm END AS ppsm_c"+
			" FROM muni m CROSS JOIN ("+
			" SELECT percentile_cont(0.05) WITHIN GROUP (ORDER BY ppsm) AS lo,"+
			"  percentile_cont(0.95) WITHIN GROUP (ORDER BY ppsm) AS hi"+
			" FROM muni WHERE ppsm IS NOT NULL AND ppsm > 0"+
			" ) b"+
			" WHERE m.ppsm IS NOT NULL AND m.ppsm > 0"+
			")"+
			" SELECT region_id, percentile_cont(0.5) WITHIN GROUP (ORDER BY ppsm_c)::bigint"+
			" FROM clipped GROUP BY region_id",
		args...)
	if err != nil {
		writeErr(w, err)
		return
	}
	defer rowsRM.Close()
	for rowsRM.Next() {
		var zoneID int64
		var med *int64
		if err := rowsRM.Scan(&zoneID, &med); err != nil {
			writeErr(w, err)
			return
		}
		medRByZone[zoneID] = med
	}
	if err := rowsRM.Err(); err != nil {
		writeErr(w, err)
		return
	}
	for i := range regions {
		regions[i].PpsmMinor = ppsmRByZone[regions[i].ZoneID]
		regions[i].AvgPriceMinor = avgRByZone[regions[i].ZoneID]
		regions[i].PpsmMedMinor = medRByZone[regions[i].ZoneID]
	}

	// PB-18 (пункт 1): региональное ПОКРЫТИЕ — additive-ряд regions_all:
	// ВСЕ CZ region-зоны с geom (level='region', country='CZ'), включая
	// регионы без объектов под текущим фильтром — региональный
	// choropleth на зуме страны без белых «дырок» (паттерн districts_all
	// из PB-15, пункт 2). Значения (count/ppsm_minor) фронт мёржит из
	// ряда regions по zone_id; здесь — только ids.
	rowsRA, err := s.Pool.Query(ctx,
		"SELECT z.id FROM zones z WHERE z.country = 'CZ' AND z.level = 'region'"+
			" AND z.geom IS NOT NULL ORDER BY z.id")
	if err != nil {
		writeErr(w, err)
		return
	}
	defer rowsRA.Close()
	regionsAll := []mapDistrict{}
	for rowsRA.Next() {
		var zoneID int64
		if err := rowsRA.Scan(&zoneID); err != nil {
			writeErr(w, err)
			return
		}
		regionsAll = append(regionsAll, mapDistrict{ZoneID: zoneID})
	}
	if err := rowsRA.Err(); err != nil {
		writeErr(w, err)
		return
	}

	// PB-23 (пункт 3): per-object-ряд слоя close-zoom — point-пригодные
	// объекты (building/street) с ценой и площадью под текущим фильтром
	// при zoom ≥ 16; только активные (решение владельца 10.12: delisted
	// не пилим). Additive-ряд рядом с points/cells/areas — режимы не
	// тронуты; потолок objectPointsMax, как у points-режима.
	// PB-62 (ось 3): к priced-множеству добавляется estimate-класс —
	// объект без цены листинга, но с оценкой модели (has_valuation):
	// фронт рисует его violet-кругом; цена/фильтры — как у priced-ветки
	// (фильтр цены объект без цены не проходит).
	objectPoints := []mapObjectPoint{}
	if zoom >= objectPointsMinZoom {
		opArgs := append(append([]any{}, args...), objectPointsMax)
		rowsOP, err := s.Pool.Query(ctx,
			"SELECT objects.id, ST_Y(objects.geom::geometry), ST_X(objects.geom::geometry),"+
				" objects.current_price_minor, objects.currency, objects.area_sqm,"+
				" round(objects.current_price_minor::numeric / NULLIF(objects.area_sqm, 0))::bigint,"+
				" objects.address,"+
				" v.object_id IS NOT NULL"+
				mapBaseFrom+where+
				" AND objects.geo_confidence IN ('building', 'street')"+
				" AND objects.status = 'active'"+
				" AND objects.area_sqm > 0"+
				" AND (objects.current_price_minor IS NOT NULL OR v.object_id IS NOT NULL)"+
				" ORDER BY objects.id LIMIT $"+strconv.Itoa(len(opArgs)),
			opArgs...)
		if err != nil {
			writeErr(w, err)
			return
		}
		defer rowsOP.Close()
		for rowsOP.Next() {
			var p mapObjectPoint
			if err := rowsOP.Scan(&p.ID, &p.Lat, &p.Lng,
				&p.PriceMinor, &p.Currency, &p.AreaSqM, &p.PpsmMinor, &p.Address,
				&p.HasValuation); err != nil {
				writeErr(w, err)
				return
			}
			objectPoints = append(objectPoints, p)
		}
		if err := rowsOP.Err(); err != nil {
			writeErr(w, err)
			return
		}
	}

	// PB-62 (ось 2): grey-ряд filtered_points — объекты в bbox, достаточные
	// для пина (building/street, active, цена, площадь), но НЕ проходящие
	// активные фильтры: раньше скрывались молча, теперь рисуются серым
	// кругом с тултипом «Neodpovídá filtru» (консистентно с pin-палитрой
	// PB-39/40). Зеркало object_points: тот же bbox, фильтры инвертированы;
	// estimate-класс (без цены) сюда не входит — он виден violet-кругом.
	// Без фильтров ряд пуст (всему множеству соответствует). Потолок и
	// zoom-порог — как у object_points.
	//
	// Нюанс трёхзначной логики: условие с NULL-атрибутом (например
	// rooms/condition у объекта не заполнены) даёт NULL — объект не
	// проходит ни фильтры, ни их инверсию и в ряда не попадает (в обоих
	// рядах); задокументировано в отчёте PB-62.
	filteredPoints := []mapObjectPoint{}
	if zoom >= objectPointsMinZoom {
		// Фильтры без bbox — отдельный проход listFilters (bbox уже
		// разобран; дублирующий bbox-конд listFilters инверсию бы сломал).
		u := r.URL.Query()
		u.Del("bbox")
		r.URL.RawQuery = u.Encode()
		var fConds []string
		var fArgs []any
		if err := listFilters(r, &fConds, &fArgs); err != nil {
			writeErr(w, err)
			return
		}
		if len(fConds) > 0 {
			// fConds пронумерованы от fArgs — в cArgs fArgs идут первыми,
			// позиции не сдвигаются; bbox и LIMIT — следом.
			cArgs := append(append([]any{}, fArgs...),
				bbox.minLng, bbox.minLat, bbox.maxLng, bbox.maxLat, objectPointsMax)
			nB := len(fArgs)
			notFilters := " AND NOT (" + strings.Join(fConds, " AND ") + ")"
			rowsFP, err := s.Pool.Query(ctx,
				"SELECT objects.id, ST_Y(objects.geom::geometry), ST_X(objects.geom::geometry),"+
					" objects.current_price_minor, objects.currency, objects.area_sqm,"+
					" round(objects.current_price_minor::numeric / NULLIF(objects.area_sqm, 0))::bigint,"+
					" objects.address,"+
					" v.object_id IS NOT NULL"+
					mapBaseFrom+
					" WHERE objects.geom && ST_MakeEnvelope($"+strconv.Itoa(nB+1)+"::float8, $"+strconv.Itoa(nB+2)+"::float8, $"+strconv.Itoa(nB+3)+"::float8, $"+strconv.Itoa(nB+4)+"::float8, 0)::geography"+
					" AND objects.geo_confidence IN ('building', 'street')"+
					" AND objects.status = 'active'"+
					" AND objects.current_price_minor IS NOT NULL AND objects.area_sqm > 0"+
					notFilters+
					" ORDER BY objects.id LIMIT $"+strconv.Itoa(len(cArgs)),
				cArgs...)
			if err != nil {
				writeErr(w, err)
				return
			}
			defer rowsFP.Close()
			for rowsFP.Next() {
				var p mapObjectPoint
				if err := rowsFP.Scan(&p.ID, &p.Lat, &p.Lng,
					&p.PriceMinor, &p.Currency, &p.AreaSqM, &p.PpsmMinor, &p.Address,
					&p.HasValuation); err != nil {
					writeErr(w, err)
					return
				}
				filteredPoints = append(filteredPoints, p)
			}
			if err := rowsFP.Err(); err != nil {
				writeErr(w, err)
				return
			}
		}
	}

	mode := "points"
	if total > 500 {
		mode = "cells"
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"mode":   mode,
		"total":  total,
		"points": points,
		"cells":  cells,
		"areas":  areas,
		// PB-11 (пункт 1): district-level агрегаты (choropleth
		// по районам; additive-поле).
		"districts": districts,
		// PB-15 (пункт 2): все CZ-муниципалитеты (additive-ряд),
		// включая count=0 — choropleth-покрытие без «дырок».
		"districts_all": districtsAll,
		// PB-12 (пункт 1): region-level агрегаты — choropleth
		// крупным уровнем (additive-поле; zone_id = id региона).
		"regions": regions,
		// PB-18 (пункт 1): все CZ-регионы с geom (additive-поле;
		// ids для региональной геометрии, значения — из regions).
		"regions_all": regionsAll,
		// PB-23 (пункт 3): per-object-ряд close-zoom (additive-поле;
		// пуст при zoom < 16 — фронт не рисует объектные пины).
		"object_points": objectPoints,
		// PB-62 (ось 2): grey-ряд — объекты в bbox без прохождения
		// активных фильтров (additive-поле; пуст без фильтров и при
		// zoom < 15 — фронт не рисует grey-пины).
		"filtered_points": filteredPoints,
		"ppsm_stats": map[string]any{
			"n":              stN,
			"avg_minor":      stAvg,
			"median_minor":   stMedian,
			"min_minor":      stMin,
			"max_minor":      stMax,
			"ppsm_p02_minor": stP02,
			"ppsm_p98_minor": stP98,
			"currency":       stCurrency,
		},
	})
}

// mapStatsParams — PB-30: whitelist nationwide-эндпоинта статистики:
// фильтры списка без viewport/пагинационных параметров (bbox/zoom для
// nationwide-статистики бессмысленны, page/per_page/sort — для агрегата;
// U27: неизвестный параметр — 400, молчаливое игнорирование — дефект).
var mapStatsParams = func() map[string]bool {
	m := make(map[string]bool, len(listParams))
	for k := range listParams {
		switch k {
		case "bbox", "zoom", "page", "per_page", "sort":
		default:
			m[k] = true
		}
	}
	return m
}()

// GET /api/objects/map/stats?<фильтры> — PB-30: nationwide-endpoint'ы
// legend-pill (квантили p02/p98 по всему отфильтрованному множеству,
// без bbox). Паритет с Valuo: их pill питается статичным nationwide-
// эндпоинтом (api/gis/regions, prices.min/max) — стабилен при пан/зуме;
// PB-шный был viewport-bbox-сквопнут (на городском зуме n=0 → pill
// скрывалась). Фильтры — те же listFilters, что у карты (включая q);
// форма ответа — подмножество ppsm_stats (n + квантили + валюта).
func (s *Server) handleMapPriceStats(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	for name := range r.URL.Query() {
		if !mapStatsParams[name] {
			writeErr(w, httpError(http.StatusBadRequest, "неизвестный параметр: %s", name))
			return
		}
	}
	// Базовое условие метрики (цена+площадь) — как у подзапроса ppsm_stats
	// карты; без него WHERE пуст и конъюнкция «AND …» повисает.
	conds := []string{"objects.current_price_minor IS NOT NULL AND objects.area_sqm > 0"}
	var args []any
	if err := listFilters(r, &conds, &args); err != nil {
		writeErr(w, err)
		return
	}
	where := " WHERE " + strings.Join(conds, " AND ")

	// Тот же ppsm-подзапрос, что у ppsm_stats /api/objects/map, но без
	// условия viewport: квантили по всему отфильтрованному множеству.
	// На пустом множестве — NULL (ТЗ §0.4: недостаток данных фиксируется,
	// а не заполняется).
	var n int64
	var p02, p98 *int64
	var currency *string
	if err := s.Pool.QueryRow(ctx,
		"SELECT count(*),"+
			" round(percentile_cont(0.02) WITHIN GROUP (ORDER BY ppsm))::bigint,"+
			" round(percentile_cont(0.98) WITHIN GROUP (ORDER BY ppsm))::bigint,"+
			" mode() WITHIN GROUP (ORDER BY currency)"+
			" FROM ( SELECT objects.current_price_minor::numeric / objects.area_sqm AS ppsm, objects.currency"+
			mapBaseFrom+where+" ) s",
		args...).Scan(&n, &p02, &p98, &currency); err != nil {
		writeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"n":         n,
		"p02_minor": p02,
		"p98_minor": p98,
		"currency":  currency,
	})
}
