package main

import (
	"github.com/haohow123/beanfun-launcher/internal/settings"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// Must match --page in @haohow123/design-language's tokens.css; appearance.test.ts checks it.
var (
	pageLight = application.NewRGB(0xdd, 0xe2, 0xf6)
	pageDark  = application.NewRGB(0x0d, 0x10, 0x26)
)

// windowBackground is the colour shown before the page paints, matched to the theme the page will use.
func windowBackground(appearance string) application.RGBA {
	switch appearance {
	case settings.AppearanceLight:
		return pageLight
	case settings.AppearanceDark:
		return pageDark
	}
	if systemPrefersDark() {
		return pageDark
	}
	return pageLight
}
