// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06

package lovec_realit

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"propertyboss/internal/ratelimit"
	"propertyboss/internal/scan"
)

const SourceID = "lovec-realit"
const UserAgent = "PropertyBoss/0.3 (real-estate price monitoring)"

func init() {
	scan.Register(&Connector{
		http: &http.Client{Timeout: 30 * time.Second},
	})
}

type Connector struct {
	http      *http.Client
	pageDelay time.Duration
}

func (c *Connector) SourceID() string { return SourceID }

func (c *Connector) SetPageDelay(d time.Duration) {
	c.pageDelay = d
}

func (c *Connector) Scan(ctx context.Context, cfg scan.SearchConfig) ([]scan.Listing, *scan.Issue, error) {
	basePath, err := resolveCategoryPath(cfg)
	if err != nil {
		return nil, nil, err
	}

	var all []scan.Listing
	seen := map[string]bool{}
	total := 0
	totalPages := 1

	for page := 1; page <= 1000; page++ {
		if err := ctx.Err(); err != nil {
			return all, &scan.Issue{Kind: scan.FailNetwork, Message: err.Error()}, nil
		}

		pageURL := Origin + basePath
		if page > 1 {
			pageURL = Origin + basePath + fmt.Sprintf("?page=%d", page)
		}

		if c.pageDelay > 0 && page > 1 {
			select {
			case <-ctx.Done():
				return all, &scan.Issue{Kind: scan.FailNetwork, Message: ctx.Err().Error()}, nil
			case <-time.After(c.pageDelay):
			}
		}

		body, err := c.fetch(ctx, pageURL)
		if err != nil {
			if len(all) == 0 {
				return nil, nil, err
			}
			return all, &scan.Issue{Kind: scan.Classify(err), Message: err.Error()}, nil
		}

		data, err := ParseListingPage(string(body))
		if err != nil {
			if len(all) == 0 {
				return nil, &scan.Issue{Kind: scan.FailLayoutChange, Message: err.Error()}, nil
			}
			return all, &scan.Issue{Kind: scan.FailLayoutChange, Message: err.Error()}, nil
		}

		if page == 1 {
			total = data.Total
			totalPages = (total + 19) / 20
			if totalPages < 1 {
				totalPages = 1
			}
		}

		if len(data.Items) == 0 {
			break
		}

		for _, item := range data.Items {
			if seen[item.ExternalID] {
				continue
			}
			seen[item.ExternalID] = true
			all = append(all, item)
		}

		if page >= totalPages || len(all) >= total {
			break
		}
	}

	return all, nil, nil
}

func (c *Connector) fetch(ctx context.Context, targetURL string) ([]byte, error) {
	if err := ratelimit.WaitSource(ctx); err != nil {
		return nil, scan.NewFail(scan.FailNetwork, err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", UserAgent)
	req.Header.Set("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")

	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusTooManyRequests {
		return nil, scan.NewFailf(scan.FailHTTP429, "GET %s: 429", targetURL)
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("lovec-realit: HTTP %d %s", resp.StatusCode, resp.Status)
	}

	return io.ReadAll(resp.Body)
}

func resolveCategoryPath(cfg scan.SearchConfig) (string, error) {
	deal := strings.ToLower(cfg.DealType)
	var prop string
	if cfg.PropertyType != nil {
		prop = strings.ToLower(*cfg.PropertyType)
	}

	switch deal {
	case "sale":
		switch prop {
		case "flat":
			return "/inzeraty/byty/prodej", nil
		case "house":
			return "/inzeraty/domy/prodej", nil
		default:
			return "/inzeraty/byty/prodej", nil
		}
	case "rent":
		switch prop {
		case "flat":
			return "/inzeraty/byty/pronajem", nil
		case "house":
			return "/inzeraty/domy/pronajem", nil
		default:
			return "/inzeraty/byty/pronajem", nil
		}
	default:
		return "", fmt.Errorf("lovec-realit: неподдерживаемый deal_type %q", cfg.DealType)
	}
}
