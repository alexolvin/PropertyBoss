// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06

// client.go — OpenAI-совместимый LLM-клиент извлекателя атрибутов
// (ТЗ v4 §4.3). Протокол тот же, что у переводчика
// (internal/translate/llm.go): POST {base_url}/chat/completions.
// C54 (владелец отзывает суточный бюджет, 10.12.2026): 429/503 —
// экспоненциальный backoff 1, 2, 4…60 с без пропуска объекта;
// прочие 5xx/сеть — 3 попытки, затем объект остаётся в очереди;
// прочие 4xx — ErrPermanent (прогон дальше по той же выборке
// бессмыслен). Каждое обращение наблюдает метрику шлюза (Observe).
package extract

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"
)

// C54 (владелец отзывает суточный бюджет токенов, 10.12.2026):
// повторы при 429/503 и прочих сбоях — экспоненциальная пауза
// 1, 2, 4… до 60 с. 429/503 — rateLimitTries попыток, при исчерпании
// ErrRateLimit: объект НЕ пропускается, остаётся в очереди (прогон
// останавливается мягко); прочие 5xx/сеть/таймаут — transientTries
// попыток, затем вызов считается ошибкой, объект остаётся в очереди
// (следующий прогон повторит). Прочие 4xx — сразу ErrPermanent.
const (
	retryBase      = time.Second
	retryCap       = 60 * time.Second
	rateLimitTries = 8
	transientTries = 3
)

// backoff — экспоненциальная пауза 1, 2, 4…60 с (n — 1-based номер
// повтора).
func backoff(n int) time.Duration {
	if n < 1 {
		n = 1
	}
	d := retryBase
	for i := 1; i < n && d < retryCap; i++ {
		d *= 2
	}
	if d > retryCap {
		d = retryCap
	}
	return d
}

// ErrPermanent — ошибку ретраем не исправить (неверный API-ключ,
// модель не найдена — прочие 4xx): прогон останавливается.
type ErrPermanent struct{ Msg string }

func (e *ErrPermanent) Error() string { return "extract: " + e.Msg }

// ErrRateLimit — 429/503 и попытки исчерпаны: шлюз перегружен. Прогон
// останавливается мягко (без ошибки): объект остаётся в очереди, не
// пропускается; продолжит следующий прогон.
type ErrRateLimit struct{ Msg string }

func (e *ErrRateLimit) Error() string { return "extract: " + e.Msg }

// Client — OpenAI-совместимый клиент. HTTP подменяется в тестах.
type Client struct {
	BaseURL   string
	APIKey    string
	Model     string
	HTTP      *http.Client
	Sleep     func(time.Duration) // пауза между повторами; в тестах — no-op
	MaxTokens int                 // 0 — поле не отправляется (тесты)
	// Observe — хук метрик шлюза (C54): задержка и HTTP-статус каждого
	// обращения (llm_gateway_calls). nil — метрики не собираются.
	Observe func(time.Duration, int)
}

func (c *Client) defaultClient() {
	if c.HTTP == nil {
		c.HTTP = &http.Client{Timeout: 60 * time.Second}
	}
	if c.Sleep == nil {
		c.Sleep = time.Sleep
	}
}

type chatMsg struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type chatReq struct {
	Model       string    `json:"model"`
	Messages    []chatMsg `json:"messages"`
	Temperature float64   `json:"temperature"`
	// Qwen3 (vLLM): отключаем thinking-режим в chat template. Иначе модель
	// начинает ответ с рассуждения («We need to respond…»), и JSON не
	// парсится с первого символа. На серверах без этого параметра поле
	// игнорируется.
	ChatTemplateKwargs map[string]any `json:"chat_template_kwargs"`
	MaxTokens          int            `json:"max_tokens,omitempty"`
}

type chatResp struct {
	Model   string `json:"model"`
	Choices []struct {
		Message chatMsg `json:"message"`
	} `json:"choices"`
	Usage struct {
		PromptTokens     int `json:"prompt_tokens"`
		CompletionTokens int `json:"completion_tokens"`
		TotalTokens      int `json:"total_tokens"`
	} `json:"usage"`
	Error *struct {
		Message string `json:"message"`
	} `json:"error"`
}

// Complete — один диалог (системный + пользовательский промпт) → текст
// ответа, имя модели, реально обслуживавшей запрос, и стоимость в
// токенах. temperature 0: извлечение — детерминированная задача.
func (c *Client) Complete(ctx context.Context, system, user string) (text, model string, tokens int, err error) {
	c.defaultClient()
	if c.APIKey == "" {
		return "", "", 0, fmt.Errorf("extract: API-ключ не задан (extract.api_key в конфиге)")
	}
	body, _ := json.Marshal(chatReq{
		Model:              c.Model,
		Messages:           []chatMsg{{Role: "system", Content: system}, {Role: "user", Content: user}},
		Temperature:        0,
		ChatTemplateKwargs: map[string]any{"enable_thinking": false},
		MaxTokens:          c.MaxTokens,
	})

	rl, tr := 0, 0
	for {
		text, model, tokens, err = c.completeOnce(ctx, body)
		if err == nil {
			return text, model, tokens, nil
		}
		var perm *ErrPermanent
		if errors.As(err, &perm) {
			return "", "", 0, err
		}
		var rlErr *ErrRateLimit
		if errors.As(err, &rlErr) {
			rl++
			if rl >= rateLimitTries {
				return "", "", 0, &ErrRateLimit{Msg: fmt.Sprintf("429/503: попытки исчерпаны (%d): %v", rl, rlErr)}
			}
			if err := c.pause(ctx, backoff(rl)); err != nil {
				return "", "", 0, err
			}
			continue
		}
		tr++
		if tr >= transientTries {
			return "", "", 0, err
		}
		if err := c.pause(ctx, backoff(tr)); err != nil {
			return "", "", 0, err
		}
	}
}

// pause — пауза между повторами (hook для тестов); ctx — отмена.
func (c *Client) pause(ctx context.Context, d time.Duration) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	default:
	}
	c.Sleep(d)
	return nil
}

func (c *Client) completeOnce(ctx context.Context, body []byte) (string, string, int, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL+"/chat/completions", bytes.NewReader(body))
	if err != nil {
		return "", "", 0, fmt.Errorf("extract: запрос: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+c.APIKey)
	start := time.Now()
	resp, err := c.HTTP.Do(req)
	if err != nil {
		c.observe(time.Since(start), 0)
		return "", "", 0, fmt.Errorf("extract: сеть: %w", err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	c.observe(time.Since(start), resp.StatusCode)
	if err != nil {
		return "", "", 0, fmt.Errorf("extract: чтение ответа: %w", err)
	}

	// C54: 429/503 — класс пауз с экспоненциальным backoff (паузы в
	// Complete); объект не пропускается.
	if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusServiceUnavailable {
		return "", "", 0, &ErrRateLimit{Msg: fmt.Sprintf("API HTTP %d", resp.StatusCode)}
	}

	var cr chatResp
	if err := json.Unmarshal(data, &cr); err != nil {
		return "", "", 0, fmt.Errorf("extract: ответ API не JSON (HTTP %d)", resp.StatusCode)
	}
	switch {
	case resp.StatusCode == http.StatusOK && len(cr.Choices) > 0:
		text := cr.Choices[0].Message.Content
		if text == "" {
			return "", "", 0, fmt.Errorf("extract: API вернул пустой ответ")
		}
		tokens := cr.Usage.TotalTokens
		if tokens == 0 {
			tokens = cr.Usage.PromptTokens + cr.Usage.CompletionTokens
		}
		model := cr.Model
		if model == "" {
			model = c.Model
		}
		return text, model, tokens, nil
	case resp.StatusCode >= 500:
		msg := "API"
		if cr.Error != nil {
			msg = cr.Error.Message
		}
		return "", "", 0, fmt.Errorf("extract: API HTTP %d: %s", resp.StatusCode, msg)
	default:
		msg := "API"
		if cr.Error != nil {
			msg = cr.Error.Message
		}
		return "", "", 0, &ErrPermanent{Msg: fmt.Sprintf("API HTTP %d: %s", resp.StatusCode, msg)}
	}
}

// observe — метрика шлюза (C54): задержка и статус каждого обращения.
func (c *Client) observe(latency time.Duration, status int) {
	if c.Observe != nil {
		c.Observe(latency, status)
	}
}
