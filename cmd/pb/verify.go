package main

import (
	"bytes"
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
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
SELECT o.id, ol.external_id, rl.source_url, o.area_sqm::text, o.property_type, o.deal_type, o.current_price_minor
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
	type row struct {
		id, ext, url string
		area         *string
		ptype, deal  string
		price        *int64
	}
	var sample []row
	for rows.Next() {
		var r row
		if err := rows.Scan(&r.id, &r.ext, &r.url, &r.area, &r.ptype, &r.deal, &r.price); err != nil {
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
	okN := 0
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
		var livePriceMinor *int64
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

		case ulovdomov.SourceID:
			d, err := ulovdomov.ParseDetailHTML(string(body))
			if err != nil {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "parse", OK: false, Note: err.Error()})
				continue
			}
			livePriceMinor = d.PriceMinor

		case lovec_realit.SourceID:
			d, err := lovec_realit.ParseDetail(string(body))
			if err != nil {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "parse", OK: false, Note: err.Error()})
				continue
			}
			livePriceMinor = d.PriceMinor

		case bezrealitky.SourceID:
			// Для bezrealitky запрашиваем актуальную цену через GraphQL
			reqPayload, _ := json.Marshal(map[string]string{
				"query": fmt.Sprintf(`query { advert(id: %q) { price currency } }`, r.ext),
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
						Price int64 `json:"price"`
					} `json:"advert"`
				} `json:"data"`
			}
			decodeErr := json.NewDecoder(resp.Body).Decode(&gqlResp)
			resp.Body.Close()
			if decodeErr != nil || gqlResp.Data.Advert == nil {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "parse", OK: false, Note: "не удалось получить advert из GraphQL"})
				continue
			}
			if gqlResp.Data.Advert.Price > 0 {
				m := gqlResp.Data.Advert.Price * 100
				livePriceMinor = &m
			}

		default:
			diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "parser", OK: false,
				Note: "НЕ ИЗМЕРЕНО: парсер источника не зарегистрирован в verify-sample"})
			continue
		}

		// цена: расхождение допустимо, если raw_listings скана уже имел то же, что БД
		liveP := ""
		if livePriceMinor != nil {
			liveP = fmt.Sprintf("%d", *livePriceMinor)
		}
		dbP := ""
		if r.price != nil {
			dbP = fmt.Sprintf("%d", *r.price)
		}
		priceOK := liveP == dbP
		if !priceOK {
			var rawP *int64
			_ = pool.QueryRow(ctx, `SELECT price_minor FROM raw_listings WHERE source_id=$1 AND external_id=$2 ORDER BY fetched_at DESC LIMIT 1`,
				sourceID, r.ext).Scan(&rawP)
			if (rawP == nil && r.price == nil) || (rawP != nil && r.price != nil && *rawP == *r.price) {
				diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "price", DB: dbP, Live: liveP, OK: true, Note: "цена площадки изменилась; БД=raw_listings"})
				okN++
				continue
			}
		}
		if priceOK {
			okN++
		} else {
			diffs = append(diffs, cmp{ObjectID: r.id, URL: r.url, Field: "price", DB: dbP, Live: liveP, OK: false})
		}
	}
	out := map[string]any{
		"source_id": sourceID, "n": *n, "seed": *seed, "got": len(sample),
		"compared_fields": []string{"price"},
		"ok": okN, "diffs": diffs, "at": time.Now().UTC().Format(time.RFC3339),
		"ua": ua, "requests": cli.Requests(),
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	if err := enc.Encode(out); err != nil {
		return err
	}
	log.Printf("verify-sample: source=%s n=%d got=%d ok=%d diffs=%d", sourceID, *n, len(sample), okN, len(diffs))
	return nil
}
