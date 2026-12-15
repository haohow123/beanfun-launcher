package main

import (
	"github.com/haohow123/beanfun-launcher/internal/settings"
	"github.com/wailsapp/wails/v3/pkg/application"
)

var (
	pageLight = application.NewRGB(0xdd, 0xe2, 0xf6)
	pageDark  = application.NewRGB(0x0d, 0x10, 0x26)
)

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
