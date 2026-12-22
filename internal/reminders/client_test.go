package reminders

import (
	"context"
	"errors"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/haohow123/beanfun-launcher/internal/deelevate"
)

const secret = "https://discord.com/api/webhooks/123/secret"

func fakeClient(stdout string, code int, gotArgs *[]string) *Client {
	return &Client{
		dir:        "scripts",
		powershell: func() (string, error) { return "powershell", nil },
		run: func(_ context.Context, _ string, args ...string) (deelevate.Result, error) {
			if gotArgs != nil {
				*gotArgs = args
			}
			return deelevate.Result{Stdout: []byte(stdout), ExitCode: code}, nil
		},
	}
}

func TestClient_CommandLines(t *testing.T) {
	log := filepath.Join("scripts", "reminders.log")
	at := time.Date(2026, 12, 5, 0, 0, 0, 0, time.Local)
	tests := []struct {
		name   string
		call   func(*Client) error
		script string
		args   []string
	}{
		{"check", func(c *Client) error { _, err := c.Check(t.Context(), "a.json"); return err },
			"install.ps1", []string{"-ConfigPath", "a.json", "-DryRun", "-Json"}},
		{"snapshot", func(c *Client) error { _, err := c.WriteSnapshot(t.Context(), "a.json", "s.json"); return err },
			"install.ps1", []string{"-ConfigPath", "a.json", "-SnapshotPath", "s.json", "-NoTasks", "-Json"}},
		{"install", func(c *Client) error { _, err := c.Install(t.Context(), "a.json", "s.json"); return err },
			"install.ps1", []string{"-ConfigPath", "a.json", "-SnapshotPath", "s.json", "-LogPath", log, "-Json"}},
		{"status", func(c *Client) error { _, err := c.Status(t.Context()); return err },
			"install.ps1", []string{"-Status", "-Json"}},
		{"uninstall", func(c *Client) error { _, err := c.Uninstall(t.Context(), "s.json"); return err },
			"uninstall.ps1", []string{"-SnapshotPath", "s.json", "-Json"}},
		{"test message", func(c *Client) error { _, err := c.SendTest(t.Context(), "s.json"); return err },
			"send.ps1", []string{"-ConfigPath", "s.json", "-LogPath", log, "-Test", "-Json"}},
		{"send", func(c *Client) error { return c.Send(t.Context(), "s.json", at) },
			"send.ps1", []string{"-ConfigPath", "s.json", "-LogPath", log, "-Time", "00:00", "-Date", "2026-12-05"}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			var got []string
			if err := tc.call(fakeClient(`{"ok":true}`, 0, &got)); err != nil {
				t.Fatalf("call: %v", err)
			}
			want := append([]string{"-NoProfile", "-ExecutionPolicy", "Bypass", "-File", filepath.Join("scripts", tc.script)}, tc.args...)
			if !slices.Equal(got, want) {
				t.Fatalf("args = %q\nwant   %q", got, want)
			}
		})
	}
}

func TestClient_Check(t *testing.T) {
	out := `{"ok":true,"errors":[],"channel":"discord","times":["00:00","21:00"],` +
		`"events":[{"name":"活動","time":"00:00","dates":[{"date":"2026-12-27","note":"三倍"}]}],` +
		`"preview":[{"date":"2026-12-22","time":"00:00","kind":"tasks","names":["每日任務"]}]}` + "\n"
	got, err := fakeClient(out, 0, nil).Check(t.Context(), "a.json")
	if err != nil {
		t.Fatalf("Check: %v", err)
	}
	if !got.OK || got.Channel != ChannelDiscord || !slices.Equal(got.Times, []string{"00:00", "21:00"}) {
		t.Errorf("Check = %+v", got)
	}
	if len(got.Events) != 1 || got.Events[0].Name != "活動" || got.Events[0].Dates[0] != (EventDate{"2026-12-27", "三倍"}) {
		t.Errorf("Events = %+v", got.Events)
	}
	if len(got.Preview) != 1 || got.Preview[0].Kind != PreviewTasks || got.Preview[0].Names[0] != "每日任務" {
		t.Errorf("Preview = %+v", got.Preview)
	}
}

func TestClient_RejectedConfigIsAResult(t *testing.T) {
	got, err := fakeClient(`{"ok":false,"errors":["第 1 項：缺少 name"]}`, 1, nil).Check(t.Context(), "a.json")
	if err != nil {
		t.Fatalf("Check: %v", err)
	}
	if got.OK || !slices.Equal(got.Errors, []string{"第 1 項：缺少 name"}) {
		t.Fatalf("Check = %+v, want the script's own errors", got)
	}
}

func TestClient_StatusNulls(t *testing.T) {
	out := `{"ok":true,"installed":true,"tasks":1,"details":[{"name":"20-00","script":null,"config":"C:\\a.json","log":null,"removable":null}]}`
	got, err := fakeClient(out, 0, nil).Status(t.Context())
	if err != nil {
		t.Fatalf("Status: %v", err)
	}
	d := got.Details[0]
	if !got.Installed || got.Tasks != 1 || d.Script != nil || d.Config == nil || *d.Config != `C:\a.json` || d.Removable != nil {
		t.Fatalf("Status = %+v", got)
	}
}

func TestClient_SendTestFailure(t *testing.T) {
	tests := []struct {
		out  string
		want TestResult
	}{
		{`{"ok":false,"channel":"discord","reason":"webhook_gone","status":404}`, TestResult{Channel: ChannelDiscord, Reason: "webhook_gone", Status: 404}},
		{`{"ok":false,"channel":null,"reason":"no_config","status":null}`, TestResult{Reason: "no_config"}},
	}
	for _, tc := range tests {
		got, err := fakeClient(tc.out, 1, nil).SendTest(t.Context(), "s.json")
		if err != nil || got != tc.want {
			t.Errorf("SendTest = %+v, %v; want %+v", got, err, tc.want)
		}
	}
}

func TestClient_UnusableOutput(t *testing.T) {
	tests := []struct {
		name, out string
		code      int
	}{
		{"nothing", "", 0},
		{"text", secret, 1},
		{"truncated", `{"ok":true,"errors":["` + secret, 0},
		{"ok with a failing exit code", `{"ok":true,"errors":["` + secret + `"]}`, 1},
		{"not ok with a zero exit code", `{"ok":false,"errors":["` + secret + `"]}`, 0},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := fakeClient(tc.out, tc.code, nil).Check(t.Context(), "a.json")
			if !errors.Is(err, ErrNoResult) {
				t.Fatalf("Check = %+v, %v; want ErrNoResult", got, err)
			}
			if strings.Contains(err.Error(), "webhooks") {
				t.Fatalf("error repeats the script's output: %v", err)
			}
		})
	}
}

func TestClient_SendExitCode(t *testing.T) {
	if err := fakeClient("", 0, nil).Send(t.Context(), "s.json", time.Now()); err != nil {
		t.Fatalf("Send = %v, want nil", err)
	}
	if err := fakeClient(secret, 1, nil).Send(t.Context(), "s.json", time.Now()); !errors.Is(err, ErrSendFailed) || strings.Contains(err.Error(), "webhooks") {
		t.Fatalf("Send = %v, want ErrSendFailed without output", err)
	}
}

func TestClient_RunError(t *testing.T) {
	c := fakeClient("", 0, nil)
	c.run = func(context.Context, string, ...string) (deelevate.Result, error) {
		return deelevate.Result{}, deelevate.ErrNoDesktopUser
	}
	if _, err := c.Status(t.Context()); !errors.Is(err, deelevate.ErrNoDesktopUser) {
		t.Fatalf("Status = %v, want ErrNoDesktopUser", err)
	}
}

func TestDefaults_RunAsDesktopUser(t *testing.T) {
	same := func(a, b any) bool { return reflect.ValueOf(a).Pointer() == reflect.ValueOf(b).Pointer() }
	if !same(NewClient("scripts").run, deelevate.Run) {
		t.Error("NewClient does not start scripts through deelevate.Run")
	}
	if !same(asUserFn, deelevate.Do) {
		t.Error("SyncScripts does not write through deelevate.Do")
	}
}
