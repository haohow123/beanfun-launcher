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
	msg := strings.ToUpper(err.Error())
	for _, typed := range []string{"7A", "122", "'Z'"} {
		if strings.Contains(msg, typed) {
			t.Errorf("error %q carries the typed character as %s", err, typed)
		}
	}
}
