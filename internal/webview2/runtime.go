package webview2

const platformInfoKey = "WebView2"

func IsRuntimeMissing(platformInfo map[string]any) bool {
	version, isReported := platformInfo[platformInfoKey].(string)
	return isReported && version == ""
}
