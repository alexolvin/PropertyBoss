// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06

// LLM-клиент переводчика описаний (этап 10, ТЗ §11).
//
// OpenAI-совместимый API (POST {base_url}/chat/completions): перевод
// description_original в целевой язык (ru/en). Из ответа сохраняем имя
// модели, реально обслуживавшей запрос, и стоимость в токенах (ТЗ §11:
// «каждый перевод хранит model, translated_at, token_cost»).
package translate

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// C54 (владелец отзывает суточный бюджет токенов, 10.12.2026):
// повторы при 429/503 и прочих сбоях — экспоненциальная пауза
// 1, 2, 4… до 60 с. 429/503 — rateLimitTries попыток, при исчерпании
// ErrRateLimit: объект НЕ пропускается, остаётся в очереди (прогон
// останавливается мягко); прочие 5xx/сеть/таймаут — transientTries
// попыток, затем объект остаётся в очереди (следующий прогон повторит).
// Прочие 4xx — сразу ErrPermanent.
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

// ErrPermanent — ошибка, которую ретраем не исправить (неверный API-ключ,
// чат/модель не найдены — прочие 4xx). Прогон `pb translate run`
// останавливается: дальше по той же выборке ситуация та же, оператору это
// видно одной ошибкой.
type ErrPermanent struct{ Msg string }

func (e *ErrPermanent) Error() string { return "translate: " + e.Msg }

// ErrRateLimit — 429/503 и попытки исчерпаны: шлюз перегружен. Прогон
// останавливается мягко (дальше — тот же лимит) и продолжится
// следующим cron. Не ошибка конфигурации: объект просто не переведён
// в этот раз и остаётся в очереди.
type ErrRateLimit struct {
	Msg string
}

func (e *ErrRateLimit) Error() string { return "translate: " + e.Msg }

// langNames — человекочитаемое имя языка для промпта (не только код).
var langNames = map[string]string{
	"ru": "Russian",
	"en": "English",
}

// Client — OpenAI-совместимый LLM-клиент. BaseURL/Model — из конфига,
// APIKey не дублируется в логах. HTTP подменяется в тестах (mock-сервер).
type Client struct {
	BaseURL string
	APIKey  string
	Model   string
	HTTP    *http.Client
	// Sleep — пауза между повторами. По умолчанию time.Sleep;
	// в тестах — no-op.
	Sleep func(time.Duration)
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

// chatReq/chatResp — минимум OpenAI chat/completions, который нужен.
type chatReq struct {
	Model    string    `json:"model"`
	Messages []chatMsg `json:"messages"`
	// Qwen3 (vLLM): отключаем thinking-режим в chat template — иначе ответ
	// начинается с рассуждения, а не с перевода. На серверах без этого
	// параметра поле игнорируется.
	ChatTemplateKwargs map[string]any `json:"chat_template_kwargs"`
}

type chatMsg struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type chatResp struct {
	Model   string        `json:"model"`
	Choices []chatChoice  `json:"choices"`
	Usage   chatUsage     `json:"usage"`
	Error   *chatAPIError `json:"error"`
}

type chatChoice struct {
	Message chatMsg `json:"message"`
}

type chatUsage struct {
	PromptTokens     int `json:"prompt_tokens"`
	CompletionTokens int `json:"completion_tokens"`
	TotalTokens      int `json:"total_tokens"`
}

type chatAPIError struct {
	Message string `json:"message"`
	Type    string `json:"type"`
}

// Result — исход перевода: текст, имя модели, реально обслуживавшей
// запрос, и стоимость в токенах (prompt + completion).
type Result struct {
	Text   string
	Model  string
	Tokens int
}

// Translate — перевести text в язык lang (ISO-639-1: ru/en). Возвращает
// перевод, имя модели и стоимость в токенах. Ошибки: *ErrPermanent
// (прогон останавливается), *ErrRateLimit (прогон останавливается до
// следующего cron) или обычный error (один объект не переведён —
// следующий cron повторит).
func (c *Client) Translate(ctx context.Context, text, lang string) (Result, error) {
	c.defaultClient()
	if c.APIKey == "" {
		return Result{}, fmt.Errorf("translate: API-ключ не задан (translate.api_key в конфиге)")
	}
	name, ok := langNames[lang]
	if !ok {
		// Целевые языки фиксированы ТЗ (§11: ru, en); неизвестный язык —
		// ошибка конфигурации прогона, а не «разумное значение».
		return Result{}, fmt.Errorf("translate: целевой язык %q не поддерживается", lang)
	}

	var prompt, user string
	prompt = "You are a professional real-estate listing translator. " +
		"Translate the user's message into " + name + " (" + lang + "). " +
		"Output ONLY the translation — no explanations, no quotes, no preamble."
	user = text
	body, _ := json.Marshal(chatReq{
		Model:              c.Model,
		Messages:           []chatMsg{{Role: "system", Content: prompt}, {Role: "user", Content: user}},
		ChatTemplateKwargs: map[string]any{"enable_thinking": false},
	})

	rl, tr := 0, 0
	for {
		res, err := c.translateOnce(ctx, body)
		if err == nil {
			return res, nil
		}
		var perm *ErrPermanent
		if errors.As(err, &perm) {
			return Result{}, err
		}
		var rlErr *ErrRateLimit
		if errors.As(err, &rlErr) {
			rl++
			if rl >= rateLimitTries {
				return Result{}, &ErrRateLimit{Msg: fmt.Sprintf("429/503: попытки исчерпаны (%d): %v", rl, rlErr)}
			}
			if err := c.pause(ctx, backoff(rl)); err != nil {
				return Result{}, err
			}
			continue
		}
		tr++
		if tr >= transientTries {
			return Result{}, err
		}
		if err := c.pause(ctx, backoff(tr)); err != nil {
			return Result{}, err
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

// translateOnce — один запрос. Ошибка nil / *ErrPermanent / *ErrRateLimit
// (с паузой) / обычный error (5xx, сеть — ретраится).
func (c *Client) translateOnce(ctx context.Context, body []byte) (Result, error) {
	url := c.BaseURL + "/chat/completions"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return Result{}, fmt.Errorf("translate: запрос: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+c.APIKey)
	start := time.Now()
	resp, err := c.HTTP.Do(req)
	if err != nil {
		c.observe(time.Since(start), 0)
		return Result{}, fmt.Errorf("translate: сеть: %w", err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	c.observe(time.Since(start), resp.StatusCode)
	if err != nil {
		return Result{}, fmt.Errorf("translate: чтение ответа: %w", err)
	}

	// C54: 429/503 — класс пауз с экспоненциальным backoff (паузы в
	// Translate); объект не пропускается.
	if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusServiceUnavailable {
		return Result{}, &ErrRateLimit{Msg: fmt.Sprintf("API HTTP %d", resp.StatusCode)}
	}

	var cr chatResp
	if err := json.Unmarshal(data, &cr); err != nil {
		// Не-JSON от API — лечится повтором (сбой на прокси).
		return Result{}, fmt.Errorf("translate: ответ API не JSON (HTTP %d): %s", resp.StatusCode, truncate(string(data), 200))
	}
	switch {
	case resp.StatusCode == http.StatusOK && len(cr.Choices) > 0:
		tokens := cr.Usage.TotalTokens
		if tokens == 0 {
			tokens = cr.Usage.PromptTokens + cr.Usage.CompletionTokens
		}
		model := cr.Model
		if model == "" {
			model = c.Model
		}
		text := cr.Choices[0].Message.Content
		text = strings.TrimSpace(text)
		if text == "" {
			// Пустой перевод — не перевод (ТЗ §11: псевдоперевод запрещён).
			return Result{}, fmt.Errorf("translate: API вернул пустой перевод")
		}
		return Result{Text: text, Model: model, Tokens: tokens}, nil
	case resp.StatusCode >= 500:
		msg := "API"
		if cr.Error != nil {
			msg = cr.Error.Message
		}
		return Result{}, fmt.Errorf("translate: API HTTP %d: %s", resp.StatusCode, msg)
	case resp.StatusCode >= 400:
		msg := "API"
		if cr.Error != nil {
			msg = cr.Error.Message
		}
		return Result{}, &ErrPermanent{Msg: fmt.Sprintf("API HTTP %d: %s", resp.StatusCode, msg)}
	default:
		msg := "API"
		if cr.Error != nil {
			msg = cr.Error.Message
		}
		return Result{}, &ErrPermanent{Msg: fmt.Sprintf("API (code %d): %s", resp.StatusCode, msg)}
	}
}

// observe — метрика шлюза (C54): задержка и статус каждого обращения.
func (c *Client) observe(latency time.Duration, status int) {
	if c.Observe != nil {
		c.Observe(latency, status)
	}
}

// truncate — обрезка для сообщений об ошибке (не тащим тело ответа в лог).
func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}
