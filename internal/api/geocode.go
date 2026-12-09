// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-08

// geocode.go — автодополнение адреса для карты (PB-1, пункт 1).
// Nominatim через существующий geocode.Client (лимит запросов держит
// клиент — политика провайдера, не выше 1 запрос/с).

package api

import (
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
)

// iso2RE — ISO 3166-1 alpha-2 (страна для countrycodes Nominatim).
var iso2RE = regexp.MustCompile(`^[A-Za-z]{2}$`)

// GET /api/geocode?q=…&country=CZ&limit=5 — подсказки адреса.
// q: минимум 2 символа (как q списка — GIN-порог тот же), максимум 100.
// Ошибки Nominatim — 502 с текстом провайдера; клиент не настроен — 503.
func (s *Server) handleGeocode(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if utf8.RuneCountInString(q) < 2 {
		writeErr(w, httpError(http.StatusBadRequest, "q: минимум 2 символа"))
		return
	}
	if utf8.RuneCountInString(q) > 100 {
		writeErr(w, httpError(http.StatusBadRequest, "q: максимум 100 символов"))
		return
	}
	country := r.URL.Query().Get("country")
	if country != "" && !iso2RE.MatchString(country) {
		writeErr(w, httpError(http.StatusBadRequest, "country: ISO 3166-1 alpha-2 (например CZ)"))
		return
	}
	limit := 5
	if v := r.URL.Query().Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 10 {
			writeErr(w, httpError(http.StatusBadRequest, "limit: целое 1..10"))
			return
		}
		limit = n
	}
	if s.Geo == nil {
		writeErr(w, httpError(http.StatusServiceUnavailable, "геокодинг не настроен (конфиг: geocode)"))
		return
	}
	res, err := s.Geo.Search(r.Context(), q, country, limit)
	if err != nil {
		writeErr(w, httpError(http.StatusBadGateway, "геокодинг: %v", err))
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"results": res})
}
