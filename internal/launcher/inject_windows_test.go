//go:build windows

package launcher

import (
	"strings"
	"testing"
)

func TestPostMessage_ErrorLeavesTypedCharOut(t *testing.T) {
	const invalidHwnd = 0xDEAD0
	err := postMessage(invalidHwnd, wmChar, 'z', 0)
	if err == nil {
		t.Fatal("PostMessageW to an invalid window succeeded")
	}
	if strings.Contains(strings.ToUpper(err.Error()), "7A") {
		t.Errorf("error %q carries the typed character", err)
	}
}
