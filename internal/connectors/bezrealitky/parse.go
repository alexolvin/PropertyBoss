package bezrealitky

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"propertyboss/internal/scan"
)

var reNextData = regexp.MustCompile(`(?s)<script[^>]+id="__NEXT_DATA__"[^>]*>(.*?)</script>`)

// ParseListingPage — объявления из __NEXT_DATA__.apolloCache (проба 20260911T041041Z).
func ParseListingPage(page, origin string) ([]scan.Listing, error) {
	m := reNextData.FindStringSubmatch(page)
	if m == nil {
		return nil, fmt.Errorf("bezrealitky: __NEXT_DATA__ не найден")
	}
	var root struct {
		Props struct {
			PageProps struct {
				ApolloCache map[string]json.RawMessage `json:"apolloCache"`
				Filter      struct {
					Page   int `json:"page"`
					Limit  int `json:"limit"`
					Offset int `json:"offset"`
				} `json:"filter"`
			} `json:"pageProps"`
		} `json:"props"`
	}
	if err := json.Unmarshal([]byte(m[1]), &root); err != nil {
		return nil, fmt.Errorf("bezrealitky: разбор NEXT_DATA: %w", err)
	}
	var out []scan.Listing
	for k, raw := range root.Props.PageProps.ApolloCache {
		if !strings.HasPrefix(k, "Advert:") {
			continue
		}
		ls, err := parseAdvert(raw, origin)
		if err != nil {
			continue
		}
		if ls != nil {
			out = append(out, *ls)
		}
	}
	return out, nil
}

func parseAdvert(raw json.RawMessage, origin string) (*scan.Listing, error) {
	var a map[string]any
	if err := json.Unmarshal(raw, &a); err != nil {
		return nil, err
	}
	id, _ := a["id"].(string)
	uri, _ := a["uri"].(string)
	if id == "" || uri == "" {
		return nil, fmt.Errorf("нет id/uri")
	}
	lat, lng := gpsOf(a["gps"])
	ls := scan.Listing{
		ExternalID: id,
		URL:        strings.TrimRight(origin, "/") + "/nemovitosti-byty-domy/" + uri,
	}
	if p, cur, ok := priceOf(a["price"], a["currency"]); ok {
		if (cur == "CZK" || cur == "") && p < 100000 {
			ls.Attributes["price_placeholder"] = true
		} else {
			ls.PriceMinor = &p
			ls.Currency = &cur
		}
	}
	if s := numStr(a["surface"]); s != "" {
		ls.AreaSqM = &s
	}
	pt := mapEstate(str(a["estateType"]))
	if pt != "" {
		ls.PropertyType = &pt
	}
	if lat != nil {
		ls.Lat, ls.Lng = lat, lng
	}
	if addr := strKeyed(a, "address"); addr != "" {
		ls.Address = &addr
	}
	ls.Attributes = map[string]any{}
	if d := str(a["disposition"]); d != "" {
		ls.Attributes["disposition"] = d
	}
	if t := str(a["offerType"]); t != "" {
		ls.Attributes["offer_type"] = t
	}
	if t := str(a["type"]); t != "" {
		ls.Attributes["seller_type_raw"] = t
	}
	lang := "cs"
	ls.LanguageOriginal = &lang
	return &ls, nil
}

// InCZbbox — объявление в грубом bbox ЧР (проба vypis: смесь DE/CZ/SK).
func InCZbbox(lat, lng *float64) bool {
	if lat == nil || lng == nil {
		return false
	}
	return *lat >= 48.5 && *lat <= 51.1 && *lng >= 12.0 && *lng <= 19.0
}

func str(v any) string {
	s, _ := v.(string)
	return s
}

func strKeyed(m map[string]any, prefix string) string {
	if s, ok := m[prefix].(string); ok {
		return s
	}
	for k, v := range m {
		if strings.HasPrefix(k, prefix) {
			if s, ok := v.(string); ok {
				return s
			}
		}
	}
	return ""
}

func numStr(v any) string {
	switch t := v.(type) {
	case float64:
		return strconv.FormatFloat(t, 'f', -1, 64)
	case json.Number:
		return t.String()
	case string:
		return t
	}
	return ""
}

func priceOf(price, currency any) (minor int64, cur string, ok bool) {
	cur = strings.ToUpper(str(currency))
	if cur == "" {
		cur = "CZK"
	}
	var major float64
	switch t := price.(type) {
	case float64:
		major = t
	case json.Number:
		major, _ = t.Float64()
	default:
		return 0, "", false
	}
	if major <= 0 {
		return 0, "", false
	}
	return int64(major * 100), cur, true
}

func gpsOf(v any) (*float64, *float64) {
	m, ok := v.(map[string]any)
	if !ok {
		return nil, nil
	}
	lat, ok1 := asFloat(m["lat"])
	lng, ok2 := asFloat(m["lng"])
	if !ok1 || !ok2 {
		return nil, nil
	}
	return &lat, &lng
}

func asFloat(v any) (float64, bool) {
	switch t := v.(type) {
	case float64:
		return t, true
	case json.Number:
		f, err := t.Float64()
		return f, err == nil
	}
	return 0, false
}

func mapEstate(s string) string {
	switch strings.ToUpper(s) {
	case "BYT":
		return "flat"
	case "DUM", "DŮM":
		return "house"
	case "POZEMEK":
		return "land"
	default:
		if s == "" {
			return ""
		}
		return strings.ToLower(s)
	}
}

func mapDeal(s string) string {
	switch strings.ToUpper(s) {
	case "PRODEJ":
		return "sale"
	case "PRONAJEM", "PRONÁJEM":
		return "rent"
	}
	return ""
}

func mapDisposition(disp string) int {
	d := strings.ToUpper(disp)
	switch {
	case strings.Contains(d, "GARSONIERA") || strings.Contains(d, "1_KK") || strings.Contains(d, "1_1") || strings.Contains(d, "1_IZB"):
		return 1
	case strings.Contains(d, "2_KK") || strings.Contains(d, "2_1") || strings.Contains(d, "2_IZB"):
		return 2
	case strings.Contains(d, "3_KK") || strings.Contains(d, "3_1") || strings.Contains(d, "3_IZB"):
		return 3
	case strings.Contains(d, "4_KK") || strings.Contains(d, "4_1") || strings.Contains(d, "4_IZB"):
		return 4
	case strings.Contains(d, "5_KK") || strings.Contains(d, "5_1") || strings.Contains(d, "5_IZB"):
		return 5
	case strings.Contains(d, "6_KK") || strings.Contains(d, "6_1") || strings.Contains(d, "6_IZB"):
		return 6
	case strings.Contains(d, "7_KK") || strings.Contains(d, "7_1") || strings.Contains(d, "7_IZB"):
		return 7
	default:
		return 0
	}
}

type GraphQLAdvert struct {
	ID          string  `json:"id"`
	URI         string  `json:"uri"`
	EstateType  string  `json:"estateType"`
	OfferType   string  `json:"offerType"`
	Disposition string  `json:"disposition"`
	Address     string  `json:"address"`
	Surface     float64 `json:"surface"`
	Price       int64   `json:"price"`
	Charges     int64   `json:"charges"`
	Currency    string  `json:"currency"`
	GPS         *struct {
		Lat float64 `json:"lat"`
		Lng float64 `json:"lng"`
	} `json:"gps"`
	MainImage *struct {
		URL string `json:"url"`
	} `json:"mainImage"`
	RuianID *string `json:"ruianId"`
	Type    *string `json:"type"`
}

type GraphQLResponse struct {
	Data struct {
		ListAdverts struct {
			TotalCount int             `json:"totalCount"`
			List       []GraphQLAdvert `json:"list"`
		} `json:"listAdverts"`
	} `json:"data"`
	Errors []struct {
		Message string `json:"message"`
	} `json:"errors"`
}

// DetermineGeoConfidence определяет точность геопривязки bezrealitky:
// ruianId (не пустой и не "0") означает точную адресную точку RÚIAN -> building;
// при наличии улицы без ruianId -> street; иначе при координатах -> municipality.
func DetermineGeoConfidence(ruianID any, street string, lat, lng float64) string {
	if ruianID != nil {
		s := strings.TrimSpace(fmt.Sprint(ruianID))
		if s != "" && s != "0" && s != "<nil>" {
			return "building"
		}
	}
	if strings.TrimSpace(street) != "" {
		return "street"
	}
	if lat != 0 || lng != 0 {
		return "municipality"
	}
	return ""
}

// ParseGraphQLResponse разбирает ответ GraphQL api.bezrealitky.cz.
func ParseGraphQLResponse(body []byte, originURL string) (int, []scan.Listing, error) {
	var resp GraphQLResponse
	if err := json.Unmarshal(body, &resp); err != nil {
		return 0, nil, fmt.Errorf("bezrealitky: JSON: %w", err)
	}
	if len(resp.Errors) > 0 && len(resp.Data.ListAdverts.List) == 0 {
		return 0, nil, fmt.Errorf("bezrealitky: GraphQL error: %s", resp.Errors[0].Message)
	}

	total := resp.Data.ListAdverts.TotalCount
	items := resp.Data.ListAdverts.List
	out := make([]scan.Listing, 0, len(items))
	lang := "cs"

	for _, a := range items {
		if a.ID == "" || a.URI == "" {
			continue
		}
		u := originURL + "/nemovitosti-byty-domy/" + a.URI
		l := scan.Listing{
			ExternalID:       a.ID,
			URL:              u,
			LanguageOriginal: &lang,
			Attributes:       map[string]any{},
		}

		if pt := mapEstate(a.EstateType); pt != "" {
			l.PropertyType = &pt
		}

		if rooms := mapDisposition(a.Disposition); rooms > 0 {
			l.Rooms = &rooms
		}

		if a.Price > 0 {
			cur := strings.ToUpper(a.Currency)
			if cur == "" {
				cur = "CZK"
			}
			if (cur == "CZK" || cur == "") && a.Price < 1000 {
				l.Attributes["price_placeholder"] = true
			} else {
				minor := a.Price * 100
				l.PriceMinor = &minor
				l.Currency = &cur
			}
		}

		if a.Surface > 0 {
			s := strconv.FormatFloat(a.Surface, 'f', 2, 64)
			l.AreaSqM = &s
			l.Attributes["area_sqm"] = s
		}

		if a.GPS != nil && a.GPS.Lat != 0 && a.GPS.Lng != 0 {
			lat, lng := a.GPS.Lat, a.GPS.Lng
			l.Lat = &lat
			l.Lng = &lng
			src := "source"
			conf := DetermineGeoConfidence(a.RuianID, "", lat, lng)
			l.GeoSource = &src
			l.GeoConfidence = &conf
		}

		if a.Address != "" {
			addr := strings.TrimSpace(a.Address)
			l.Address = &addr
		}

		if a.MainImage != nil && a.MainImage.URL != "" {
			l.PhotoURLs = append(l.PhotoURLs, a.MainImage.URL)
		}

		if a.RuianID != nil && *a.RuianID != "" {
			l.Attributes["ruian_id"] = *a.RuianID
		}
		if a.Charges > 0 {
			l.Attributes["charges"] = a.Charges
		}
		if a.Disposition != "" {
			l.Attributes["disposition"] = a.Disposition
		}

		out = append(out, l)
	}

	return total, out, nil
}
