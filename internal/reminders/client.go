package reminders

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"time"

	"github.com/haohow123/beanfun-launcher/internal/deelevate"
)

const (
	openTimeout  = 15 * time.Second
	queryTimeout = time.Minute
	testTimeout  = time.Minute
	tasksTimeout = 5 * time.Minute
	sendTimeout  = 10 * time.Minute
)

var (
	ErrNoResult   = errors.New("reminders: script gave no usable result")
	ErrSendFailed = errors.New("reminders: send failed")
)

const EditorURL = "https://haohow123.github.io/windows-discord-reminders/"

type Channel string

const (
	ChannelDiscord Channel = "discord"
	ChannelWindows Channel = "windows"
)

type PreviewKind string

const (
	PreviewTasks   PreviewKind = "tasks"
	PreviewNotices PreviewKind = "notices"
)

type PreviewEntry struct {
	Date  string      `json:"date"`
	Time  string      `json:"time"`
	Kind  PreviewKind `json:"kind"`
	Names []string    `json:"names"`
}

type EventDate struct {
	Date string `json:"date"`
	Note string `json:"note"`
}

type Event struct {
	Name  string      `json:"name"`
	Time  string      `json:"time"`
	Dates []EventDate `json:"dates"`
}

type CheckResult struct {
	OK      bool           `json:"ok"`
	Errors  []string       `json:"errors"`
	Channel Channel        `json:"channel"`
	Times   []string       `json:"times"`
	Events  []Event        `json:"events"`
	Preview []PreviewEntry `json:"preview"`
	Counts  *Counts        `json:"counts"`
}

type Counts struct {
	Items  int `json:"items"`
	Events int `json:"events"`
}

type ApplyResult struct {
	OK      bool     `json:"ok"`
	Errors  []string `json:"errors"`
	Channel Channel  `json:"channel"`
	Tasks   int      `json:"tasks"`
}

type RemoveResult struct {
	OK      bool     `json:"ok"`
	Errors  []string `json:"errors"`
	Removed int      `json:"removed"`
}

type TaskDetail struct {
	Name      string  `json:"name"`
	Script    *string `json:"script"`
	Config    *string `json:"config"`
	Log       *string `json:"log"`
	Removable *bool   `json:"removable"`
}

type StatusResult struct {
	OK        bool         `json:"ok"`
	Errors    []string     `json:"errors"`
	Installed bool         `json:"installed"`
	Tasks     int          `json:"tasks"`
	Details   []TaskDetail `json:"details"`
}

type TestResult struct {
	OK      bool    `json:"ok"`
	Channel Channel `json:"channel"`
	Reason  string  `json:"reason"`
	Status  int     `json:"status"`
}

type runFunc func(ctx context.Context, exe string, args ...string) (deelevate.Result, error)

type Client struct {
	dir        string
	run        runFunc
	powershell func() (string, error)
	explorer   func() (string, error)
}

func NewClient(dir string) *Client {
	return &Client{dir: dir, run: deelevate.Run, powershell: powershellPath, explorer: explorerPath}
}

func (c *Client) logPath() string {
	return filepath.Join(c.dir, "reminders.log")
}

func (c *Client) Check(ctx context.Context, config string) (CheckResult, error) {
	var r CheckResult
	err := c.query(ctx, queryTimeout, &r, &r.OK, installScript, "-ConfigPath", config, "-DryRun", "-Json")
	if err != nil {
		return CheckResult{}, err
	}
	return r.withLists(), nil
}

func (r CheckResult) withLists() CheckResult {
	r.Errors = orEmpty(r.Errors)
	r.Times = orEmpty(r.Times)
	r.Events = orEmpty(r.Events)
	r.Preview = orEmpty(r.Preview)
	return r
}

func orEmpty[T any](s []T) []T {
	if s == nil {
		return []T{}
	}
	return s
}

func (c *Client) WriteSnapshot(ctx context.Context, config, snapshot string) (ApplyResult, error) {
	return c.apply(ctx, queryTimeout, "-ConfigPath", config, "-SnapshotPath", snapshot, "-NoTasks", "-Json")
}

func (c *Client) Install(ctx context.Context, config, snapshot string) (ApplyResult, error) {
	return c.apply(ctx, tasksTimeout, "-ConfigPath", config, "-SnapshotPath", snapshot, "-LogPath", c.logPath(), "-Json")
}

func (c *Client) apply(ctx context.Context, timeout time.Duration, args ...string) (ApplyResult, error) {
	var r ApplyResult
	if err := c.query(ctx, timeout, &r, &r.OK, installScript, args...); err != nil {
		return ApplyResult{}, err
	}
	return r, nil
}

func (c *Client) Status(ctx context.Context) (StatusResult, error) {
	var r StatusResult
	if err := c.query(ctx, queryTimeout, &r, &r.OK, installScript, "-Status", "-Json"); err != nil {
		return StatusResult{}, err
	}
	return r, nil
}

func (c *Client) Uninstall(ctx context.Context, snapshot string) (RemoveResult, error) {
	var r RemoveResult
	if err := c.query(ctx, tasksTimeout, &r, &r.OK, uninstallScript, "-SnapshotPath", snapshot, "-Json"); err != nil {
		return RemoveResult{}, err
	}
	return r, nil
}

func (c *Client) SendTest(ctx context.Context, snapshot string) (TestResult, error) {
	var r TestResult
	if err := c.query(ctx, testTimeout, &r, &r.OK, sendScript, "-ConfigPath", snapshot, "-LogPath", c.logPath(), "-Test", "-Json"); err != nil {
		return TestResult{}, err
	}
	return r, nil
}

func (c *Client) Send(ctx context.Context, snapshot string, at time.Time) error {
	res, err := c.script(ctx, sendTimeout, sendScript,
		"-ConfigPath", snapshot, "-LogPath", c.logPath(), "-Time", at.Format(clockFmt), "-Date", at.Format(dayFmt))
	if err != nil {
		return err
	}
	if res.ExitCode != 0 {
		return fmt.Errorf("%w: exit code %d", ErrSendFailed, res.ExitCode)
	}
	return nil
}

func (c *Client) OpenEditor(ctx context.Context) error {
	exe, err := c.explorer()
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, openTimeout)
	defer cancel()
	if _, err := c.run(ctx, exe, EditorURL); err != nil {
		return fmt.Errorf("reminders: open the editor: %w", err)
	}
	return nil
}

func (c *Client) query(ctx context.Context, timeout time.Duration, into any, ok *bool, script string, args ...string) error {
	res, err := c.script(ctx, timeout, script, args...)
	if err != nil {
		return err
	}
	line := bytes.TrimSpace(res.Stdout)
	if json.Unmarshal(line, into) != nil || *ok != (res.ExitCode == 0) {
		return fmt.Errorf("%w: %s exit code %d, %d bytes of output", ErrNoResult, script, res.ExitCode, len(res.Stdout))
	}
	return nil
}

func (c *Client) script(ctx context.Context, timeout time.Duration, script string, args ...string) (deelevate.Result, error) {
	exe, err := c.powershell()
	if err != nil {
		return deelevate.Result{}, err
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	full := append([]string{"-NoProfile", "-ExecutionPolicy", "Bypass", "-File", filepath.Join(c.dir, script)}, args...)
	res, err := c.run(ctx, exe, full...)
	if err != nil {
		return deelevate.Result{}, fmt.Errorf("reminders: %s: %w", script, err)
	}
	return res, nil
}
