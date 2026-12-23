//go:build apptest

package main

import (
	"net/http"

	"github.com/haohow123/beanfun-launcher/internal/apptest"
	"github.com/haohow123/beanfun-launcher/internal/settings"
)

func init() {
	keepClipboard := apptest.Start()
	appName = apptest.AppName
	browserArgs = apptest.BrowserArgs
	assetMiddleware = func(f *settings.File) func(http.Handler) http.Handler {
		colorScheme := settings.ColorSchemeMiddleware(f)
		return func(next http.Handler) http.Handler { return keepClipboard(colorScheme(next)) }
	}
}
