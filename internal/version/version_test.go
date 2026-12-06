// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06

package version

import (
	"regexp"
	"testing"
)

// D-M-12: версия — <год>.<мажор>.<минор>; год — не раньше года
// создания проекта (2026), части — неотрицательные числа.
var versionRE = regexp.MustCompile(`^(20\d\d)\.\d+\.\d+$`)

func TestVersionScheme(t *testing.T) {
	if !versionRE.MatchString(Version) {
		t.Fatalf("Version %q не соответствует схеме <год>.<мажор>.<минор>", Version)
	}
}
