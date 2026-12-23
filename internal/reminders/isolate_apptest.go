//go:build apptest

package reminders

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/haohow123/beanfun-launcher/internal/deelevate"
)

var toastOwner = regexp.MustCompile(`(?m)^\$script:ToastAppId = '.*'`)

func Isolate(appID string, report func(string)) {
	defaultRun = func(ctx context.Context, exe string, args ...string) (deelevate.Result, error) {
		script := isolatedArg(args, "-File")
		switch filepath.Base(script) {
		case installScript:
			if slices.Contains(args, "-DryRun") {
				return deelevate.Run(ctx, exe, args...)
			}
			if slices.Contains(args, "-Status") {
				return deelevate.Result{Stdout: []byte(`{"ok":true,"errors":[],"installed":false,"tasks":0,"details":[]}`)}, nil
			}
		case sendScript:
			if hasNoWebhook(isolatedArg(args, "-ConfigPath")) && moveToasts(filepath.Join(filepath.Dir(script), libScript), appID) {
				return deelevate.Run(ctx, exe, args...)
			}
		}
		report("command " + strings.Join(args, " "))
		return deelevate.Result{}, errors.New("apptest: this command is not faked")
	}
}

func isolatedArg(args []string, name string) string {
	i := slices.Index(args, name)
	if i < 0 || i+1 >= len(args) {
		return ""
	}
	return args[i+1]
}

func hasNoWebhook(config string) bool {
	content, err := os.ReadFile(config)
	return err == nil && !bytes.Contains(bytes.ToLower(content), []byte("webhook"))
}

func moveToasts(lib, appID string) bool {
	content, err := os.ReadFile(lib)
	if err != nil || !toastOwner.Match(content) {
		return false
	}
	moved := toastOwner.ReplaceAllLiteral(content, []byte("$script:ToastAppId = '"+appID+"'"))
	return os.WriteFile(lib, moved, 0o600) == nil
}
