// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06

package realingo

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"

	"propertyboss/internal/canon"
	"propertyboss/internal/probe"
	"propertyboss/internal/scan"
)

var reNextData = regexp.MustCompile(`(?s)<script[^>]+id="__NEXT_DATA__"[^>]*>(.*?)</script>`)

const Origin = "https://www.realingo.cz"
const ImageBaseURL = "https://img.realingo.cz/"

type ListingPageData struct {
	Total int
	Items []scan.Listing
}

type nextDataRoot struct {
	Props struct {
		PageProps struct {
			Store struct {
				Offer struct {
					List struct {
						Total int         `json:"total"`
						Data  []offerItem `json:"data"`
					} `json:"list"`
					Details map[string]detailWrapper `json:"details"`
				} `json:"offer"`
			} `json:"store"`
		} `json:"pageProps"`
	} `json:"props"`
}

type offerItem struct {
	ID        string `json:"id"`
	URL       string `json:"url"`
	Purpose   string `json:"purpose"`  // SELL | RENT
	Property  string `json:"property"` // FLAT | HOUSE | etc.
	Category  string `json:"category"` // FLAT2_KK, HOUSE_FAMILY, etc.
	CreatedAt string `json:"createdAt"`
	Price     struct {
		Type     string   `json:"type"` // FIXED
		Total    *float64 `json:"total"`
		Currency string   `json:"currency"`
	} `json:"price"`
	Area struct {
		Main *float64 `json:"main"`
		Plot *float64 `json:"plot"`
	} `json:"area"`
	Location struct {
		Address           string  `json:"address"`
		AddressURL        string  `json:"addressUrl"`
		LocationPrecision string  `json:"locationPrecision"` // EXACT | STREET | TOWN
		Latitude          float64 `json:"latitude"`
		Longitude         float64 `json:"longitude"`
	} `json:"location"`
	Photos struct {
		Main string   `json:"main"`
		List []string `json:"list"`
	} `json:"photos"`
}

type detailWrapper struct {
	Offer struct {
		ID      string `json:"id"`
		Deleted *bool  `json:"deleted"`
		Sold    *bool  `json:"soldOrRented"`
		Offer   struct {
			Category string `json:"category"`
			Purpose  string `json:"purpose"`
			Property string `json:"property"`
			Price    struct {
				Type     string   `json:"type"`
				Total    *float64 `json:"total"`
				Currency string   `json:"currency"`
			} `json:"price"`
			Area struct {
				Main *float64 `json:"main"`
				Plot *float64 `json:"plot"`
			} `json:"area"`
			Location struct {
				Address           string  `json:"address"`
				AddressURL        string  `json:"addressUrl"`
				LocationPrecision string  `json:"locationPrecision"`
				Latitude          float64 `json:"latitude"`
				Longitude         float64 `json:"longitude"`
			} `json:"location"`
		} `json:"offer"`
		Detail struct {
			ExternalURL string `json:"externalUrl"`
			Description string `json:"description"`
			Contact     struct {
				Type string `json:"type"`
			} `json:"contact"`
		} `json:"detail"`
	} `json:"offer"`
}

// ParseListingPage разбирает страницу листинга realingo.
func ParseListingPage(pageHTML string) (*ListingPageData, error) {
	m := reNextData.FindStringSubmatch(pageHTML)
	if m == nil {
		return nil, fmt.Errorf("realingo: __NEXT_DATA__ не найден")
	}
	var root nextDataRoot
	if err := json.Unmarshal([]byte(m[1]), &root); err != nil {
		return nil, fmt.Errorf("realingo: разбор JSON: %w", err)
	}

	olist := root.Props.PageProps.Store.Offer.List
	res := &ListingPageData{
		Total: olist.Total,
		Items: make([]scan.Listing, 0, len(olist.Data)),
	}

	for _, item := range olist.Data {
		l := convertItem(item)
		if l.ExternalID != "" {
			res.Items = append(res.Items, l)
		}
	}
	return res, nil
}

func convertItem(item offerItem) scan.Listing {
	lang := "cs"
	l := scan.Listing{
		ExternalID:       item.ID,
		URL:              Origin + item.URL,
		LanguageOriginal: &lang,
		Attributes:       map[string]any{},
	}

	// DealType / PropertyType
	pt := mapPropertyType(item.Property, item.Category)
	if pt != "" {
		l.PropertyType = &pt
	}

	// Rooms
	if rooms := mapRooms(item.Category); rooms > 0 {
		l.Rooms = &rooms
	}

	// Price
	if item.Price.Type == "FIXED" && item.Price.Total != nil && *item.Price.Total > 0 {
		cur := normalizeCurrency(item.Price.Currency)
		if (cur == "CZK" || cur == "") && *item.Price.Total < 1000 {
			l.Attributes["price_placeholder"] = true
		} else if cur == "CZK" || cur == "EUR" {
			minor := int64(*item.Price.Total * 100)
			l.PriceMinor = &minor
			l.Currency = &cur
		} else {
			l.Attributes["unsupported_currency"] = cur
		}
	}

	// Area
	if item.Area.Main != nil && *item.Area.Main > 0 {
		areaStr := strconv.FormatFloat(*item.Area.Main, 'f', 2, 64)
		l.AreaSqM = &areaStr
		l.Attributes["area_sqm"] = areaStr
	} else if item.Area.Plot != nil && *item.Area.Plot > 0 {
		l.Attributes["plot_area_sqm"] = strconv.FormatFloat(*item.Area.Plot, 'f', 2, 64)
	}

	// Location
	if item.Location.Latitude != 0 && item.Location.Longitude != 0 {
		lat := item.Location.Latitude
		lng := item.Location.Longitude
		if lat < 25.0 && lng > 40.0 {
			lat, lng = lng, lat
		}
		l.Lat = &lat
		l.Lng = &lng
		src := "source"
		l.GeoSource = &src
		conf := mapPrecision(item.Location.LocationPrecision)
		l.GeoConfidence = &conf
	}

	if item.Location.Address != "" {
		addr := strings.TrimSpace(item.Location.Address)
		l.Address = &addr
	}

	// Photos
	if item.Photos.Main != "" {
		l.PhotoURLs = append(l.PhotoURLs, formatPhotoURL(item.Photos.Main))
	}
	for _, p := range item.Photos.List {
		if p != "" {
			l.PhotoURLs = append(l.PhotoURLs, formatPhotoURL(p))
		}
	}

	// PostedAt
	if item.CreatedAt != "" {
		if t, err := time.Parse(time.RFC3339Nano, item.CreatedAt); err == nil {
			l.PostedAt = &t
		} else if t, err := time.Parse(time.RFC3339, item.CreatedAt); err == nil {
			l.PostedAt = &t
		}
	}

	if item.Category != "" {
		l.Attributes["realingo_category"] = item.Category
		// C53: категория realingo кодирует планировку квартир —
		// каноническая форма в ключ disposition (raw категории
		// сохранён выше).
		if d := canon.FromCategory(item.Category); d != "" {
			l.Attributes["disposition"] = d
		}
	}

	return l
}

// DetailData — результат разбора детальной страницы.
type DetailData struct {
	ID           string
	ExternalURL  string
	Description  string
	SellerType   string
	PriceMinor   *int64
	Currency     string
	AreaSqM      *string
	Rooms        *int
	Address      string
	Lat, Lng     *float64
	Precision    string
	DealType     string
	PropertyType string
	Deleted      bool
}

// ParseDetail разбирает детальную страницу realingo.
func ParseDetail(pageHTML string) (*DetailData, error) {
	m := reNextData.FindStringSubmatch(pageHTML)
	if m == nil {
		return nil, fmt.Errorf("realingo: __NEXT_DATA__ не найден")
	}
	var root nextDataRoot
	if err := json.Unmarshal([]byte(m[1]), &root); err != nil {
		return nil, fmt.Errorf("realingo: разбор JSON детали: %w", err)
	}

	details := root.Props.PageProps.Store.Offer.Details
	if len(details) == 0 {
		return nil, fmt.Errorf("realingo: details пуст")
	}

	for id, wrap := range details {
		off := wrap.Offer
		d := &DetailData{
			ID:          id,
			ExternalURL: strings.TrimSpace(off.Detail.ExternalURL),
			Deleted:     (off.Deleted != nil && *off.Deleted) || (off.Sold != nil && *off.Sold),
		}

		if off.Detail.Description != "" {
			d.Description = string(probe.Redact([]byte(off.Detail.Description), "text/plain"))
		}

		if off.Detail.Contact.Type != "" {
			d.SellerType = mapSellerType(off.Detail.Contact.Type)
		}

		if off.Offer.Price.Type == "FIXED" && off.Offer.Price.Total != nil && *off.Offer.Price.Total > 0 {
			cur := strings.ToUpper(off.Offer.Price.Currency)
			if cur == "" {
				cur = "CZK"
			}
			if (cur == "CZK" || cur == "") && *off.Offer.Price.Total < 1000 {
				d.PriceMinor = nil
				d.Currency = ""
			} else {
				minor := int64(*off.Offer.Price.Total * 100)
				d.PriceMinor = &minor
				d.Currency = cur
			}
		}

		if off.Offer.Area.Main != nil && *off.Offer.Area.Main > 0 {
			s := strconv.FormatFloat(*off.Offer.Area.Main, 'f', 2, 64)
			d.AreaSqM = &s
		}

		if rooms := mapRooms(off.Offer.Category); rooms > 0 {
			d.Rooms = &rooms
		}

		if off.Offer.Location.Address != "" {
			d.Address = strings.TrimSpace(off.Offer.Location.Address)
		}

		if off.Offer.Purpose != "" {
			d.DealType = mapPurpose(off.Offer.Purpose)
		}
		if pt := mapPropertyType(off.Offer.Property, off.Offer.Category); pt != "" {
			d.PropertyType = pt
		}

		if off.Offer.Location.Latitude != 0 && off.Offer.Location.Longitude != 0 {
			lat := off.Offer.Location.Latitude
			lng := off.Offer.Location.Longitude
			if lat < 25.0 && lng > 40.0 {
				lat, lng = lng, lat
			}
			d.Lat = &lat
			d.Lng = &lng
			d.Precision = mapPrecision(off.Offer.Location.LocationPrecision)
		}

		return d, nil
	}
	return nil, fmt.Errorf("realingo: деталь не найдена")
}

func mapPropertyType(prop, cat string) string {
	p := strings.ToUpper(prop)
	c := strings.ToUpper(cat)
	if strings.Contains(p, "FLAT") || strings.Contains(c, "FLAT") {
		return "flat"
	}
	if strings.Contains(p, "HOUSE") || strings.Contains(c, "HOUSE") {
		return "house"
	}
	return "flat"
}

func mapRooms(category string) int {
	c := strings.ToUpper(category)
	switch {
	case strings.Contains(c, "1_KK") || strings.Contains(c, "11"):
		return 1
	case strings.Contains(c, "2_KK") || strings.Contains(c, "21") || strings.Contains(c, "FLAT2"):
		return 2
	case strings.Contains(c, "3_KK") || strings.Contains(c, "31") || strings.Contains(c, "FLAT3"):
		return 3
	case strings.Contains(c, "4_KK") || strings.Contains(c, "41") || strings.Contains(c, "FLAT4"):
		return 4
	case strings.Contains(c, "5_KK") || strings.Contains(c, "51") || strings.Contains(c, "FLAT5"):
		return 5
	case strings.Contains(c, "6_KK") || strings.Contains(c, "61") || strings.Contains(c, "FLAT6"):
		return 6
	default:
		return 0
	}
}

func mapPurpose(p string) string {
	switch strings.ToUpper(p) {
	case "SELL":
		return "sale"
	case "RENT":
		return "rent"
	default:
		return strings.ToLower(p)
	}
}

func mapPrecision(prec string) string {
	switch strings.ToUpper(prec) {
	case "EXACT":
		return "building"
	case "STREET":
		return "street"
	case "TOWN", "MUNICIPALITY", "DISTRICT":
		return "municipality"
	default:
		return "postcode"
	}
}

func mapSellerType(contactType string) string {
	ct := strings.ToUpper(contactType)
	if ct == "EXTERNAL" || ct == "AGENCY" {
		return "agency"
	}
	if ct == "PRIVATE" {
		return "private"
	}
	return "agency"
}

func formatPhotoURL(path string) string {
	if strings.HasPrefix(path, "http://") || strings.HasPrefix(path, "https://") {
		return path
	}
	return ImageBaseURL + strings.TrimPrefix(path, "/")
}

func normalizeCurrency(raw string) string {
	c := strings.ToUpper(strings.TrimSpace(raw))
	switch c {
	case "", "CZK", "KČ", "KC":
		return "CZK"
	case "EUR", "€":
		return "EUR"
	default:
		return c
	}
}
