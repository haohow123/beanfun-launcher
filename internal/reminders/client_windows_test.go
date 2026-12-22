//go:build windows

package reminders

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/haohow123/beanfun-launcher/internal/deelevate"
)

func realClient(t *testing.T) *Client {
	t.Helper()
	runAsSelf(t)
	dir := filepath.Join(t.TempDir(), "王 小明", "reminders")
	if _, err := SyncScripts(dir); err != nil {
		t.Fatalf("SyncScripts: %v", err)
	}
	c := NewClient(dir)
	c.run = func(ctx context.Context, exe string, args ...string) (deelevate.Result, error) {
		var out bytes.Buffer
		cmd := exec.CommandContext(ctx, exe, args...)
		cmd.Stdout = &out
		err := cmd.Run()
		var exit *exec.ExitError
		if err != nil && !errors.As(err, &exit) {
			return deelevate.Result{}, err
		}
		return deelevate.Result{Stdout: out.Bytes(), ExitCode: cmd.ProcessState.ExitCode()}, nil
	}
	return c
}

func writeConfig(t *testing.T, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "提醒 設定.json")
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestRealScripts_CheckAndSnapshot(t *testing.T) {
	c := realClient(t)
	content := `{"webhook":"https://discord.com/api/webhooks/123456789012345678/abcDEF","remind":["20:00"],` +
		`"items":[{"name":"每日任務","every":"day","interval":1},{"name":"公會活動","kind":"notice","every":"day","interval":1,"time":"21:00"}]}`
	config := writeConfig(t, content)

	got, err := c.Check(t.Context(), config)
	if err != nil {
		t.Fatalf("Check: %v", err)
	}
	if !got.OK || got.Channel != ChannelDiscord || !slices.Equal(got.Times, []string{"00:00", "20:00", "21:00"}) {
		t.Fatalf("Check = %+v", got)
	}
	tasks := 0
	for _, p := range got.Preview {
		if p.Kind == PreviewTasks && slices.Equal(p.Names, []string{"每日任務"}) {
			tasks++
		}
	}
	if tasks != 7 {
		t.Fatalf("Preview lists the daily task on %d days, want 7: %+v", tasks, got.Preview)
	}

	snapshot := filepath.Join(c.dir, "snapshot.json")
	applied, err := c.WriteSnapshot(t.Context(), config, snapshot)
	if err != nil || !applied.OK {
		t.Fatalf("WriteSnapshot = %+v, %v", applied, err)
	}
	saved, err := os.ReadFile(snapshot)
	if err != nil || string(saved) != content {
		t.Fatalf("snapshot = %q, %v; want the chosen file unchanged", saved, err)
	}
}

func TestRealScripts_RejectedConfigKeepsSnapshot(t *testing.T) {
	c := realClient(t)
	snapshot := filepath.Join(c.dir, "snapshot.json")
	if err := os.WriteFile(snapshot, []byte("before"), 0o600); err != nil {
		t.Fatal(err)
	}
	for name, content := range map[string]string{
		"old format": `{"groups":[]}`,
		"not JSON":   `{`,
	} {
		t.Run(name, func(t *testing.T) {
			got, err := c.WriteSnapshot(t.Context(), writeConfig(t, content), snapshot)
			if err != nil || got.OK || len(got.Errors) == 0 || strings.TrimSpace(got.Errors[0]) == "" {
				t.Fatalf("WriteSnapshot = %+v, %v; want the script's errors", got, err)
			}
			if b, err := os.ReadFile(snapshot); err != nil || string(b) != "before" {
				t.Fatalf("snapshot = %q, %v; want it untouched", b, err)
			}
		})
	}
}

func TestRealScripts_Status(t *testing.T) {
	got, err := realClient(t).Status(t.Context())
	if err != nil || !got.OK || got.Installed != (got.Tasks > 0) || len(got.Details) != got.Tasks {
		t.Fatalf("Status = %+v, %v", got, err)
	}
}

func TestRealScripts_CheckDiscordFields(t *testing.T) {
	const webhook = "https://discord.com/api/webhooks/123456789012345678/abcDEF"
	s := newService(realClient(t), &fakeStore{}, &fakeScheduler{})
	tests := []struct {
		name  string
		saved Discord
		want  []string
	}{
		{"webhook and role", Discord{webhook, "123456789012345678"}, nil},
		{"webhook only", Discord{webhook, ""}, nil},
		{"nothing", Discord{}, nil},
		{"both wrong", Discord{"https://example.com/abc", "12"}, []string{"webhook", "role"}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := s.checkDiscord(tc.saved)
			if err != nil || len(got) != len(tc.want) {
				t.Fatalf("checkDiscord = %q, %v; want problems with %q", got, err, tc.want)
			}
			for i, field := range tc.want {
				if !strings.Contains(got[i], field) || strings.Contains(got[i], "example.com") {
					t.Errorf("problem %d = %q, want it about %s without the address", i, got[i], field)
				}
			}
		})
	}
}
