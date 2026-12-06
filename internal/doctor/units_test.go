// Copyright 2026 Alex Olvin. SPDX-License-Identifier: MIT
// Last modified: 2026-12-06

package doctor

import (
	"errors"
	"strings"
	"testing"
)

func TestCheckUnits(t *testing.T) {
	oldRunner := systemctlRunner
	defer func() { systemctlRunner = oldRunner }()

	t.Run("systemctl_error_fails_with_stderr", func(t *testing.T) {
		systemctlRunner = func(args ...string) ([]byte, error) {
			return []byte("Failed to connect to user bus: Host is down\n"), errors.New("exit status 1")
		}
		rep := &Report{}
		checkUnits(rep)
		if len(rep.Checks) != 1 {
			t.Fatalf("ждали 1 чек, получили %d", len(rep.Checks))
		}
		c := rep.Checks[0]
		if c.Name != "units" || c.Status != FAIL {
			t.Fatalf("ждали units FAIL, получили %s %s", c.Name, c.Status)
		}
		if !strings.Contains(c.Detail, "не удалось опросить юниты") {
			t.Errorf("ждали префикс 'не удалось опросить юниты', получили: %s", c.Detail)
		}
		if !strings.Contains(c.Detail, "Failed to connect to user bus") {
			t.Errorf("ждали stderr в тексте, получили: %s", c.Detail)
		}
	})

	t.Run("failed_units_present", func(t *testing.T) {
		systemctlRunner = func(args ...string) ([]byte, error) {
			return []byte("pb-serve.service loaded failed failed PropertyBoss API\npb-backup.service loaded failed failed PropertyBoss Backup\n"), nil
		}
		rep := &Report{}
		checkUnits(rep)
		if len(rep.Checks) != 1 {
			t.Fatalf("ждали 1 чек, получили %d", len(rep.Checks))
		}
		c := rep.Checks[0]
		if c.Name != "units" || c.Status != FAIL {
			t.Fatalf("ждали units FAIL, получили %s %s", c.Name, c.Status)
		}
		if !strings.Contains(c.Detail, "failed-юниты: pb-serve.service, pb-backup.service") {
			t.Errorf("ждали список failed-юнитов, получили: %s", c.Detail)
		}
	})

	t.Run("no_failed_units_ok", func(t *testing.T) {
		systemctlRunner = func(args ...string) ([]byte, error) {
			return []byte(""), nil
		}
		rep := &Report{}
		checkUnits(rep)
		if len(rep.Checks) != 1 {
			t.Fatalf("ждали 1 чек, получили %d", len(rep.Checks))
		}
		c := rep.Checks[0]
		if c.Name != "units" || c.Status != OK {
			t.Fatalf("ждали units OK, получили %s %s", c.Name, c.Status)
		}
		if !strings.Contains(c.Detail, "нет failed-юнитов pb-*") {
			t.Errorf("ждали 'нет failed-юнитов pb-*', получили: %s", c.Detail)
		}
	})
}
