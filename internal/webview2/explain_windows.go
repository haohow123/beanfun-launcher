package webview2

import "golang.org/x/sys/windows"

const missingText = "這台電腦沒有 Microsoft Edge WebView2 Runtime，launcher 的畫面打不開。\n\n" +
	"請到 https://aka.ms/webview2 下載安裝，再重新開啟 launcher。\n\n" +
	"（按 Ctrl+C 可以複製這段文字）"

func ExplainMissingRuntime(title string) error {
	titlePtr, err := windows.UTF16PtrFromString(title)
	if err != nil {
		return err
	}
	textPtr, err := windows.UTF16PtrFromString(missingText)
	if err != nil {
		return err
	}
	_, err = windows.MessageBox(0, textPtr, titlePtr, windows.MB_ICONERROR|windows.MB_SETFOREGROUND)
	return err
}
