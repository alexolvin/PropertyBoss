// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06

package lovec_realit

import (
	"bytes"
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"propertyboss/internal/canon"
	"propertyboss/internal/scan"
)

var reNextData = regexp.MustCompile(`(?s)<script[^>]+id="__NEXT_DATA__"[^>]*>(.*?)</script>`)

const Origin = "https://lovec-realit.cz"

// photoDetailSuffix — суффикс ключа детальной галереи CDN lovec-realit.
// 749px достаточно для card_width (640) локальных копий.
const photoDetailSuffix = "-749-detailImages.jpg"

// reDoubledPrefix — удвоенный (или более) origin-префикс в data:
// «https://host/https://host/path/» (баг payload площадки).
var reDoubledPrefix = regexp.MustCompile(`^(https?://[^/]+/)(https?://[^/]+/)`)

// normalizePhotoBase — оставляет один origin-префикс в data. При отсутствии
// дублирования возвращает data как есть; добавляет завершающий «/».
func normalizePhotoBase(data string) string {
	for {
		m := reDoubledPrefix.FindStringSubmatchIndex(data)
		if m == nil {
			break
		}
		data = data[m[3]:]
	}
	if !strings.HasSuffix(data, "/") {
		data += "/"
	}
	return data
}

type AdvertAddress struct {
	City                string   `json:"city"`
	Street              *string  `json:"street"`
	Number              *string  `json:"number"`
	Zip                 *string  `json:"zip"`
	HouseNumber         *string  `json:"houseNumber"`
	OrientationalNumber *string  `json:"orientationalNumber"`
	Lat                 *float64 `json:"lat"`
	Lon                 *float64 `json:"lon"`
}

type AdvertImage struct {
	ID   int64  `json:"idImage"`
	Name string `json:"name"`
	Data string `json:"data"`
}

type AdvertDTO struct {
	IDAdvert            int64         `json:"idAdvert"`
	AdvertType          string        `json:"advertType"` // SALE | RENT
	IDAdvertCategory    int           `json:"idAdvertCategory"`
	IDAdvertSubCategory int           `json:"idAdvertSubCategory"`
	Price               *int64        `json:"price"`
	Currency            string        `json:"currency"`
	UsableArea          *float64      `json:"usableArea"`
	Description         string        `json:"description"`
	AdvertPrivate       bool          `json:"advertPrivate"`
	Address             AdvertAddress `json:"address"`
	Images              []AdvertImage `json:"images"`
}

type BriefItem struct {
	AdvertDTO AdvertDTO `json:"advertDto"`
}

type SSRData struct {
	TotalElements           int         `json:"totalElements"`
	TotalPages              *int        `json:"totalPages"`
	SearchAdvertBriefResult []BriefItem `json:"searchAdvertBriefResult"`
}

type ListProps struct {
	TotalItems  int         `json:"totalItems"`
	AdvertsList []BriefItem `json:"advertsList"`
}

type nextDataRoot struct {
	Props struct {
		PageProps struct {
			SSR struct {
				SSRData   SSRData   `json:"ssrData"`
				ListProps ListProps `json:"listProps"`
			} `json:"ssr"`
			ServerDetail *struct {
				AdvertDTO AdvertDTO `json:"advertDto"`
			} `json:"serverDetail"`
			OGURL string `json:"ogUrl"`
		} `json:"pageProps"`
	} `json:"props"`
}

type ListingPageData struct {
	Total int
	Items []scan.Listing
}

// ParseListingPage разбирает страницу листинга lovec-realit.
func ParseListingPage(html string) (*ListingPageData, error) {
	m := reNextData.FindSubmatch([]byte(html))
	if len(m) < 2 {
		return nil, fmt.Errorf("lovec-realit: __NEXT_DATA__ не найден")
	}

	cleanJSON := bytes.ReplaceAll(m[1], []byte(`\[REDACTED]`), []byte(`[REDACTED]`))
	var root nextDataRoot
	if err := json.Unmarshal(cleanJSON, &root); err != nil {
		return nil, fmt.Errorf("lovec-realit: разбор JSON: %w", err)
	}

	ssr := root.Props.PageProps.SSR
	rawItems := ssr.SSRData.SearchAdvertBriefResult
	if len(rawItems) == 0 {
		rawItems = ssr.ListProps.AdvertsList
	}
	total := ssr.SSRData.TotalElements
	if total == 0 {
		total = ssr.ListProps.TotalItems
	}

	res := &ListingPageData{
		Total: total,
		Items: make([]scan.Listing, 0, len(rawItems)),
	}

	for _, item := range rawItems {
		l := convertAdvert(item.AdvertDTO)
		if l.ExternalID != "" {
			res.Items = append(res.Items, l)
		}
	}

	return res, nil
}

// ParseDetail разбирает детальную страницу lovec-realit.
func ParseDetail(html string) (*scan.Listing, error) {
	m := reNextData.FindSubmatch([]byte(html))
	if len(m) < 2 {
		return nil, fmt.Errorf("lovec-realit: __NEXT_DATA__ не найден")
	}

	cleanJSON := bytes.ReplaceAll(m[1], []byte(`\[REDACTED]`), []byte(`[REDACTED]`))
	var root nextDataRoot
	if err := json.Unmarshal(cleanJSON, &root); err != nil {
		return nil, fmt.Errorf("lovec-realit: разбор JSON детали: %w", err)
	}

	sd := root.Props.PageProps.ServerDetail
	if sd == nil || sd.AdvertDTO.IDAdvert == 0 {
		return nil, fmt.Errorf("lovec-realit: serverDetail пуст")
	}

	l := convertAdvert(sd.AdvertDTO)
	if root.Props.PageProps.OGURL != "" {
		l.URL = root.Props.PageProps.OGURL
	}
	return &l, nil
}

func convertAdvert(adv AdvertDTO) scan.Listing {
	lang := "cs"
	idStr := strconv.FormatInt(adv.IDAdvert, 10)
	l := scan.Listing{
		ExternalID:       idStr,
		URL:              fmt.Sprintf("%s/inzerat/%s", Origin, idStr),
		LanguageOriginal: &lang,
		Attributes:       map[string]any{},
	}

	// DealType / PropertyType
	if adv.AdvertType != "" {
		l.Attributes["deal_type"] = strings.ToLower(adv.AdvertType)
	}
	pt := mapPropertyType(adv.IDAdvertCategory)
	l.PropertyType = &pt

	// Rooms
	if rooms := mapSubCategoryToRooms(adv.IDAdvertSubCategory); rooms > 0 {
		l.Rooms = &rooms
	}

	// Price
	if adv.Price != nil && *adv.Price > 0 {
		cur := strings.ToUpper(adv.Currency)
		if cur == "" {
			cur = "CZK"
		}
		if (cur == "CZK" || cur == "") && *adv.Price < 1000 {
			l.Attributes["price_placeholder"] = true
		} else {
			minor := *adv.Price * 100
			l.PriceMinor = &minor
			l.Currency = &cur
		}
	}

	// Area
	if adv.UsableArea != nil && *adv.UsableArea > 0 {
		areaStr := strconv.FormatFloat(*adv.UsableArea, 'f', 2, 64)
		l.AreaSqM = &areaStr
		l.Attributes["area_sqm"] = areaStr
	}

	// Location
	addrParts := []string{}
	if adv.Address.Street != nil && *adv.Address.Street != "" {
		addrParts = append(addrParts, *adv.Address.Street)
	}
	if adv.Address.City != "" {
		addrParts = append(addrParts, strings.TrimRight(adv.Address.City, ","))
	}
	if len(addrParts) > 0 {
		fullAddr := strings.Join(addrParts, ", ")
		l.Address = &fullAddr
	}

	if adv.Address.Lat != nil && adv.Address.Lon != nil && *adv.Address.Lat != 0 && *adv.Address.Lon != 0 {
		lat := *adv.Address.Lat
		lng := *adv.Address.Lon
		if lat < 25.0 && lng > 40.0 {
			lat, lng = lng, lat
		}
		l.Lat = &lat
		l.Lng = &lng
	}

	conf := ""
	if (adv.Address.Number != nil && *adv.Address.Number != "") ||
		(adv.Address.HouseNumber != nil && *adv.Address.HouseNumber != "") {
		conf = "building"
	} else if adv.Address.Street != nil && *adv.Address.Street != "" {
		conf = "street"
	} else if adv.Address.City != "" {
		conf = "municipality"
	} else if adv.Address.Zip != nil && *adv.Address.Zip != "" {
		conf = "postcode"
	}
	if conf != "" {
		src := "source"
		l.GeoSource = &src
		l.GeoConfidence = &conf
	}

	// Description
	if adv.Description != "" {
		desc := strings.TrimSpace(adv.Description)
		l.Description = &desc
		// C53: структурированного поля планировки у площадки нет —
		// извлекаем каноническую форму из текста объявления.
		if d := canon.FromText(desc); d != "" {
			l.Attributes["disposition"] = d
		}
	}

	// Seller type
	sellerType := "agency"
	if adv.AdvertPrivate {
		sellerType = "private"
	}
	l.Attributes["seller_type"] = sellerType

	// Photos. Площадка возвращает data с удвоенным origin-префиксом
	// (баг её API), name — голым ключом (UUID или число); голый ключ на
	// CDN недоступен (403). Рабочий ключ, который использует галерея
	// самого сайта: <base>/detailImages-<idAdvert>/<name>-749-detailImages.jpg.
	for _, img := range adv.Images {
		if img.Name == "" {
			continue
		}
		if strings.HasPrefix(img.Name, "http://") || strings.HasPrefix(img.Name, "https://") {
			l.PhotoURLs = append(l.PhotoURLs, img.Name)
			continue
		}
		if img.Data == "" {
			continue
		}
		base := normalizePhotoBase(img.Data)
		l.PhotoURLs = append(l.PhotoURLs, base+"detailImages-"+idStr+"/"+img.Name+photoDetailSuffix)
	}

	if adv.IDAdvertCategory > 0 {
		l.Attributes["category_id"] = adv.IDAdvertCategory
	}
	if adv.IDAdvertSubCategory > 0 {
		l.Attributes["subcategory_id"] = adv.IDAdvertSubCategory
	}

	return l
}

func mapPropertyType(catID int) string {
	switch catID {
	case 1:
		return "flat"
	case 2:
		return "house"
	default:
		return "flat"
	}
}

func mapSubCategoryToRooms(subID int) int {
	switch subID {
	case 1, 2: // 1+kk, 1+1
		return 1
	case 3, 4: // 2+kk, 2+1
		return 2
	case 5, 6: // 3+kk, 3+1
		return 3
	case 7, 8: // 4+kk, 4+1
		return 4
	case 9, 10: // 5+kk, 5+1
		return 5
	case 11: // 6+
		return 6
	default:
		return 0
	}
}
