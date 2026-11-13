package realingo

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"propertyboss/internal/scan"
)

const SourceID = "realingo"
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
			pageURL = Origin + basePath + fmt.Sprintf("%d_strana/", page)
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
			totalPages = (total + 39) / 40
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

	// Обогащение деталями (исходный URL площадки / source_platform_url) для собранных объявлений
	if len(all) > 0 {
		c.enrichDetails(ctx, all)
	}

	return all, nil, nil
}

func (c *Connector) enrichDetails(ctx context.Context, listings []scan.Listing) {
	// Ограниченный пул воркеров для вежливого сбора деталей
	workers := 4
	ch := make(chan int, len(listings))
	for i := range listings {
		ch <- i
	}
	close(ch)

	var wg sync.WaitGroup
	for w := 0; w < workers; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for idx := range ch {
				if ctx.Err() != nil {
					return
				}
				l := &listings[idx]
				body, err := c.fetch(ctx, l.URL)
				if err != nil {
					continue
				}
				det, err := ParseDetail(string(body))
				if err != nil || det == nil {
					continue
				}
				if det.ExternalURL != "" {
					l.Attributes["source_platform_url"] = det.ExternalURL
				}
				if det.Description != "" {
					l.Description = &det.Description
				}
				if det.SellerType != "" {
					l.Attributes["seller_type"] = det.SellerType
				}
			}
		}()
	}
	wg.Wait()
}

func (c *Connector) fetch(ctx context.Context, targetURL string) ([]byte, error) {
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
		return nil, fmt.Errorf("realingo: HTTP %d %s", resp.StatusCode, resp.Status)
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
			return "/prodej_byty/cr/", nil
		case "house":
			return "/prodej_domy/cr/", nil
		default:
			return "/prodej_byty/cr/", nil
		}
	case "rent":
		switch prop {
		case "flat":
			return "/pronajem_byty/cr/", nil
		case "house":
			return "/pronajem_domy/cr/", nil
		default:
			return "/pronajem_byty/cr/", nil
		}
	default:
		return "", fmt.Errorf("realingo: неподдерживаемый deal_type %q", cfg.DealType)
	}
}
