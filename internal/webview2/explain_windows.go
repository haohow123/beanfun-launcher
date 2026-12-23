package webview2

import "golang.org/x/sys/windows"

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
