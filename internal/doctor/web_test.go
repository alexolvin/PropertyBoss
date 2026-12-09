// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-07

package doctor

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// TestEvalWeb — приёмка TZ UI v5 U04: файл в исходниках правят без
// пересборки — чек FAIL с точной причиной; после «пересборки» — OK.
// Тест обязан падать до реализации чека (evalWeb не существует).
//
// С C44 (TZ-R1, аудит D-02) чек сверяет дерево сборки (tree-хэш из
// .build-info.json) с деревом HEAD (git rev-parse HEAD^{tree}), а не
// коммит: squash-merge меняет коммит, но не дерево. Третий аргумент
// evalWeb — tree-хэш HEAD.
//
// Сценарий изолирован в t.TempDir (реальный web/ не трогаем), mtime
// задаётся явно — детерминированно.
func TestEvalWeb(t *testing.T) {
	const (
		headTree  = "9b2c4e6a8f0d1b3c5e7a9f2b4d6c8e0a1f3b5d7c" // HEAD^{tree}
		otherTree = "4f8e2a6c0b3d7f1e5a9c2b6d0f4e8a2c6b0d4f8e" // изменённое дерево
	)
	root := t.TempDir()
	dist := filepath.Join(root, "web", "dist")
	src := filepath.Join(root, "web", "src")
	if err := os.MkdirAll(filepath.Join(dist, "assets"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(src, 0o755); err != nil {
		t.Fatal(err)
	}

	write := func(p, content string, at time.Time) {
		if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(p, at, at); err != nil {
			t.Fatal(err)
		}
	}

	buildTime := time.Date(2026, 9, 10, 1, 0, 0, 0, time.UTC)
	srcTime := buildTime.Add(-1 * time.Hour) // исходники старше сборки
	build := func(at time.Time, commit, tree string) {
		write(filepath.Join(dist, "assets", "index.js"),
			`{"commit":"`+commit+`","builtAt":"x"}`, at)
		write(filepath.Join(dist, ".build-info.json"),
			`{"commit":"`+commit+`","tree":"`+tree+`","built_at":"x"}`, at)
	}
	srcFile := filepath.Join(src, "main.tsx")
	write(srcFile, "export {}", srcTime)
	build(buildTime, "907ea80", headTree)

	// 1. Свежая раздача — OK.
	if c := evalWeb(dist, src, headTree, 0); c.Status != OK {
		t.Fatalf("свежая раздача: ожидаю OK, got %s: %s", c.Status, c.Detail)
	}

	// 2. Источники правят без пересборки — FAIL с точной причиной.
	touch := buildTime.Add(1 * time.Hour)
	write(srcFile, "export {} // изменено", touch)
	if c := evalWeb(dist, src, headTree, 0); c.Status != FAIL {
		t.Fatalf("src новее dist без пересборки: ожидаю FAIL, got %s: %s", c.Status, c.Detail)
	} else {
		want := dist + " older than " + src + ": newest source main.tsx is 1h0m0s newer"
		if c.Detail != want {
			t.Fatalf("точная причина:\n got: %s\nwant: %s", c.Detail, want)
		}
	}

	// 3. Допуск (порог из конфига): 1 ч < 2 ч — не нарушение.
	if c := evalWeb(dist, src, headTree, 2*time.Hour); c.Status != OK {
		t.Fatalf("grace 2ч > сдвиг 1ч: ожидаю OK, got %s: %s", c.Status, c.Detail)
	}

	// 4. «Пересборка» — dist снова новее — OK.
	rebuild := touch.Add(1 * time.Hour)
	build(rebuild, "907ea80", headTree)
	if c := evalWeb(dist, src, headTree, 0); c.Status != OK {
		t.Fatalf("после пересборки: ожидаю OK, got %s: %s", c.Status, c.Detail)
	}

	// 5. Дерево сборки ≠ дерево HEAD — FAIL (C44: сверка деревьев).
	build(rebuild.Add(time.Second), "deadbee", otherTree)
	if c := evalWeb(dist, src, headTree, 0); c.Status != FAIL {
		t.Fatalf("дерево ≠ HEAD: ожидаю FAIL, got %s: %s", c.Status, c.Detail)
	} else if want := dist + ` built from tree ` + otherTree + `, HEAD tree is ` + headTree; c.Detail != want {
		t.Fatalf("точная причина:\n got: %s\nwant: %s", c.Detail, want)
	}

	// 6. Бандла в dist нет — FAIL.
	build(rebuild, "907ea80", headTree)
	if err := os.Remove(filepath.Join(dist, "assets", "index.js")); err != nil {
		t.Fatal(err)
	}
	if c := evalWeb(dist, src, headTree, 0); c.Status != FAIL {
		t.Fatalf("пустой dist: ожидаю FAIL, got %s: %s", c.Status, c.Detail)
	} else if want := dist + ": no bundle (.js)"; c.Detail != want {
		t.Fatalf("точная причина:\n got: %s\nwant: %s", c.Detail, want)
	}

	// 7. .build-info.json нет — FAIL.
	write(filepath.Join(dist, "assets", "index.js"), `{"commit":"`+headTree+`"}`, rebuild)
	if err := os.Remove(filepath.Join(dist, ".build-info.json")); err != nil {
		t.Fatal(err)
	}
	if c := evalWeb(dist, src, headTree, 0); c.Status != FAIL {
		t.Fatalf("нет build-info: ожидаю FAIL, got %s: %s", c.Status, c.Detail)
	} else if want := dist + ": .build-info.json missing or unreadable"; c.Detail != want {
		t.Fatalf("точная причина:\n got: %s\nwant: %s", c.Detail, want)
	}

	// 8. dist отсутствует — FAIL.
	if c := evalWeb(dist+"-нет", src, headTree, 0); c.Status != FAIL {
		t.Fatalf("нет dist: ожидаю FAIL, got %s: %s", c.Status, c.Detail)
	} else if want := dist + "-нет is missing"; c.Detail != want {
		t.Fatalf("точная причина:\n got: %s\nwant: %s", c.Detail, want)
	}

	// 9. Имя чека — «web» (девятый именованный, TZ UI v5 U04).
	if c := evalWeb(dist, src, headTree, 0); c.Name != "web" {
		t.Fatalf("имя чека: ожидаю web, got %s", c.Name)
	}

	// 10. C33: суффикс -dirty — FAIL, раздача из некоммиченного дерева.
	build(rebuild, "907ea80-dirty", headTree)
	if c := evalWeb(dist, src, headTree, 0); c.Status != FAIL {
		t.Fatalf("-dirty: ожидаю FAIL, got %s: %s", c.Status, c.Detail)
	} else if !strings.Contains(c.Detail, "раздача собрана из некоммиченного дерева") {
		t.Fatalf("точная причина:\n got: %s\nwant: содержит %q", c.Detail, "раздача собрана из некоммиченного дерева")
	}

	// 11. C44: build-info без tree-хэша (раздача старше чека) — FAIL с
	// конкретной причиной, а не тихий OK и не «missing or unreadable».
	write(filepath.Join(dist, "assets", "index.js"), `{"commit":"`+headTree+`"}`, rebuild)
	write(filepath.Join(dist, ".build-info.json"),
		`{"commit":"907ea80","built_at":"x"}`, rebuild)
	if c := evalWeb(dist, src, headTree, 0); c.Status != FAIL {
		t.Fatalf("build-info без tree: ожидаю FAIL, got %s: %s", c.Status, c.Detail)
	} else if want := dist + ": .build-info.json: no tree hash (stale build — make ui)"; c.Detail != want {
		t.Fatalf("точная причина:\n got: %s\nwant: %s", c.Detail, want)
	}
}

// TestEvalWebSquashMergeSameTree — TZ-R1 C44 (аудит D-02): чек сверяет
// деревья, а не коммиты. После squash-merge PR коммит меняется
// (c7680e7 → 907ea80), дерево — нет: git diff c7680e7 907ea80 пуст,
// содержимое раздачи соответствует исходникам, чек обязан быть OK.
//
// Тест обязан падать до фикса C44: старый evalWeb сравнивал bi.Commit
// с коротким хэшем HEAD — на идентичных деревьях возвращал FAIL
// («built from commit c7680e7, HEAD is …»). Коммит HEAD в оценку не
// входит вовсе: evalWeb принимает tree-хэш.
func TestEvalWebSquashMergeSameTree(t *testing.T) {
	const headTree = "9b2c4e6a8f0d1b3c5e7a9f2b4d6c8e0a1f3b5d7c"
	root := t.TempDir()
	dist := filepath.Join(root, "web", "dist")
	src := filepath.Join(root, "web", "src")
	if err := os.MkdirAll(filepath.Join(dist, "assets"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(src, 0o755); err != nil {
		t.Fatal(err)
	}
	write := func(p, content string, at time.Time) {
		if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(p, at, at); err != nil {
			t.Fatal(err)
		}
	}
	buildTime := time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)
	// Раздача собрана из коммита до squash-merge (c7680e7 — голова PR #9
	// из аудита D-02); дерево — то же, что у HEAD после squash-merge.
	write(filepath.Join(dist, "assets", "index.js"), `{"commit":"c7680e7"}`, buildTime)
	write(filepath.Join(dist, ".build-info.json"),
		`{"commit":"c7680e7","tree":"`+headTree+`","built_at":"x"}`, buildTime)
	write(filepath.Join(src, "main.tsx"), "export {}", buildTime.Add(-1*time.Hour))

	if c := evalWeb(dist, src, headTree, 0); c.Status != OK {
		t.Fatalf("то же дерево после squash-merge: ожидаю OK, got %s: %s", c.Status, c.Detail)
	}
}
