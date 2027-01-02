package reminders

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/haohow123/beanfun-launcher/internal/deelevate"
)

const (
	plainList   = `{"items":[{"name":"a"}]}`
	withWebhook = `{"Webhook":"https://discord.com/api/webhooks/9/theirs","role":"99999999999999999","items":[{"name":"a"}]}`
)

var (
	mine   = Discord{Webhook: "https://discord.com/api/webhooks/1/mine", Role: "11111111111111111"}
	theirs = Discord{Webhook: "https://discord.com/api/webhooks/9/theirs", Role: "99999999999999999"}
)

func (w *world) list(t *testing.T, content string) {
	t.Helper()
	if err := os.WriteFile(w.svc.snapshot(), []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func (w *world) snapshot(t *testing.T) string {
	t.Helper()
	content, err := os.ReadFile(w.svc.snapshot())
	if err != nil {
		t.Fatal(err)
	}
	return string(content)
}

func (w *world) save(t *testing.T, to Channel, d Discord) {
	t.Helper()
	w.svc.prefs.Channel = to
	w.store.prefs.Channel = to
	if err := w.svc.saveDiscord(d); err != nil {
		t.Fatal(err)
	}
}

func (w *world) wantDestination(t *testing.T, want Discord) {
	t.Helper()
	got, err := discordIn([]byte(w.snapshot(t)))
	if err != nil || got != want {
		t.Fatalf("the scripts read %+v, %v; want %+v", got, err, want)
	}
}

func (w *world) wantDiscord(t *testing.T, want Discord) {
	t.Helper()
	if got, err := w.svc.Discord(); err != nil || got != want {
		t.Fatalf("Discord = %+v, %v; want %+v", got, err, want)
	}
}

func fileWith(t *testing.T, content string) string {
	t.Helper()
	path := chosenFile(t)
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestListFor(t *testing.T) {
	tests := []struct {
		name, list string
		to         destination
		want       string
		err        error
	}{
		{"off", withWebhook, destination{ChannelOff, mine}, plainList, nil},
		{"windows", withWebhook, destination{ChannelWindows, mine}, plainList, nil},
		{"discord", withWebhook, destination{ChannelDiscord, mine}, `{"webhook":"` + mine.Webhook + `","role":"` + mine.Role + `","items":[{"name":"a"}]}`, nil},
		{"discord without a role", withWebhook, destination{ChannelDiscord, Discord{Webhook: mine.Webhook}}, `{"webhook":"` + mine.Webhook + `","items":[{"name":"a"}]}`, nil},
		{"discord without a webhook", withWebhook, destination{ChannelDiscord, Discord{Role: mine.Role}}, plainList, nil},
		{"byte order mark", "\ufeff" + withWebhook, destination{}, plainList, nil},
		{"not JSON", `<html>`, destination{}, "", ErrListFormat},
		{"null", `null`, destination{}, "", ErrListFormat},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := listFor([]byte(tc.list), tc.to)
			if !errors.Is(err, tc.err) {
				t.Fatalf("err = %v, want %v", err, tc.err)
			}
			if tc.err != nil {
				return
			}
			var gotValue, wantValue any
			if json.Unmarshal(got, &gotValue) != nil || json.Unmarshal([]byte(tc.want), &wantValue) != nil || !reflect.DeepEqual(gotValue, wantValue) {
				t.Fatalf("got %s, want %s", got, tc.want)
			}
		})
	}
}

func TestSetChannel_DecidesWhatTheScriptsRead(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `["00:00"]`)
	w.save(t, ChannelOff, mine)
	for _, step := range []struct {
		to   Channel
		want Discord
	}{
		{ChannelDiscord, mine},
		{ChannelWindows, Discord{}},
		{ChannelDiscord, mine},
		{ChannelOff, Discord{}},
	} {
		w.store.prefs.MidnightDone, w.svc.prefs.MidnightDone = "", ""
		if err := w.svc.SetChannel(step.to); err != nil {
			t.Fatal(err)
		}
		w.wantDestination(t, step.want)
		w.wantDiscord(t, mine)
		if w.store.prefs.Channel != step.to || (w.sched.beat != nil) != (step.to != ChannelOff) {
			t.Fatalf("%q: saved %+v, sending = %v", step.to, w.store.prefs, w.sched.beat != nil)
		}
		if step.to != ChannelOff {
			w.beatAt(t, "2026-12-22 12:01:00")
		}
	}
	w.wantSends(t)
	if err := w.svc.SetChannel("email"); !errors.Is(err, errBadChannel) {
		t.Fatalf("SetChannel = %v, want errBadChannel", err)
	}
}

func TestSetChannel_CancelsTheSendUnderWay(t *testing.T) {
	w := newWorld(t, "2026-12-22 19:59:00", `["20:00"]`)
	w.save(t, ChannelOff, mine)
	if err := w.svc.SetChannel(ChannelDiscord); err != nil {
		t.Fatal(err)
	}
	var after error
	w.onSend = func(ctx context.Context) {
		if err := w.svc.SetChannel(ChannelWindows); err != nil {
			t.Error(err)
		}
		after = ctx.Err()
	}
	w.beatAt(t, "2026-12-22 20:00:00")
	if !errors.Is(after, context.Canceled) {
		t.Fatalf("send to Discord after choosing Windows: %v, want it cancelled", after)
	}
}

func TestSetChannel_SaveFailureRestoresEverything(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	w.save(t, ChannelOff, mine)
	if err := w.svc.SetChannel(ChannelDiscord); err != nil {
		t.Fatal(err)
	}
	w.store.err = errors.New("disk full")
	if err := w.svc.SetChannel(ChannelWindows); !errors.Is(err, w.store.err) {
		t.Fatalf("SetChannel = %v, want the save error", err)
	}
	w.wantDestination(t, mine)
	if w.svc.State().Channel != ChannelDiscord || w.sched.beat == nil {
		t.Fatalf("state = %+v, sending = %v; want Discord as before", w.svc.State(), w.sched.beat != nil)
	}
}

func TestDiscordWithoutWebhookSendsNothing(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `["00:00"]`)
	if err := w.svc.SetChannel(ChannelDiscord); err != nil {
		t.Fatal(err)
	}
	if w.sched.beat != nil || !reflect.DeepEqual(w.svc.State(), State{HasFile: true, Channel: ChannelDiscord, Done: []string{}}) {
		t.Fatalf("sending = %v, state %+v", w.sched.beat != nil, w.svc.State())
	}
	w.svc.prefs.MidnightDone = "2026-12-21"
	if problems, err := w.svc.SaveDiscord(" "+mine.Webhook+"\n", mine.Role); err != nil || len(problems) > 0 {
		t.Fatalf("SaveDiscord = %q, %v", problems, err)
	}
	w.wantDestination(t, mine)
	if !w.svc.State().HasWebhook {
		t.Error("State does not say a webhook is saved")
	}
	w.beatAt(t, "2026-12-22 12:01:00")
	w.wantSends(t)
	if _, err := w.svc.SaveDiscord("", ""); err != nil {
		t.Fatal(err)
	}
	w.wantDestination(t, Discord{})
	if w.sched.beat != nil {
		t.Error("still sending after the webhook was removed")
	}
}

func TestSaveDiscord_WhileNotOnDiscordOnlyKeepsIt(t *testing.T) {
	for _, to := range []Channel{ChannelOff, ChannelWindows} {
		t.Run("channel "+string(to), func(t *testing.T) {
			w := newWorld(t, "2026-12-22 12:00:00", `[]`)
			w.save(t, to, Discord{})
			if _, err := w.svc.SaveDiscord(mine.Webhook, ""); err != nil {
				t.Fatal(err)
			}
			w.wantDestination(t, Discord{})
			w.wantDiscord(t, Discord{Webhook: mine.Webhook})
			if w.store.prefs.Channel != to {
				t.Fatalf("channel = %q, want it unchanged", w.store.prefs.Channel)
			}
		})
	}
}

func TestSaveDiscord_RefusedKeepsTheSavedOne(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	w.save(t, ChannelDiscord, mine)
	w.refuse = true
	problems, err := w.svc.SaveDiscord("https://example.com/hook", "")
	if err != nil || !slices.Equal(problems, []string{"設定檔有錯"}) {
		t.Fatalf("SaveDiscord = %q, %v; want the script's words", problems, err)
	}
	w.wantDiscord(t, mine)
	if _, err := os.Stat(w.svc.staged()); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the checked copy is still there: %v", err)
	}
}

func TestSaveDiscord_FailedCheckLeavesNoCopy(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	w.save(t, ChannelDiscord, mine)
	w.checkErr = errOffline
	if _, err := w.svc.SaveDiscord(theirs.Webhook, ""); !errors.Is(err, errOffline) {
		t.Fatalf("SaveDiscord = %v, want %v", err, errOffline)
	}
	w.wantDiscord(t, mine)
	if _, err := os.Stat(w.svc.staged()); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the checked copy is still there: %v", err)
	}
}

func TestChoose_WebhookInTheFile(t *testing.T) {
	tests := []struct {
		name     string
		channel  Channel
		saved    Discord
		file     string
		want     Discord
		inUse    Discord
		taken    bool
		sendsNow bool
	}{
		{"fills empty fields", ChannelOff, Discord{}, withWebhook, theirs, Discord{}, true, false},
		{"does not switch Windows to Discord", ChannelWindows, Discord{}, withWebhook, theirs, Discord{}, true, true},
		{"starts Discord that waited for one", ChannelDiscord, Discord{}, withWebhook, theirs, theirs, true, true},
		{"keeps what was typed", ChannelDiscord, mine, withWebhook, mine, mine, false, true},
		{"nothing to take", ChannelOff, Discord{}, plainList, Discord{}, Discord{}, false, false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			w := newWorld(t, "2026-12-22 12:00:00", `["00:00"]`)
			w.save(t, tc.channel, tc.saved)
			got, err := w.svc.Choose(fileWith(t, tc.file))
			if err != nil || !got.Check.OK || got.WebhookTaken != tc.taken {
				t.Fatalf("Choose = %+v, %v; want taken = %v", got, err, tc.taken)
			}
			w.wantDiscord(t, tc.want)
			w.wantDestination(t, tc.inUse)
			if w.store.prefs.Channel != tc.channel || (w.sched.beat != nil) != tc.sendsNow {
				t.Fatalf("saved %+v, sending = %v", w.store.prefs, w.sched.beat != nil)
			}
			if tc.sendsNow {
				w.beatAt(t, "2026-12-22 12:01:00")
				w.wantSends(t)
			}
		})
	}
}

func TestResume_AdoptsThePreviousVersion(t *testing.T) {
	tests := []struct {
		name  string
		prefs Prefs
		list  string
		want  Channel
		saved Discord
		inUse Discord
	}{
		{"on with a webhook", Prefs{Enabled: true}, withWebhook, ChannelDiscord, theirs, theirs},
		{"on without a webhook", Prefs{Enabled: true}, plainList, ChannelWindows, Discord{}, Discord{}},
		{"off with a webhook", Prefs{}, withWebhook, ChannelOff, theirs, Discord{}},
		{"off without a webhook", Prefs{}, plainList, ChannelOff, Discord{}, Discord{}},
		{"tasks with a webhook", Prefs{TasksVersion: "x"}, withWebhook, ChannelDiscord, theirs, theirs},
		{"tasks without a webhook", Prefs{TasksVersion: "x"}, plainList, ChannelWindows, Discord{}, Discord{}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			w := newWorld(t, "2026-12-22 12:00:00", `[]`)
			w.list(t, tc.list)
			w.svc.prefs, w.store.prefs = tc.prefs, tc.prefs
			if tc.prefs.TasksVersion != "" {
				w.details = w.ownDetails("20-00")
			}
			w.svc.resume()
			if got := w.store.prefs; got.Channel != tc.want || got.Enabled {
				t.Fatalf("saved prefs = %+v, want channel %q", got, tc.want)
			}
			w.wantDiscord(t, tc.saved)
			w.wantDestination(t, tc.inUse)
			if (w.sched.beat != nil) != (tc.want != ChannelOff) {
				t.Fatalf("sending = %v", w.sched.beat != nil)
			}
		})
	}
}

func TestResume_RepairsAnInterruptedSwitch(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	w.save(t, ChannelWindows, mine)
	w.list(t, withWebhook)
	w.sched.onStart = func() { w.wantDestination(t, Discord{}) }
	w.svc.resume()
	if w.sched.beat == nil {
		t.Fatal("not sending")
	}
}

func TestResume_SendsNothingWhenItCannotRepair(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	w.save(t, ChannelWindows, mine)
	w.list(t, `{"webhook":`)
	w.svc.resume()
	if w.sched.beat != nil {
		t.Fatal("sending from a list that may still hold a webhook")
	}
	if _, err := w.svc.SendTest(); !errors.Is(err, ErrListFormat) {
		t.Fatalf("SendTest = %v, want ErrListFormat", err)
	}
}

func TestResume_RecoversABrokenDiscordFile(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	w.save(t, ChannelDiscord, mine)
	w.list(t, withWebhook)
	if err := os.WriteFile(w.svc.discordPath(), []byte(`{"webhook":`), 0o600); err != nil {
		t.Fatal(err)
	}
	w.svc.resume()
	w.wantDiscord(t, theirs)
	w.wantDestination(t, theirs)
}

func TestTurningOffCancelsATestUnderWay(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	w.save(t, ChannelOff, mine)
	if err := w.svc.SetChannel(ChannelDiscord); err != nil {
		t.Fatal(err)
	}
	var background sync.WaitGroup
	w.svc.spawn = func(f func()) { background.Go(f) }
	w.svc.client.run = func(ctx context.Context, _ string, _ ...string) (deelevate.Result, error) {
		if err := w.svc.SetChannel(ChannelOff); err != nil {
			t.Error(err)
		}
		return deelevate.Result{}, ctx.Err()
	}
	if _, err := w.svc.SendTest(); !errors.Is(err, ErrOff) {
		t.Fatalf("SendTest = %v, want ErrOff", err)
	}
	background.Wait()
	w.wantDestination(t, Discord{})
}

func TestTurningOffTakesTheWebhookOutWithoutTheDiscordFile(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	w.save(t, ChannelDiscord, mine)
	w.list(t, withWebhook)
	if err := os.Remove(w.svc.discordPath()); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(w.svc.discordPath(), 0o700); err != nil {
		t.Fatal(err)
	}
	if _, err := w.svc.Discord(); err == nil {
		t.Fatal("the Discord settings are readable, so this test shows nothing")
	}
	if err := w.svc.SetChannel(ChannelOff); err != nil {
		t.Fatal(err)
	}
	w.wantDestination(t, Discord{})
}

func TestResume_FirstVisitWritesNothing(t *testing.T) {
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	if err := os.Remove(w.svc.snapshot()); err != nil {
		t.Fatal(err)
	}
	w.svc.resume()
	if left, err := os.ReadDir(w.svc.client.dir); err != nil || len(left) > 0 {
		t.Fatalf("folder holds %v, %v", left, err)
	}
}

func TestWebhookStaysOutOfErrorsLogsAndSettings(t *testing.T) {
	var log bytes.Buffer
	before := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&log, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(before) })
	w := newWorld(t, "2026-12-22 12:00:00", `[]`)
	var said []string
	note := func(err error) {
		if err != nil {
			said = append(said, err.Error())
		}
	}
	_, err := w.svc.SaveDiscord(mine.Webhook, mine.Role)
	note(err)
	note(w.svc.SetChannel(ChannelDiscord))
	saved, err := json.Marshal(w.store.prefs)
	note(err)
	w.store.err = errors.New("disk full")
	_, err = w.svc.SaveDiscord(theirs.Webhook, "")
	note(err)
	w.checkErr = errors.New("busy")
	_, err = w.svc.SaveDiscord(theirs.Webhook, "")
	note(err)
	w.svc.client.run = func(context.Context, string, ...string) (deelevate.Result, error) {
		return deelevate.Result{Stdout: []byte(theirs.Webhook)}, nil
	}
	_, err = w.svc.SaveDiscord(theirs.Webhook, "")
	note(err)
	if err := os.WriteFile(filepath.Join(w.svc.client.dir, discordName), []byte(theirs.Webhook), 0o600); err != nil {
		t.Fatal(err)
	}
	_, err = w.svc.Discord()
	note(err)
	w.svc.resume()
	if len(said) != 3 {
		t.Errorf("errors = %q, want 3", said)
	}
	if all := strings.Join(said, "\n") + log.String() + string(saved); strings.Contains(all, "webhooks/") {
		t.Fatalf("a webhook is in: %s", all)
	}
}
