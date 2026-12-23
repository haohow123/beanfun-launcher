package main

import (
	"github.com/haohow123/beanfun-launcher/internal/settings"
	"github.com/wailsapp/wails/v3/pkg/application"
)

var (
	pageLight = application.NewRGB(0xfe, 0xf9, 0xf1)
	pageDark  = application.NewRGB(0x2a, 0x1b, 0x47)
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
