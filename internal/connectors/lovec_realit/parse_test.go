// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06

package lovec_realit

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"testing"
)

const probeRunID = "20260911T035617Z"

func loadFixture(t *testing.T, filename, expectedSHA string) string {
	t.Helper()
	candidates := []string{
		filepath.Join("../../../artifacts/probes/lovec-realit.cz", probeRunID, "bodies", filename),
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
	const expectedSHA = "976de6d65a9ee52bf61ba522b671670062da918725afbdcd1af180d8a205e4e8"
	html := loadFixture(t, "04-listing.html", expectedSHA)

	data, err := ParseListingPage(html)
	if err != nil {
		t.Fatalf("ParseListingPage: %v", err)
	}

	if data.Total != 2493 {
		t.Errorf("Total = %d, ждали 2493", data.Total)
	}
	if len(data.Items) != 20 {
		t.Fatalf("len(Items) = %d, ждали 20", len(data.Items))
	}

	it0 := data.Items[0]
	if it0.ExternalID != "112890" {
		t.Errorf("it0.ExternalID = %s, ждали 112890", it0.ExternalID)
	}
	if it0.URL != "https://lovec-realit.cz/inzerat/112890" {
		t.Errorf("it0.URL = %s", it0.URL)
	}
	if it0.PriceMinor == nil || *it0.PriceMinor != 22500000 {
		t.Errorf("it0.PriceMinor = %v, ждали 22500000", it0.PriceMinor)
	}
	if it0.Currency == nil || *it0.Currency != "CZK" {
		t.Errorf("it0.Currency = %v, ждали CZK", it0.Currency)
	}
	if it0.PropertyType == nil || *it0.PropertyType != "flat" {
		t.Errorf("it0.PropertyType = %v, ждали flat", it0.PropertyType)
	}
	if it0.AreaSqM == nil || *it0.AreaSqM != "79.00" {
		t.Errorf("it0.AreaSqM = %v, ждали 79.00", it0.AreaSqM)
	}
	if it0.Rooms == nil || *it0.Rooms != 3 {
		t.Errorf("it0.Rooms = %v, ждали 3 (subCategory=6 -> 3+1)", it0.Rooms)
	}
	if it0.Lat == nil || it0.Lng == nil || *it0.Lat != 42.531095 || *it0.Lng != 14.141641 {
		t.Errorf("it0 coords = %v, %v", it0.Lat, it0.Lng)
	}
	if it0.Attributes["seller_type"] != "agency" {
		t.Errorf("it0.Attributes[seller_type] = %v, ждали agency", it0.Attributes["seller_type"])
	}

	// D-2: удвоенный префикс в data + голый name → рабочий detail-ключ CDN.
	if len(it0.PhotoURLs) != 25 {
		t.Errorf("len(PhotoURLs) = %d, ждали 25", len(it0.PhotoURLs))
	}
	wantURL := "https://lovec-realit-prod.fra1.cdn.digitaloceanspaces.com/" +
		"softreal-advert-112890/detailImages-112890/1789080823071-749-detailImages.jpg"
	if len(it0.PhotoURLs) > 0 && it0.PhotoURLs[0] != wantURL {
		t.Errorf("PhotoURLs[0] = %s, ждали %s", it0.PhotoURLs[0], wantURL)
	}
}

func TestG2_1_ParseDetail(t *testing.T) {
	const expectedSHA = "a4073f939cb8f469726670b2b0c659ea4d5e416a6a64fb127d00e29614cfda40"
	html := loadFixture(t, "07-detail.html", expectedSHA)

	det, err := ParseDetail(html)
	if err != nil {
		t.Fatalf("ParseDetail: %v", err)
	}

	if det.ExternalID != "112890" {
		t.Errorf("ExternalID = %s, ждали 112890", det.ExternalID)
	}
	if det.URL != "https://lovec-realit.cz/inzerat/112890/via-figlie-della-sapienzasilville-prodej-bytu-31" {
		t.Errorf("URL = %s", det.URL)
	}
	if det.PriceMinor == nil || *det.PriceMinor != 22500000 {
		t.Errorf("PriceMinor = %v, ждали 22500000", det.PriceMinor)
	}
	if det.AreaSqM == nil || *det.AreaSqM != "79.00" {
		t.Errorf("AreaSqM = %v, ждали 79.00", det.AreaSqM)
	}
	if det.Rooms == nil || *det.Rooms != 3 {
		t.Errorf("Rooms = %v, ждали 3", det.Rooms)
	}
	if det.PropertyType == nil || *det.PropertyType != "flat" {
		t.Errorf("PropertyType = %v, ждали flat", det.PropertyType)
	}
	if det.Attributes["seller_type"] != "agency" {
		t.Errorf("seller_type = %v, ждали agency", det.Attributes["seller_type"])
	}
}

func TestLovecRealitPricePlaceholder(t *testing.T) {
	one := int64(1)
	nineNine := int64(999)
	thousand := int64(1000)

	adv1 := AdvertDTO{
		IDAdvert: 1,
		Price:    &one,
		Currency: "CZK",
	}
	l1 := convertAdvert(adv1)
	if l1.PriceMinor != nil {
		t.Errorf("1 CZK: PriceMinor = %v, want nil", *l1.PriceMinor)
	}
	if l1.Attributes["price_placeholder"] != true {
		t.Errorf("1 CZK: price_placeholder = %v, want true", l1.Attributes["price_placeholder"])
	}

	adv999 := AdvertDTO{
		IDAdvert: 999,
		Price:    &nineNine,
		Currency: "CZK",
	}
	l999 := convertAdvert(adv999)
	if l999.PriceMinor != nil {
		t.Errorf("999 CZK: PriceMinor = %v, want nil", *l999.PriceMinor)
	}
	if l999.Attributes["price_placeholder"] != true {
		t.Errorf("999 CZK: price_placeholder = %v, want true", l999.Attributes["price_placeholder"])
	}

	adv1000 := AdvertDTO{
		IDAdvert: 1000,
		Price:    &thousand,
		Currency: "CZK",
	}
	l1000 := convertAdvert(adv1000)
	if l1000.PriceMinor == nil || *l1000.PriceMinor != 100000 {
		t.Errorf("1000 CZK: PriceMinor = %v, want 100000", l1000.PriceMinor)
	}
}

func TestLovecRealitInvertedCoords(t *testing.T) {
	// Вход: инвертированные координаты (lat ~ 14.1, lon ~ 50.1)
	invLat := 14.141641
	invLon := 50.081167
	adv := AdvertDTO{
		IDAdvert: 42,
		Address: AdvertAddress{
			Lat: &invLat,
			Lon: &invLon,
		},
	}
	l := convertAdvert(adv)
	if l.Lat == nil || l.Lng == nil {
		t.Fatalf("expected coords not nil")
	}
	// Должны поменяться местами: Lat ~ 50, Lng ~ 14
	if *l.Lat != 50.081167 || *l.Lng != 14.141641 {
		t.Errorf("expected Lat=50.081167, Lng=14.141641, got Lat=%v, Lng=%v", *l.Lat, *l.Lng)
	}
}

func TestLovecRealitPhotoURLs(t *testing.T) {
	const cdn = "https://lovec-realit-prod.fra1.cdn.digitaloceanspaces.com/"
	doubled := cdn + cdn + "softreal-advert-42/"
	uuid := "3f2b8c1a-9d4e-4f6a-8b2c-1d5e7a9c0b3d"

	cases := []struct {
		name string
		adv  AdvertDTO
		want []string
	}{
		{
			name: "удвоенный префикс + числовой name",
			adv: AdvertDTO{IDAdvert: 42, Images: []AdvertImage{
				{Name: "1789080823071", Data: doubled},
			}},
			want: []string{cdn + "softreal-advert-42/detailImages-42/1789080823071-749-detailImages.jpg"},
		},
		{
			name: "удвоенный префикс + uuid name",
			adv: AdvertDTO{IDAdvert: 42, Images: []AdvertImage{
				{Name: uuid, Data: doubled},
			}},
			want: []string{cdn + "softreal-advert-42/detailImages-42/" + uuid + "-749-detailImages.jpg"},
		},
		{
			name: "одинарный префикс (дублирования нет)",
			adv: AdvertDTO{IDAdvert: 42, Images: []AdvertImage{
				{Name: "1789080823071", Data: cdn + "softreal-advert-42/"},
			}},
			want: []string{cdn + "softreal-advert-42/detailImages-42/1789080823071-749-detailImages.jpg"},
		},
		{
			name: "тройное дублирование сворачивается",
			adv: AdvertDTO{IDAdvert: 42, Images: []AdvertImage{
				{Name: "123", Data: cdn + cdn + cdn + "softreal-advert-42/"},
			}},
			want: []string{cdn + "softreal-advert-42/detailImages-42/123-749-detailImages.jpg"},
		},
		{
			name: "абсолютный name — как есть",
			adv: AdvertDTO{IDAdvert: 42, Images: []AdvertImage{
				{Name: "https://other.example.com/photo.jpg", Data: doubled},
			}},
			want: []string{"https://other.example.com/photo.jpg"},
		},
		{
			name: "пустые name/data — пропуск",
			adv: AdvertDTO{IDAdvert: 42, Images: []AdvertImage{
				{Name: "", Data: doubled},
				{Name: "123", Data: ""},
			}},
			want: nil,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			l := convertAdvert(tc.adv)
			if len(l.PhotoURLs) != len(tc.want) {
				t.Fatalf("len(PhotoURLs) = %d (%v), ждали %d (%v)",
					len(l.PhotoURLs), l.PhotoURLs, len(tc.want), tc.want)
			}
			for i := range tc.want {
				if l.PhotoURLs[i] != tc.want[i] {
					t.Errorf("PhotoURLs[%d] = %s, ждали %s", i, l.PhotoURLs[i], tc.want[i])
				}
			}
		})
	}
}
