package main

import (
	"github.com/haohow123/beanfun-launcher/internal/settings"
	"github.com/wailsapp/wails/v3/pkg/application"
)

var (
	pageLight = application.NewRGB(0xf5, 0xf1, 0xec)
	pageDark  = application.NewRGB(0x15, 0x11, 0x0e)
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
