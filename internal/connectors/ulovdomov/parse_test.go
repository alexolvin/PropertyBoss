// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06

package ulovdomov

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"testing"
)

const fixtureSHA = "af32148350d60c5e6ef049c626da1f3825e8c0932bc56f340d416c2728b85de5"

func TestParseFindRentFixture(t *testing.T) {
	b, err := os.ReadFile(filepath.Join("testdata", "find_rent.json"))
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(b)
	if hex.EncodeToString(sum[:]) != fixtureSHA {
		t.Fatalf("sha256 %s ≠ %s", hex.EncodeToString(sum[:]), fixtureSHA)
	}
	r, err := parseFind(b)
	if err != nil {
		t.Fatal(err)
	}
	ls := listingsFrom(r)
	if len(ls) != 2 {
		t.Fatalf("n=%d", len(ls))
	}
	if ls[0].ExternalID == "" || ls[0].URL == "" || ls[0].PriceMinor == nil || ls[0].AreaSqM == nil {
		t.Fatalf("%+v", ls[0])
	}
	if *ls[0].PriceMinor != 19900*100 {
		t.Fatalf("price minor %d", *ls[0].PriceMinor)
	}
	if ls[0].Rooms == nil || *ls[0].Rooms != 3 {
		t.Fatalf("ls[0].Rooms=%v, want 3", ls[0].Rooms)
	}
	if ls[1].Rooms == nil || *ls[1].Rooms != 2 {
		t.Fatalf("ls[1].Rooms=%v, want 2", ls[1].Rooms)
	}
}

func TestParseFindNullPrice(t *testing.T) {
	jsonBlob := []byte(`{
		"success": true,
		"extraData": {"total": 1, "totalPages": 1, "perPage": 50, "currentPage": 1},
		"data": {
			"offers": [
				{
					"id": 99901,
					"title": "Prodej bytu cena na dotaz",
					"area": 45.0,
					"offerType": "sale",
					"propertyType": "flat",
					"rentalPrice": null,
					"absoluteUrl": "https://www.ulovdomov.cz/inzerat/99901"
				},
				{
					"id": 99902,
					"title": "Prodej domu nulová cena",
					"area": 120.0,
					"offerType": "sale",
					"propertyType": "house",
					"rentalPrice": {"value": 0, "currency": "CZK"},
					"absoluteUrl": "https://www.ulovdomov.cz/inzerat/99902"
				}
			]
		}
	}`)
	r, err := parseFind(jsonBlob)
	if err != nil {
		t.Fatalf("parseFind: %v", err)
	}
	ls := listingsFrom(r)
	if len(ls) != 2 {
		t.Fatalf("len = %d, want 2", len(ls))
	}
	if ls[0].PriceMinor != nil {
		t.Errorf("ls[0].PriceMinor = %v, want nil (null price, not zero)", *ls[0].PriceMinor)
	}
	if ls[0].Currency != nil {
		t.Errorf("ls[0].Currency = %v, want nil", *ls[0].Currency)
	}
	if ls[1].PriceMinor != nil {
		t.Errorf("ls[1].PriceMinor = %v, want nil for zero price", *ls[1].PriceMinor)
	}
}

func TestUlovdomovPricePlaceholder(t *testing.T) {
	jsonBlob := []byte(`{
		"success": true,
		"extraData": {"total": 3, "totalPages": 1, "perPage": 50, "currentPage": 1},
		"data": {
			"offers": [
				{
					"id": 99911,
					"title": "Byt 1 Kč",
					"area": 45.0,
					"offerType": "sale",
					"propertyType": "flat",
					"rentalPrice": {"value": 1, "currency": "CZK"},
					"absoluteUrl": "https://www.ulovdomov.cz/inzerat/99911"
				},
				{
					"id": 99912,
					"title": "Byt 999 Kč",
					"area": 45.0,
					"offerType": "sale",
					"propertyType": "flat",
					"rentalPrice": {"value": 999, "currency": "CZK"},
					"absoluteUrl": "https://www.ulovdomov.cz/inzerat/99912"
				},
				{
					"id": 99913,
					"title": "Byt 1000 Kč",
					"area": 45.0,
					"offerType": "sale",
					"propertyType": "flat",
					"rentalPrice": {"value": 1000, "currency": "CZK"},
					"absoluteUrl": "https://www.ulovdomov.cz/inzerat/99913"
				}
			]
		}
	}`)
	r, err := parseFind(jsonBlob)
	if err != nil {
		t.Fatalf("parseFind: %v", err)
	}
	ls := listingsFrom(r)
	if len(ls) != 3 {
		t.Fatalf("len = %d, want 3", len(ls))
	}
	if ls[0].PriceMinor != nil {
		t.Errorf("1 CZK: PriceMinor = %v, want nil", *ls[0].PriceMinor)
	}
	if ls[0].Attributes["price_placeholder"] != true {
		t.Errorf("1 CZK: price_placeholder = %v, want true", ls[0].Attributes["price_placeholder"])
	}
	if ls[1].PriceMinor != nil {
		t.Errorf("999 CZK: PriceMinor = %v, want nil", *ls[1].PriceMinor)
	}
	if ls[1].Attributes["price_placeholder"] != true {
		t.Errorf("999 CZK: price_placeholder = %v, want true", ls[1].Attributes["price_placeholder"])
	}
	if ls[2].PriceMinor == nil || *ls[2].PriceMinor != 100000 {
		t.Errorf("1000 CZK: PriceMinor = %v, want 100000", ls[2].PriceMinor)
	}
}
