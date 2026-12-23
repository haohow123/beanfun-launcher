//go:build apptest

package main

import "github.com/haohow123/beanfun-launcher/internal/apptest"

func init() {
	apptest.Start()
	appName = apptest.AppName
	browserArgs = apptest.BrowserArgs
}
