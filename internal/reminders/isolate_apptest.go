//go:build apptest

package reminders

import (
	"context"
	"errors"
	"path/filepath"
	"slices"
	"strings"

	"github.com/haohow123/beanfun-launcher/internal/deelevate"
)

func Isolate(report func(string)) {
	defaultRun = func(ctx context.Context, exe string, args ...string) (deelevate.Result, error) {
		installs := slices.ContainsFunc(args, func(arg string) bool { return filepath.Base(arg) == installScript })
		switch {
		case installs && slices.Contains(args, "-DryRun"):
			return deelevate.Run(ctx, exe, args...)
		case installs && slices.Contains(args, "-Status"):
			return deelevate.Result{Stdout: []byte(`{"ok":true,"errors":[],"installed":false,"tasks":0,"details":[]}`)}, nil
		}
		report("command " + strings.Join(args, " "))
		return deelevate.Result{}, errors.New("apptest: this command is not faked")
	}
}
