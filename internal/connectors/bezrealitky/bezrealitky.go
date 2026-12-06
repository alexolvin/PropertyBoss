// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06

package bezrealitky

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"propertyboss/internal/ratelimit"
	"propertyboss/internal/scan"
)

const SourceID = "bezrealitky"

const (
	origin          = "https://www.bezrealitky.cz"
	graphqlEndpoint = "https://api.bezrealitky.cz/graphql/"
	userAgent       = "PropertyBoss/0.3 (real-estate price monitoring)"
	pageSize        = 50
	regionIDCzech   = "161" // Česká republika
)

const advertsQuery = `
query ListAdverts($offerType: [OfferType!], $estateType: [EstateType!], $regionId: ID, $limit: Int!, $offset: Int!) {
  listAdverts(offerType: $offerType, estateType: $estateType, regionId: $regionId, limit: $limit, offset: $offset) {
    totalCount
    list {
      id
      uri
      estateType
      offerType
      disposition
      address(locale: CS)
      surface
      price
      charges
      currency
      gps {
        lat
        lng
      }
      mainImage {
        url(filter: RECORD_MAIN)
      }
      ruianId
      type
    }
  }
}
`

func init() {
	scan.Register(&Connector{http: &http.Client{Timeout: 30 * time.Second}})
}

type Connector struct {
	http  *http.Client
	delay time.Duration
}

func (c *Connector) SetPageDelay(d time.Duration) { c.delay = d }
func (c *Connector) SourceID() string             { return SourceID }

func (c *Connector) Scan(ctx context.Context, cfg scan.SearchConfig) ([]scan.Listing, *scan.Issue, error) {
	offerType, err := resolveOfferType(cfg.DealType)
	if err != nil {
		return nil, nil, err
	}
	estateType, err := resolveEstateType(cfg.PropertyType)
	if err != nil {
		return nil, nil, err
	}

	var all []scan.Listing
	seen := map[string]bool{}
	total := 0

	for offset := 0; offset <= 20000; offset += pageSize {
		if err := ctx.Err(); err != nil {
			return all, &scan.Issue{Kind: scan.FailNetwork, Message: err.Error()}, nil
		}

		if c.delay > 0 && offset > 0 {
			select {
			case <-ctx.Done():
				return all, &scan.Issue{Kind: scan.FailNetwork, Message: ctx.Err().Error()}, nil
			case <-time.After(c.delay):
			}
		}

		vars := map[string]any{
			"offerType":  []string{offerType},
			"estateType": []string{estateType},
			"regionId":   regionIDCzech,
			"limit":      pageSize,
			"offset":     offset,
		}

		body, err := c.postGraphQL(ctx, advertsQuery, vars)
		if err != nil {
			if len(all) == 0 {
				return nil, nil, err
			}
			return all, &scan.Issue{Kind: scan.Classify(err), Message: fmt.Sprintf("offset %d: %v", offset, err)}, nil
		}

		totalCount, items, err := ParseGraphQLResponse(body, origin)
		if err != nil {
			if len(all) == 0 {
				return nil, &scan.Issue{Kind: scan.FailLayoutChange, Message: err.Error()}, nil
			}
			return all, &scan.Issue{Kind: scan.FailLayoutChange, Message: err.Error()}, nil
		}

		if offset == 0 {
			total = totalCount
		}

		if len(items) == 0 {
			break
		}

		for _, item := range items {
			if seen[item.ExternalID] {
				continue
			}
			seen[item.ExternalID] = true
			all = append(all, item)
		}

		if len(all) >= total || len(items) < pageSize {
			break
		}
	}

	return all, nil, nil
}

func (c *Connector) postGraphQL(ctx context.Context, query string, variables map[string]any) ([]byte, error) {
	if err := ratelimit.WaitSource(ctx); err != nil {
		return nil, scan.NewFail(scan.FailNetwork, err)
	}

	payload := map[string]any{
		"query":     query,
		"variables": variables,
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, graphqlEndpoint, bytes.NewReader(raw))
	if err != nil {
		return nil, scan.NewFail(scan.FailNetwork, err)
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	resp, err := c.http.Do(req)
	if err != nil {
		return nil, scan.NewFail(scan.FailNetwork, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusTooManyRequests {
		return nil, scan.NewFailf(scan.FailHTTP429, "POST %s: 429", graphqlEndpoint)
	}
	if resp.StatusCode >= 400 {
		return nil, scan.NewFailf(scan.FailNetwork, "POST %s: HTTP %d", graphqlEndpoint, resp.StatusCode)
	}

	return io.ReadAll(io.LimitReader(resp.Body, 10<<20))
}

func resolveOfferType(dealType string) (string, error) {
	switch strings.ToLower(dealType) {
	case "sale":
		return "PRODEJ", nil
	case "rent":
		return "PRONAJEM", nil
	default:
		return "", fmt.Errorf("bezrealitky: неизвестный deal_type %q", dealType)
	}
}

func resolveEstateType(propertyType *string) (string, error) {
	if propertyType == nil {
		return "BYT", nil
	}
	switch strings.ToLower(*propertyType) {
	case "flat":
		return "BYT", nil
	case "house":
		return "DUM", nil
	case "land":
		return "POZEMEK", nil
	default:
		return "", fmt.Errorf("bezrealitky: неизвестный property_type %q", *propertyType)
	}
}
