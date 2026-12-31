package reminders

import (
	"context"
	"errors"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"
)

const newerPreset = `{"remind":["20:00"],"items":[{"name":"newer"}],"events":[]}`

var errOffline = errors.New("offline")

type site struct {
	body      string
	err       error
	downloads int
	during    func()
}

func (p *site) get(ctx context.Context) ([]byte, error) {
	p.downloads++
	if p.during != nil {
		during := p.during
		p.during = nil
		during()
	}
	return []byte(p.body), errors.Join(p.err, ctx.Err())
}

func newSite(w *world) *site {
	p := &site{body: samplePreset}
	w.svc.preset = p.get
	return p
}

func freshWorld(t *testing.T, start, times string) (*world, *site) {
	t.Helper()
	w := newWorld(t, start, times)
	if err := os.Remove(w.svc.snapshot()); err != nil {
		t.Fatal(err)
	}
	return w, newSite(w)
}

func (w *world) restart() {
	before := w.svc
	w.sched.beat, w.sched.update = nil, nil
	w.svc = newService(before.client, w.store, w.sched)
	w.svc.now, w.svc.spawn, w.svc.preset = before.now, before.spawn, before.preset
	w.svc.resume()
}

func (w *world) use(t *testing.T, choose func() error) {
	t.Helper()
	if err := choose(); err != nil {
		t.Fatal(err)
	}
}

func (w *world) choose(t *testing.T, content string) {
	t.Helper()
	got, err := w.svc.Choose(fileWith(t, content))
	if err != nil || !got.Check.OK {
		t.Fatalf("Choose = %+v, %v", got, err)
	}
}

func (w *world) updateAt(t *testing.T, s string) time.Duration {
	t.Helper()
	w.now = clock(t, s)
	if w.sched.update == nil {
		t.Fatal("the default list is not kept updated")
	}
	return w.sched.update(t.Context())
}

func (w *world) wantList(t *testing.T, kind ListKind, name string) {
	t.Helper()
	if got := w.store.prefs.List; got != kind || w.svc.State().List != kind {
		t.Fatalf("list = %q, want %q", got, kind)
	}
	if got := w.snapshot(t); !strings.Contains(got, `"`+name+`"`) {
		t.Fatalf("the scripts read %s, want the list with %q", got, name)
	}
}

func TestDefaultList_NothingIsDownloadedUntilTheUserAgrees(t *testing.T) {
	tests := []struct {
		name    string
		arrange func(*testing.T, *world)
	}{
		{"first visit", func(*testing.T, *world) {}},
		{"own list", func(t *testing.T, w *world) { w.choose(t, plainList) }},
		{"back on the own list", func(t *testing.T, w *world) {
			w.choose(t, plainList)
			w.use(t, w.svc.UseDefaultList)
			w.use(t, w.svc.UseCustomList)
		}},
		{"stopped", func(t *testing.T, w *world) {
			w.use(t, w.svc.UseDefaultList)
			w.use(t, w.svc.StopDefaultList)
		}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			w, site := freshWorld(t, "2026-12-22 12:00:00", `[]`)
			tc.arrange(t, w)
			site.downloads = 0
			if w.sched.update != nil {
				if next := w.updateAt(t, "2026-12-22 18:30:00"); next != 0 {
					t.Errorf("looks again in %v, want it to end", next)
				}
			}
			w.restart()
			if w.sched.update != nil || site.downloads != 0 {
				t.Fatalf("%d downloads, updating = %v; want none", site.downloads, w.sched.update != nil)
			}
		})
	}
}

func TestDefaultList_FirstUse(t *testing.T) {
	w, _ := freshWorld(t, "2026-12-22 08:10:00", `[]`)
	w.store.prefs.CardHidden, w.svc.prefs.CardHidden = true, true
	w.use(t, w.svc.UseDefaultList)
	w.wantList(t, ListDefault, "new")
	want := State{HasFile: true, List: ListDefault, UpdatedAt: "2026-12-22 08:10", Done: []string{}}
	if got := w.svc.State(); !reflect.DeepEqual(got, want) {
		t.Fatalf("State = %+v, want %+v", got, want)
	}
}

func TestDefaultList_EverySixHours(t *testing.T) {
	w, site := freshWorld(t, "2026-12-22 08:00:00", `[]`)
	w.use(t, w.svc.UseDefaultList)
	checks := w.checks
	w.updateAt(t, "2026-12-22 13:59:00")
	if site.downloads != 1 {
		t.Fatalf("%d downloads before six hours, want 1", site.downloads)
	}
	w.updateAt(t, "2026-12-22 14:00:00")
	if site.downloads != 2 || w.checks != checks {
		t.Fatalf("%d downloads, %d more checks; want a second download and no script for the same content", site.downloads, w.checks-checks)
	}
	if got := w.svc.State().UpdatedAt; got != "2026-12-22 14:00" {
		t.Errorf("updated at %q", got)
	}
	site.err = errOffline
	w.updateAt(t, "2026-12-22 20:00:00")
	w.updateAt(t, "2026-12-22 20:01:00")
	if site.downloads != 3 {
		t.Fatalf("%d downloads, want a failed one to wait for its next turn too", site.downloads)
	}
}

func TestDefaultList_FailuresKeepTheListInUse(t *testing.T) {
	tests := []struct {
		name    string
		arrange func(*world, *site)
		want    error
	}{
		{"offline", func(_ *world, p *site) { p.err = errOffline }, errOffline},
		{"not a list", func(_ *world, p *site) { p.body = `<html>` }, ErrPresetDownload},
		{"refused by the scripts", func(w *world, p *site) { p.body, w.refuse = newerPreset, true }, ErrListRefused},
		{"the check does not run", func(w *world, p *site) { p.body, w.checkErr = newerPreset, errOffline }, errOffline},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			w, site := freshWorld(t, "2026-12-22 08:00:00", `[]`)
			w.use(t, w.svc.UseDefaultList)
			tc.arrange(w, site)
			w.now = clock(t, "2026-12-22 09:00:00")
			if err := w.svc.UseDefaultList(); !errors.Is(err, tc.want) {
				t.Fatalf("UseDefaultList = %v, want %v", err, tc.want)
			}
			w.wantList(t, ListDefault, "new")
			if got := w.svc.State(); got.UpdateError == "" || got.UpdatedAt != "2026-12-22 08:00" {
				t.Fatalf("State = %+v, want the failure and the old time", got)
			}
			if _, err := os.Stat(w.svc.staged()); !errors.Is(err, os.ErrNotExist) {
				t.Errorf("the checked copy is still there: %v", err)
			}
			site.body, site.err, w.refuse, w.checkErr = newerPreset, nil, false, nil
			w.use(t, w.svc.UseDefaultList)
			w.wantList(t, ListDefault, "newer")
			if got := w.svc.State().UpdateError; got != "" {
				t.Errorf("still says %q after an update that worked", got)
			}
		})
	}
}

func TestDefaultList_AnUpdateSendsNothing(t *testing.T) {
	w, site := freshWorld(t, "2026-12-22 08:00:00", `["00:00","20:00"]`)
	w.use(t, w.svc.UseDefaultList)
	w.use(t, func() error { return w.svc.SetChannel(ChannelWindows) })
	w.beatAt(t, "2026-12-22 19:59:00")
	w.beatAt(t, "2026-12-22 20:00:00")
	w.wantSends(t, "2026-12-22 20:00")
	site.body, w.times = newerPreset, `["00:00","12:00","20:00","20:01"]`
	w.updateAt(t, "2026-12-22 20:00:20")
	w.wantList(t, ListDefault, "newer")
	w.beatAt(t, "2026-12-22 20:00:30")
	w.wantSends(t, "2026-12-22 20:00")
	w.beatAt(t, "2026-12-22 20:01:00")
	w.wantSends(t, "2026-12-22 20:00", "2026-12-22 20:01")
}

func TestDefaultList_StartupUpdatesBeforeSending(t *testing.T) {
	w, site := freshWorld(t, "2026-12-21 12:00:00", `["00:00","20:00"]`)
	w.use(t, w.svc.UseDefaultList)
	w.use(t, func() error { return w.svc.SetChannel(ChannelWindows) })
	w.now = clock(t, "2026-12-22 19:59:50")
	site.body = newerPreset
	site.during = func() {
		if w.sched.beat != nil {
			t.Error("sending started before the update")
		}
		w.now = clock(t, "2026-12-22 20:00:05")
	}
	w.restart()
	if got := w.store.prefs.MidnightDone; got != "2026-12-21" {
		t.Errorf("the update counted 00:00 as handled on %q", got)
	}
	w.beatAt(t, "2026-12-22 20:00:05")
	w.wantList(t, ListDefault, "newer")
	w.wantSends(t, "2026-12-22 00:00", "2026-12-22 20:00")
}

func TestDefaultList_StartupOfflineUsesTheOldList(t *testing.T) {
	w, site := freshWorld(t, "2026-12-21 12:00:00", `["00:00"]`)
	w.use(t, w.svc.UseDefaultList)
	w.use(t, func() error { return w.svc.SetChannel(ChannelWindows) })
	site.err = errOffline
	w.now = clock(t, "2026-12-22 09:00:00")
	w.restart()
	w.beatAt(t, "2026-12-22 09:00:01")
	w.wantSends(t, "2026-12-22 00:00")
}

func TestDefaultList_AFirstDownloadLaterInTheDaySendsNoMidnight(t *testing.T) {
	w, site := freshWorld(t, "2026-12-21 12:00:00", `["00:00"]`)
	w.svc.prefs.Channel = ChannelWindows
	site.err = errOffline
	if err := w.svc.UseDefaultList(); !errors.Is(err, errOffline) {
		t.Fatalf("UseDefaultList = %v", err)
	}
	if got := w.svc.State(); got.List != ListDefault || got.HasFile || got.UpdateError == "" {
		t.Fatalf("State = %+v, want the default list agreed to and not there yet", got)
	}
	w.beatAt(t, "2026-12-22 00:00:00")
	site.err = nil
	w.updateAt(t, "2026-12-22 09:00:00")
	w.beatAt(t, "2026-12-22 09:01:00")
	w.wantList(t, ListDefault, "new")
	w.wantSends(t)
}

func TestDefaultList_ALaterChoiceWins(t *testing.T) {
	tests := []struct {
		name string
		then func(*testing.T, *world)
		want ListKind
	}{
		{"a file", func(t *testing.T, w *world) { w.choose(t, plainList) }, ListCustom},
		{"stopped", func(t *testing.T, w *world) { w.use(t, w.svc.StopDefaultList) }, ListNone},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			w, site := freshWorld(t, "2026-12-22 08:00:00", `[]`)
			w.use(t, w.svc.UseDefaultList)
			site.body = newerPreset
			site.during = func() { tc.then(t, w) }
			download, cancelled := w.svc.preset, false
			w.svc.preset = func(ctx context.Context) ([]byte, error) {
				body, err := download(ctx)
				cancelled = ctx.Err() != nil
				return body, err
			}
			if err := w.svc.UseDefaultList(); !errors.Is(err, ErrListChanged) {
				t.Fatalf("UseDefaultList = %v, want ErrListChanged", err)
			}
			if !cancelled {
				t.Error("the download went on")
			}
			if got := w.svc.State(); got.List != tc.want || got.HasFile != (tc.want == ListCustom) || got.UpdateError != "" {
				t.Fatalf("State = %+v, want %q", got, tc.want)
			}
		})
	}
}

func TestDefaultList_FromTheOwnListWhileOffline(t *testing.T) {
	w, site := freshWorld(t, "2026-12-22 08:00:00", `[]`)
	w.choose(t, plainList)
	site.err = errOffline
	if err := w.svc.UseDefaultList(); !errors.Is(err, errOffline) {
		t.Fatalf("UseDefaultList = %v, want the reason", err)
	}
	w.wantList(t, ListCustom, "a")
	if w.sched.update != nil {
		t.Fatal("downloads later although the switch failed")
	}

	site.err = nil
	w.use(t, w.svc.UseDefaultList)
	w.use(t, w.svc.UseCustomList)
	w.wantList(t, ListCustom, "a")
	site.err = errOffline
	w.use(t, w.svc.UseDefaultList)
	w.wantList(t, ListDefault, "new")
	if w.svc.State().UpdateError == "" {
		t.Error("does not say that the saved copy could not be updated")
	}
}

func TestSwitchingListsSendsNothingAndKeepsTheChannel(t *testing.T) {
	w, _ := freshWorld(t, "2026-12-22 12:00:00", `["00:00"]`)
	w.choose(t, plainList)
	w.use(t, func() error { return w.svc.SetChannel(ChannelWindows) })
	for _, choose := range []func() error{w.svc.UseDefaultList, w.svc.UseCustomList, w.svc.UseDefaultList, w.svc.StopDefaultList} {
		w.svc.prefs.MidnightDone = "2026-12-21"
		w.use(t, choose)
		w.beatAt(t, "2026-12-22 12:01:00")
		if w.store.prefs.Channel != ChannelWindows {
			t.Fatalf("channel = %q", w.store.prefs.Channel)
		}
	}
	w.wantSends(t)
}

func TestStopDefaultList(t *testing.T) {
	t.Run("without an own list nothing is left", func(t *testing.T) {
		w, _ := freshWorld(t, "2026-12-22 19:58:00", `["20:00"]`)
		w.use(t, w.svc.UseDefaultList)
		w.use(t, func() error { return w.svc.SetChannel(ChannelWindows) })
		w.beatAt(t, "2026-12-22 19:59:00")
		w.use(t, w.svc.StopDefaultList)
		w.beatAt(t, "2026-12-22 20:00:00")
		w.wantSends(t)
		want := State{List: ListNone, Channel: ChannelWindows, CardHidden: true, UpdatedAt: "2026-12-22 19:58", Done: []string{}}
		if got := w.svc.State(); !reflect.DeepEqual(got, want) {
			t.Fatalf("State = %+v, want %+v", got, want)
		}
		if isFile(w.svc.snapshot()) {
			t.Error("the list in use is still there")
		}
	})
	t.Run("the saved copy comes back when the new list cannot be used", func(t *testing.T) {
		tests := []struct {
			name    string
			arrange func(*world, *site)
		}{
			{"refused by the scripts", func(w *world, p *site) { p.body, w.refuse = newerPreset, true }},
			{"offline", func(_ *world, p *site) { p.err = errOffline }},
		}
		for _, tc := range tests {
			t.Run(tc.name, func(t *testing.T) {
				w, site := freshWorld(t, "2026-12-22 08:00:00", `[]`)
				w.use(t, w.svc.UseDefaultList)
				w.use(t, w.svc.StopDefaultList)
				tc.arrange(w, site)
				w.now = clock(t, "2026-12-23 09:00:00")
				w.use(t, w.svc.UseDefaultList)
				w.wantList(t, ListDefault, "new")
				if got := w.svc.State(); got.UpdateError == "" || got.UpdatedAt != "2026-12-22 08:00" {
					t.Fatalf("State = %+v, want the failure and the time of the saved copy", got)
				}
				if w.sched.update == nil {
					t.Error("does not try again later")
				}
			})
		}
	})
	t.Run("choosing the default list again sends today, even with a minute passing during the download", func(t *testing.T) {
		tests := []struct {
			name    string
			arrange func(*site)
		}{
			{"the same list online", func(*site) {}},
			{"offline", func(p *site) { p.err = errOffline }},
		}
		for _, tc := range tests {
			t.Run(tc.name, func(t *testing.T) {
				w, site := freshWorld(t, "2026-12-22 19:00:00", `["20:00"]`)
				w.use(t, w.svc.UseDefaultList)
				w.use(t, func() error { return w.svc.SetChannel(ChannelWindows) })
				w.use(t, w.svc.StopDefaultList)
				tc.arrange(site)
				site.during = func() { w.beatAt(t, "2026-12-22 19:30:00") }
				w.use(t, w.svc.UseDefaultList)
				w.beatAt(t, "2026-12-22 20:00:00")
				w.wantSends(t, "2026-12-22 20:00")
			})
		}
	})
	t.Run("with an own list that one is used", func(t *testing.T) {
		w, _ := freshWorld(t, "2026-12-22 12:00:00", `[]`)
		w.choose(t, plainList)
		w.use(t, w.svc.UseDefaultList)
		w.use(t, w.svc.StopDefaultList)
		w.wantList(t, ListCustom, "a")
		if w.svc.State().CardHidden {
			t.Error("the card is hidden")
		}
	})
	t.Run("cancels a send under way", func(t *testing.T) {
		w, _ := freshWorld(t, "2026-12-22 19:59:00", `["20:00"]`)
		w.use(t, w.svc.UseDefaultList)
		w.use(t, func() error { return w.svc.SetChannel(ChannelWindows) })
		var after error
		w.onSend = func(ctx context.Context) {
			w.use(t, w.svc.StopDefaultList)
			after = ctx.Err()
		}
		w.beatAt(t, "2026-12-22 20:00:00")
		if !errors.Is(after, context.Canceled) {
			t.Fatalf("send after stopping: %v, want it cancelled", after)
		}
	})
}

func TestLists_SaveFailureChangesNothing(t *testing.T) {
	w, _ := freshWorld(t, "2026-12-22 12:00:00", `[]`)
	w.choose(t, plainList)
	w.store.err = errors.New("disk full")
	if _, err := w.svc.Choose(fileWith(t, `{"items":[{"name":"b"}]}`)); !errors.Is(err, w.store.err) {
		t.Fatalf("Choose = %v, want the save error", err)
	}
	if err := w.svc.UseDefaultList(); !errors.Is(err, w.store.err) {
		t.Fatalf("UseDefaultList = %v, want the save error", err)
	}
	w.store.err = nil
	w.restart()
	w.wantList(t, ListCustom, "a")
	if isFile(w.svc.listPath(ListDefault)) {
		t.Error("the download stayed although the switch failed")
	}
}

func TestLists_NeverHoldAWebhook(t *testing.T) {
	w, site := freshWorld(t, "2026-12-22 12:00:00", `[]`)
	w.use(t, func() error { return w.svc.saveDiscord(mine) })
	w.choose(t, withWebhook)
	w.use(t, func() error { return w.svc.SetChannel(ChannelDiscord) })
	site.body = withWebhook
	w.use(t, w.svc.UseDefaultList)
	w.wantDestination(t, mine)
	w.wantDiscord(t, mine)
	for _, kind := range []ListKind{ListDefault, ListCustom} {
		content, err := os.ReadFile(w.svc.listPath(kind))
		if err != nil || strings.Contains(strings.ToLower(string(content)), "webhook") {
			t.Errorf("%s list = %s, %v", kind, content, err)
		}
	}
}

func TestDefaultList_NeverFillsInItsWebhook(t *testing.T) {
	w, site := freshWorld(t, "2026-12-22 12:00:00", `[]`)
	w.svc.prefs.Channel = ChannelDiscord
	site.body = withWebhook
	w.use(t, w.svc.UseDefaultList)
	w.wantDiscord(t, Discord{})
	w.wantDestination(t, Discord{})
}

func TestResume_AdoptsTheListOfThePreviousVersion(t *testing.T) {
	tests := []struct {
		name   string
		before Prefs
		noFile bool
		want   Prefs
	}{
		{
			"the default list", Prefs{Preset: true, FileName: "preset.json", ChosenOn: "2026-12-20"}, false,
			Prefs{List: ListDefault, UpdatedAt: "2026-12-20"},
		},
		{
			"an own file", Prefs{FileName: "my.json", ChosenOn: "2026-12-18"}, false,
			Prefs{List: ListCustom, FileName: "my.json", ChosenOn: "2026-12-18"},
		},
		{
			"an own file whose copy is gone", Prefs{FileName: "my.json"}, true,
			Prefs{List: ListCustom, FileName: "my.json"},
		},
		{"never set up", Prefs{}, true, Prefs{}},
		{"not wanted", Prefs{CardHidden: true}, true, Prefs{CardHidden: true}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			w := newWorld(t, "2026-12-22 12:00:00", `[]`)
			site := newSite(w)
			site.err = errOffline
			w.list(t, withWebhook)
			if tc.noFile {
				if err := os.Remove(w.svc.snapshot()); err != nil {
					t.Fatal(err)
				}
			}
			w.svc.prefs, w.store.prefs = tc.before, tc.before
			w.svc.resume()
			if !reflect.DeepEqual(w.store.prefs, tc.want) {
				t.Fatalf("saved prefs = %+v, want %+v", w.store.prefs, tc.want)
			}
			wantDownloads := 0
			if tc.before.Preset {
				wantDownloads = 1
			}
			if site.downloads != wantDownloads || w.svc.hasFile() == tc.noFile {
				t.Fatalf("%d downloads, file = %v", site.downloads, w.svc.hasFile())
			}
		})
	}
}

func TestResume_FinishesASwitchCutShort(t *testing.T) {
	w, _ := freshWorld(t, "2026-12-22 12:00:00", `[]`)
	w.choose(t, plainList)
	w.use(t, w.svc.UseDefaultList)
	w.store.prefs.List = ListCustom
	w.restart()
	w.wantList(t, ListCustom, "a")
}
