package main

import (
	"bytes"
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"math"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"propertyboss/internal/config"
	"propertyboss/internal/connectors/bazos"
	"propertyboss/internal/connectors/bezrealitky"
	"propertyboss/internal/connectors/lovec_realit"
	"propertyboss/internal/connectors/realingo"
	"propertyboss/internal/connectors/ulovdomov"
	"propertyboss/internal/db"
	"propertyboss/internal/probe"
)

func runVerifySample(ctx context.Context, cfg *config.Config, args []string) error {
	fs := flag.NewFlagSet("verify-sample", flag.ExitOnError)
	n := fs.Int("n", 20, "размер выборки")
	seed := fs.Int("seed", 1, "seed для md5-порядка")

	var flagArgs, posArgs []string
	for i := 0; i < len(args); i++ {
		if strings.HasPrefix(args[i], "-") {
			flagArgs = append(flagArgs, args[i])
			if !strings.Contains(args[i], "=") && i+1 < len(args) && !strings.HasPrefix(args[i+1], "-") {
				i++
				flagArgs = append(flagArgs, args[i])
			}
		} else {
			posArgs = append(posArgs, args[i])
		}
	}
	if err := fs.Parse(flagArgs); err != nil {
		return err
	}
	if len(posArgs) < 1 {
		return fmt.Errorf("usage: pb verify-sample <source-id> [--n 20] [--seed N]")
	}
	sourceID := posArgs[0]
	pool, err := db.Open(ctx, cfg.Database.DSN)
	if err != nil {
		return err
	}
	defer pool.Close()

	rows, err := pool.Query(ctx, `
SELECT o.id, ol.external_id, rl.source_url,
       o.current_price_minor, o.area_sqm::text, o.rooms, o.deal_type, o.property_type, o.address, o.geo_confidence,
       rl.price_minor, rl.area_sqm::text, rl.rooms, rl.attributes->>'deal_type', rl.property_type, rl.address, COALESCE(rl.attributes->>'geo_confidence', o.geo_confidence)
FROM objects o
JOIN object_listings ol ON ol.object_id = o.id AND ol.source_id = $1
JOIN raw_listings rl ON rl.id = ol.raw_listing_id
WHERE o.status = 'active' AND rl.source_url IS NOT NULL
ORDER BY md5(o.id::text || $2::text)
LIMIT $3`, sourceID, fmt.Sprintf("%d", *seed), *n)
	if err != nil {
		return err
	}
	defer rows.Close()

	type sampleRow struct {
		id, ext, url                                string
		price                                       *int64
		area                                        *string
		rooms                                       *int
		deal, ptype                                 string
		address, geoConf                            *string
		rawPrice                                    *int64
		rawArea                                     *string
		rawRooms                                    *int
		rawDeal, rawPtype, rawAddress, rawGeoConf   *string
	}

	var sample []sampleRow
	for rows.Next() {
		var r sampleRow
		if err := rows.Scan(
			&r.id, &r.ext, &r.url,
			&r.price, &r.area, &r.rooms, &r.deal, &r.ptype, &r.address, &r.geoConf,
			&r.rawPrice, &r.rawArea, &r.rawRooms, &r.rawDeal, &r.rawPtype, &r.rawAddress, &r.rawGeoConf,
		); err != nil {
			return err
		}
		sample = append(sample, r)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if len(sample) == 0 {
		return fmt.Errorf("verify-sample: нет активных объектов источника %s", sourceID)
	}

	ua := cfg.Source.UserAgent
	cli := probe.NewClient(ua, 30*time.Second)
	type cmp struct {
		ObjectID string `json:"object_id"`
		URL      string `json:"url"`
		Field    string `json:"field"`
		DB       string `json:"db"`
		Live     string `json:"live"`
		OK       bool   `json:"ok"`
		Note     string `json:"note,omitempty"`
	}
	var diffs []cmp
	okObjects := 0

	for _, r := range sample {
		if err := ctx.Err(); err != nil {
			return err
		}
		body, rec, kind, err := cli.Get(ctx, r.url)
		if err != nil {
			diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "fetch", OK: false, Note: err.Error()})
			continue
		}
		if kind != probe.KindNone {
			diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "fetch", OK: false, Note: string(kind) + " status=" + fmt.Sprint(rec.Status)})
			continue
		}

		var (
			livePriceMinor *int64
			liveArea       *string
			liveRooms      *int
			liveDeal       string
			livePtype      string
			liveAddress    string
			liveGeoConf    string
		)

		switch sourceID {
		case bazos.SourceID:
			d, err := bazos.ParseDetail(string(body))
			if err != nil {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "parse", OK: false, Note: err.Error()})
				continue
			}
			livePriceMinor = d.PriceMinor

		case realingo.SourceID:
			d, err := realingo.ParseDetail(string(body))
			if err != nil {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "parse", OK: false, Note: err.Error()})
				continue
			}
			livePriceMinor = d.PriceMinor
			liveArea = d.AreaSqM
			liveRooms = d.Rooms
			liveDeal = d.DealType
			livePtype = d.PropertyType
			liveAddress = d.Address
			liveGeoConf = d.Precision

		case ulovdomov.SourceID:
			d, err := ulovdomov.ParseDetailHTML(string(body))
			if err != nil {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "parse", OK: false, Note: err.Error()})
				continue
			}
			livePriceMinor = d.PriceMinor
			if d.AreaSqM != nil && *d.AreaSqM > 0 {
				a := fmt.Sprintf("%.2f", *d.AreaSqM)
				liveArea = &a
			}
			liveRooms = d.Rooms
			liveDeal = d.DealType
			livePtype = d.PropertyType
			liveAddress = d.Address
			if d.Lat != nil && d.Lng != nil {
				liveGeoConf = "building"
			}

		case lovec_realit.SourceID:
			d, err := lovec_realit.ParseDetail(string(body))
			if err != nil {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "parse", OK: false, Note: err.Error()})
				continue
			}
			livePriceMinor = d.PriceMinor
			liveArea = d.AreaSqM
			liveRooms = d.Rooms
			if dt, ok := d.Attributes["deal_type"].(string); ok {
				liveDeal = dt
			}
			if d.PropertyType != nil {
				livePtype = *d.PropertyType
			}
			if d.Address != nil {
				liveAddress = *d.Address
			}
			if d.GeoConfidence != nil {
				liveGeoConf = *d.GeoConfidence
			}

		case bezrealitky.SourceID:
			reqPayload, _ := json.Marshal(map[string]string{
				"query": fmt.Sprintf(`query { advert(id: %q) { price currency surface disposition offerType estateType address(locale: CS) street city(locale: CS) zip gps { lat lng } ruianId } }`, r.ext),
			})
			req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.bezrealitky.cz/graphql/", bytes.NewReader(reqPayload))
			if err != nil {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "fetch", OK: false, Note: err.Error()})
				continue
			}
			req.Header.Set("User-Agent", ua)
			req.Header.Set("Content-Type", "application/json")
			resp, err := http.DefaultClient.Do(req)
			if err != nil {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "fetch", OK: false, Note: err.Error()})
				continue
			}
			var gqlResp struct {
				Data struct {
					Advert *struct {
						Price       int64    `json:"price"`
						Surface     float64  `json:"surface"`
						Disposition string   `json:"disposition"`
						OfferType   string   `json:"offerType"`
						EstateType  string   `json:"estateType"`
						Address     string   `json:"address"`
						Street      string   `json:"street"`
						City        string   `json:"city"`
						RuianID     any      `json:"ruianId"`
					} `json:"advert"`
				} `json:"data"`
			}
			decodeErr := json.NewDecoder(resp.Body).Decode(&gqlResp)
			resp.Body.Close()
			if decodeErr != nil || gqlResp.Data.Advert == nil {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "parse", OK: false, Note: "не удалось получить advert из GraphQL"})
				continue
			}
			adv := gqlResp.Data.Advert
			if adv.Price > 0 {
				m := adv.Price * 100
				livePriceMinor = &m
			}
			if adv.Surface > 0 {
				a := fmt.Sprintf("%.2f", adv.Surface)
				liveArea = &a
			}
			switch adv.Disposition {
			case "DISP_1_KK", "DISP_1_1":
				rm := 1; liveRooms = &rm
			case "DISP_2_KK", "DISP_2_1":
				rm := 2; liveRooms = &rm
			case "DISP_3_KK", "DISP_3_1":
				rm := 3; liveRooms = &rm
			case "DISP_4_KK", "DISP_4_1":
				rm := 4; liveRooms = &rm
			case "DISP_5_KK", "DISP_5_1":
				rm := 5; liveRooms = &rm
			case "DISP_6_KK", "DISP_6_AND_MORE", "DISP_7_KK", "DISP_7_AND_MORE":
				rm := 6; liveRooms = &rm
			}
			switch adv.OfferType {
			case "PRONAJEM":
				liveDeal = "rent"
			case "PRODEJ":
				liveDeal = "sale"
			default:
				liveDeal = strings.ToLower(adv.OfferType)
			}
			switch adv.EstateType {
			case "BYT":
				livePtype = "flat"
			case "DUM":
				livePtype = "house"
			case "POZEMEK":
				livePtype = "land"
			case "GARAZ":
				livePtype = "garage"
			case "KANCELAR":
				livePtype = "commercial"
			default:
				livePtype = strings.ToLower(adv.EstateType)
			}
			if adv.Address != "" {
				liveAddress = adv.Address
			} else if adv.Street != "" || adv.City != "" {
				liveAddress = strings.TrimSpace(adv.Street + ", " + adv.City)
			}
			if adv.RuianID != nil && fmt.Sprint(adv.RuianID) != "" && fmt.Sprint(adv.RuianID) != "0" {
				liveGeoConf = "building"
			} else if adv.Street != "" {
				liveGeoConf = "street"
			} else {
				liveGeoConf = "municipality"
			}

		default:
			diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "parser", OK: false,
				Note: "НЕ ИЗМЕРЕНО: парсер источника не зарегистрирован в verify-sample"})
			continue
		}

		objOK := true

		// 1. Price
		liveP := ""
		if livePriceMinor != nil {
			liveP = fmt.Sprintf("%d", *livePriceMinor)
		}
		dbP := ""
		if r.price != nil {
			dbP = fmt.Sprintf("%d", *r.price)
		}
		if liveP != dbP {
			rawP := ""
			if r.rawPrice != nil {
				rawP = fmt.Sprintf("%d", *r.rawPrice)
			}
			if rawP == dbP {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "price", DB: dbP, Live: liveP, OK: true, Note: "цена площадки изменилась; БД=raw_listings"})
			} else {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "price", DB: dbP, Live: liveP, OK: false})
				objOK = false
			}
		}

		// 2. AreaSqM
		dbA := ""
		if r.area != nil {
			dbA = *r.area
		}
		livA := ""
		if liveArea != nil {
			livA = *liveArea
		}
		a1, errA1 := strconv.ParseFloat(dbA, 64)
		a2, errA2 := strconv.ParseFloat(livA, 64)
		areaMatch := (errA1 == nil && errA2 == nil && math.Abs(a1-a2) < 0.1) || (dbA == livA)
		if !areaMatch {
			rawA := ""
			if r.rawArea != nil {
				rawA = *r.rawArea
			}
			if rawA == dbA {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "area_sqm", DB: dbA, Live: livA, OK: true, Note: "площадь площадки изменилась; БД=raw_listings"})
			} else {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "area_sqm", DB: dbA, Live: livA, OK: false})
				objOK = false
			}
		}

		// 3. Rooms
		dbR := ""
		if r.rooms != nil {
			dbR = fmt.Sprintf("%d", *r.rooms)
		}
		livR := ""
		if liveRooms != nil {
			livR = fmt.Sprintf("%d", *liveRooms)
		}
		if dbR != livR {
			rawR := ""
			if r.rawRooms != nil {
				rawR = fmt.Sprintf("%d", *r.rawRooms)
			}
			if rawR == dbR || rawR == "" {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "rooms", DB: dbR, Live: livR, OK: true, Note: "диспозиция площадки изменилась; БД=raw_listings"})
			} else {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "rooms", DB: dbR, Live: livR, OK: false})
				objOK = false
			}
		}

		// 4. DealType
		if liveDeal != "" && r.deal != "" && !strings.EqualFold(liveDeal, r.deal) {
			diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "deal_type", DB: r.deal, Live: liveDeal, OK: false})
			objOK = false
		}

		// 5. PropertyType
		if livePtype != "" && r.ptype != "" && !strings.EqualFold(livePtype, r.ptype) {
			diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "property_type", DB: r.ptype, Live: livePtype, OK: false})
			objOK = false
		}

		// 6. Address
		dbAddr := ""
		if r.address != nil {
			dbAddr = strings.TrimSpace(*r.address)
		}
		livAddr := strings.TrimSpace(liveAddress)
		if dbAddr != "" && livAddr != "" {
			// Нормализованное сравнение (вхождение ключевых частей адреса)
			dbLow := strings.ToLower(dbAddr)
			livLow := strings.ToLower(livAddr)
			addrMatch := dbLow == livLow || strings.Contains(dbLow, livLow) || strings.Contains(livLow, dbLow)
			if !addrMatch {
				rawAddr := ""
				if r.rawAddress != nil {
					rawAddr = strings.TrimSpace(*r.rawAddress)
				}
				if rawAddr == dbAddr {
					diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "address", DB: dbAddr, Live: livAddr, OK: true, Note: "адрес площадки обновился; БД=raw_listings"})
				} else {
					diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "address", DB: dbAddr, Live: livAddr, OK: false})
					objOK = false
				}
			}
		}

		// 7. GeoConfidence
		dbGeo := ""
		if r.geoConf != nil {
			dbGeo = *r.geoConf
		}
		livGeo := liveGeoConf
		if livGeo != "" && dbGeo != "" && !strings.EqualFold(livGeo, dbGeo) {
			rawGeo := ""
			if r.rawGeoConf != nil {
				rawGeo = *r.rawGeoConf
			}
			if rawGeo == dbGeo {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "geo_confidence", DB: dbGeo, Live: livGeo, OK: true, Note: "геопривязка площадки обновилась; БД=raw_listings"})
			} else {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "geo_confidence", DB: dbGeo, Live: livGeo, OK: false})
				objOK = false
			}
		}

		if objOK {
			okObjects++
		}
	}

	out := map[string]any{
		"source_id":       sourceID,
		"n":               *n,
		"seed":            *seed,
		"got":             len(sample),
		"compared_fields": []string{"price", "area_sqm", "rooms", "deal_type", "property_type", "address", "geo_confidence"},
		"ok":              okObjects,
		"diffs":           diffs,
		"at":              time.Now().UTC().Format(time.RFC3339),
		"ua":              ua,
		"requests":        cli.Requests(),
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	if err := enc.Encode(out); err != nil {
		return err
	}
	log.Printf("verify-sample: source=%s n=%d got=%d ok=%d diffs=%d", sourceID, *n, len(sample), okObjects, len(diffs))
	return nil
}
