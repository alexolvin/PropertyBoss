package bezrealitky

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"testing"
)

// Фикстура — __NEXT_DATA__ страницы /vypis/nabidka-pronajem/byt
// проба bezrealitky.cz run_id=20260911T041041Z
// sha256 исходного 04-listing.html =
// 99b6b9a8ab0cfd70926d7996bac6fd61d3b527f991d3a6d87ac60b385283961d
const fixtureSHA = "10f3d696e6ec845b5dfe913225b84a047f06e9c4f3932ea7afd4cf0b20e78bdf"

func TestParseListingNextDataSHAAndFields(t *testing.T) {
	p := filepath.Join("testdata", "listing_nextdata.html")
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(b)
	if hex.EncodeToString(sum[:]) != fixtureSHA {
		t.Fatalf("sha256 фикстуры %s ≠ %s (проба 20260911T041041Z)", hex.EncodeToString(sum[:]), fixtureSHA)
	}
	ls, err := ParseListingPage(string(b), "https://www.bezrealitky.cz")
	if err != nil {
		t.Fatal(err)
	}
	if len(ls) == 0 {
		t.Fatal("0 объявлений — разбор пуст")
	}
	var withPrice, withArea, withType, withURL int
	for _, l := range ls {
		if l.ExternalID == "" {
			t.Fatal("пустой id")
		}
		if l.URL != "" {
			withURL++
		}
		if l.PriceMinor != nil {
			withPrice++
		}
		if l.AreaSqM != nil {
			withArea++
		}
		if l.PropertyType != nil {
			withType++
		}
	}
	if withURL != len(ls) || withPrice != len(ls) {
		t.Fatalf("n=%d url=%d price=%d area=%d type=%d", len(ls), withURL, withPrice, withArea, withType)
	}
}

func TestParseGraphQLResponse(t *testing.T) {
	sampleJSON := []byte(`{
		"data": {
			"listAdverts": {
				"totalCount": 1,
				"list": [
					{
						"id": "1088811",
						"uri": "1088811-nabidka-pronajem-bytu-podebradska-a-praha",
						"estateType": "BYT",
						"offerType": "PRONAJEM",
						"disposition": "DISP_2_KK",
						"address": "Poděbradská a, Praha - Vysočany",
						"surface": 55.5,
						"price": 25000,
						"charges": 4500,
						"currency": "CZK",
						"gps": {
							"lat": 50.1033,
							"lng": 14.5192
						},
						"mainImage": {
							"url": "https://api.bezrealitky.cz/image1.jpg"
						},
						"ruianId": "123456"
					}
				]
			}
		}
	}`)

	total, items, err := ParseGraphQLResponse(sampleJSON, "https://www.bezrealitky.cz")
	if err != nil {
		t.Fatalf("ParseGraphQLResponse: %v", err)
	}
	if total != 1 {
		t.Errorf("total = %d, want 1", total)
	}
	if len(items) != 1 {
		t.Fatalf("len(items) = %d, want 1", len(items))
	}
	it := items[0]
	if it.ExternalID != "1088811" {
		t.Errorf("ExternalID = %s, want 1088811", it.ExternalID)
	}
	if it.URL != "https://www.bezrealitky.cz/nemovitosti-byty-domy/1088811-nabidka-pronajem-bytu-podebradska-a-praha" {
		t.Errorf("URL = %s", it.URL)
	}
	if it.PriceMinor == nil || *it.PriceMinor != 2500000 {
		t.Errorf("PriceMinor = %v, want 2500000", it.PriceMinor)
	}
	if it.AreaSqM == nil || *it.AreaSqM != "55.50" {
		t.Errorf("AreaSqM = %v, want 55.50", it.AreaSqM)
	}
	if it.Rooms == nil || *it.Rooms != 2 {
		t.Errorf("Rooms = %v, want 2", it.Rooms)
	}
	if it.PropertyType == nil || *it.PropertyType != "flat" {
		t.Errorf("PropertyType = %v, want flat", it.PropertyType)
	}
	if it.GeoConfidence == nil || *it.GeoConfidence != "street" {
		t.Errorf("GeoConfidence = %v, want street", it.GeoConfidence)
	}
	if len(it.PhotoURLs) != 1 || it.PhotoURLs[0] != "https://api.bezrealitky.cz/image1.jpg" {
		t.Errorf("PhotoURLs = %v", it.PhotoURLs)
	}
}
