// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06

package realingo

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"testing"

	"propertyboss/internal/scan"
)

const probeRunID = "20260911T031839Z"

func loadFixture(t *testing.T, filename, expectedSHA string) string {
	t.Helper()
	// Ищем артефакты пробы относительно корня репозитория
	candidates := []string{
		filepath.Join("../../../artifacts/probes/realingo.cz", probeRunID, "bodies", filename),
		filepath.Join("testdata", filename),
	}
	var path string
	for _, c := range candidates {
		if _, err := os.Stat(c); err == nil {
			path = c
			break
		}
	}
	if path == "" {
		t.Fatalf("фикстура %s не найдена", filename)
	}

	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("чтение %s: %v", path, err)
	}
	sum := sha256.Sum256(b)
	actualSHA := hex.EncodeToString(sum[:])
	if expectedSHA != "" && actualSHA != expectedSHA {
		t.Fatalf("sha256 mismatch для %s: ждали %s, получили %s", filename, expectedSHA, actualSHA)
	}
	return string(b)
}

func TestG2_1_ParseListingPage(t *testing.T) {
	const expectedSHA = "28f598d6202f81669270760e063469dece87320719d55c5cedd69c00b2eb3980"
	html := loadFixture(t, "04-listing.html", expectedSHA)

	data, err := ParseListingPage(html)
	if err != nil {
		t.Fatalf("ParseListingPage: %v", err)
	}

	if data.Total != 51709 {
		t.Errorf("Total = %d, ждали 51709", data.Total)
	}
	if len(data.Items) != 40 {
		t.Fatalf("len(Items) = %d, ждали 40", len(data.Items))
	}

	// Проверяем первый элемент: 24646663
	it0 := data.Items[0]
	if it0.ExternalID != "24646663" {
		t.Errorf("it0.ExternalID = %s, ждали 24646663", it0.ExternalID)
	}
	if it0.URL != "https://www.realingo.cz/prodej/byt-ostatni-byty-usti-nad-labem-400-07/24646663" {
		t.Errorf("it0.URL = %s", it0.URL)
	}
	if it0.PriceMinor == nil || *it0.PriceMinor != 259000000 {
		t.Errorf("it0.PriceMinor = %v, ждали 259000000", it0.PriceMinor)
	}
	if it0.Currency == nil || *it0.Currency != "CZK" {
		t.Errorf("it0.Currency = %v, ждали CZK", it0.Currency)
	}
	if it0.PropertyType == nil || *it0.PropertyType != "flat" {
		t.Errorf("it0.PropertyType = %v, ждали flat", it0.PropertyType)
	}
	if it0.Lat == nil || it0.Lng == nil || *it0.Lat != 50.666927 || *it0.Lng != 14.073315 {
		t.Errorf("it0 coords = %v, %v", it0.Lat, it0.Lng)
	}
	if it0.GeoConfidence == nil || *it0.GeoConfidence != "municipality" {
		t.Errorf("it0.GeoConfidence = %v, ждали municipality", it0.GeoConfidence)
	}
	if it0.Address == nil || *it0.Address != "Ústí nad Labem, 400 07" {
		t.Errorf("it0.Address = %v", it0.Address)
	}
	if len(it0.PhotoURLs) != 10 {
		t.Errorf("len(it0.PhotoURLs) = %d, ждали 10", len(it0.PhotoURLs))
	}

	// Проверяем элемент с площадью и диспозицией: 24646648 (byt-1+kk-ivana-hlinky...)
	var itHlinky *scan.Listing
	for _, it := range data.Items {
		if it.ExternalID == "24646648" {
			itCopy := it
			itHlinky = &itCopy
			break
		}
	}
	if itHlinky == nil {
		t.Fatalf("не найден 24646648 в выдаче")
	}
	if itHlinky.Rooms == nil || *itHlinky.Rooms != 1 {
		t.Errorf("24646648 Rooms = %v, ждали 1", itHlinky.Rooms)
	}
	if itHlinky.AreaSqM == nil || *itHlinky.AreaSqM != "42.00" {
		val := "<nil>"
		if itHlinky.AreaSqM != nil {
			val = *itHlinky.AreaSqM
		}
		t.Errorf("24646648 AreaSqM = %s, ждали 42.00", val)
	}
}

func TestG2_1_ParseDetail(t *testing.T) {
	cases := []struct {
		filename    string
		sha         string
		id          string
		wantPrice   int64
		wantArea    string
		wantRooms   int
		wantExtURL  string
		wantSeller  string
		wantDeleted bool
	}{
		{
			filename:    "06-detail.html",
			sha:         "031f9d0aa3511bf8549e1fe39b110f26ea0092923b20499b00b762b02f22958d",
			id:          "24646663",
			wantPrice:   259000000,
			wantArea:    "",
			wantRooms:   0,
			wantExtURL:  "https://reality.bazos.cz/inzerat/223578894/prodej-bytu-31-77-m-usti-nad-labem-husova-vytah-lodz.php",
			wantSeller:  "agency",
			wantDeleted: false,
		},
		{
			filename:    "07-detail.html",
			sha:         "9f472c5815fcc46d18db228db7502e2f8518a3651ad11fb96a1bb6a0d8f9cfc4",
			id:          "24646662",
			wantPrice:   1038900000,
			wantArea:    "",
			wantRooms:   0,
			wantExtURL:  "https://reality.bazos.cz/inzerat/223578869/prodej-bytu-4kkov-cca-70-m2-ul-rembrandtova-praha-10-str.php",
			wantSeller:  "agency",
			wantDeleted: false,
		},
		{
			filename:    "08-detail.html",
			sha:         "97ee628c2a9b3e0a6f540756df9736f389c206d18971d640b51becb444d2f507",
			id:          "24646660",
			wantPrice:   330000000,
			wantArea:    "78.00",
			wantRooms:   0,
			wantExtURL:  "https://severo.ceskereality.cz/prodej/rodinne-domy/rodinne-domy/panensky-tynec/prodej-rodinneho-domu-78-m2-3886565.html",
			wantSeller:  "agency",
			wantDeleted: false,
		},
	}

	for _, tc := range cases {
		t.Run(tc.filename, func(t *testing.T) {
			html := loadFixture(t, tc.filename, tc.sha)
			det, err := ParseDetail(html)
			if err != nil {
				t.Fatalf("ParseDetail(%s): %v", tc.filename, err)
			}
			if det.ID != tc.id {
				t.Errorf("ID = %s, ждали %s", det.ID, tc.id)
			}
			if det.ExternalURL != tc.wantExtURL {
				t.Errorf("ExternalURL = %s, ждали %s", det.ExternalURL, tc.wantExtURL)
			}
			if det.PriceMinor == nil || *det.PriceMinor != tc.wantPrice {
				t.Errorf("PriceMinor = %v, ждали %d", det.PriceMinor, tc.wantPrice)
			}
			if tc.wantArea != "" && (det.AreaSqM == nil || *det.AreaSqM != tc.wantArea) {
				t.Errorf("AreaSqM = %v, ждали %s", det.AreaSqM, tc.wantArea)
			}
			if tc.wantSeller != "" && det.SellerType != tc.wantSeller {
				t.Errorf("SellerType = %s, ждали %s", det.SellerType, tc.wantSeller)
			}
			if det.Deleted != tc.wantDeleted {
				t.Errorf("Deleted = %v, ждали %v", det.Deleted, tc.wantDeleted)
			}
		})
	}
}

func TestRealingoPricePlaceholder(t *testing.T) {
	one := 1.0
	nineNine := 999.0
	thousand := 1000.0

	var item1 offerItem
	item1.ID = "1"
	item1.Price.Type = "FIXED"
	item1.Price.Total = &one
	item1.Price.Currency = "CZK"
	l1 := convertItem(item1)
	if l1.PriceMinor != nil {
		t.Errorf("1 CZK: PriceMinor = %v, want nil", *l1.PriceMinor)
	}
	if l1.Attributes["price_placeholder"] != true {
		t.Errorf("1 CZK: price_placeholder = %v, want true", l1.Attributes["price_placeholder"])
	}

	var item999 offerItem
	item999.ID = "999"
	item999.Price.Type = "FIXED"
	item999.Price.Total = &nineNine
	item999.Price.Currency = "CZK"
	l999 := convertItem(item999)
	if l999.PriceMinor != nil {
		t.Errorf("999 CZK: PriceMinor = %v, want nil", *l999.PriceMinor)
	}
	if l999.Attributes["price_placeholder"] != true {
		t.Errorf("999 CZK: price_placeholder = %v, want true", l999.Attributes["price_placeholder"])
	}

	var item1000 offerItem
	item1000.ID = "1000"
	item1000.Price.Type = "FIXED"
	item1000.Price.Total = &thousand
	item1000.Price.Currency = "CZK"
	l1000 := convertItem(item1000)
	if l1000.PriceMinor == nil || *l1000.PriceMinor != 100000 {
		t.Errorf("1000 CZK: PriceMinor = %v, want 100000", l1000.PriceMinor)
	}
}

func TestRealingoInvertedCoords(t *testing.T) {
	var item offerItem
	item.ID = "test-inv"
	item.Location.Latitude = 14.141641
	item.Location.Longitude = 50.081167
	l := convertItem(item)
	if l.Lat == nil || l.Lng == nil {
		t.Fatalf("expected coords not nil")
	}
	if *l.Lat != 50.081167 || *l.Lng != 14.141641 {
		t.Errorf("expected Lat=50.081167, Lng=14.141641, got Lat=%v, Lng=%v", *l.Lat, *l.Lng)
	}
}
