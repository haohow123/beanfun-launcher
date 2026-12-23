package launcher

import (
	"context"
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/haohow123/beanfun-launcher/internal/beanfun"
	"github.com/haohow123/beanfun-launcher/internal/bgtask"
)

type fakeSpawn struct {
	called   bool
	lastPath string
	lastArgs []string
	err      error
}

func (f *fakeSpawn) spawn(_ context.Context, path string, args []string) error {
	f.called = true
	f.lastPath = path
	f.lastArgs = append(f.lastArgs[:0], args...)
	return f.err
}

func withFakeSpawn(t *testing.T) *fakeSpawn {
	t.Helper()
	orig := spawnFn
	fake := &fakeSpawn{}
	spawnFn = fake.spawn
	t.Cleanup(func() { spawnFn = orig })
	return fake
}

func withEnv(t *testing.T, key, value string) {
	t.Helper()
	orig, hadOrig := os.LookupEnv(key)
	if value == "" {
		_ = os.Unsetenv(key)
	} else {
		_ = os.Setenv(key, value)
	}
	t.Cleanup(func() {
		if hadOrig {
			_ = os.Setenv(key, orig)
		} else {
			_ = os.Unsetenv(key)
		}
	})
}

func TestLauncherService_Launch_NoSession(t *testing.T) {
	withFakeSpawn(t)
	withEnv(t, gameExeEnvVar, "C:\\Game.exe")

	mgr := bgtask.New()
	login := beanfun.NewLoginService(mgr)
	svc := NewLauncherService(beanfun.NewSessionAccess(login), mgr, nil)

	_, err := svc.Launch("1", beanfun.Account{SID: "s", SSN: "1", SName: "n"})
	var le *beanfun.LoginError
	if !errors.As(err, &le) || le.Kind != beanfun.KindLoginRequired {
		t.Errorf("got %v, want beanfun.KindLoginRequired", err)
	}
}

func TestLauncherService_Launch_GameExeMissing_NoSessionStillTakesPrecedence(t *testing.T) {
	withFakeSpawn(t)
	withEnv(t, gameExeEnvVar, "")

	mgr := bgtask.New()
	login := beanfun.NewLoginService(mgr)
	svc := NewLauncherService(beanfun.NewSessionAccess(login), mgr, nil)

	_, err := svc.Launch("1", beanfun.Account{SID: "s", SSN: "1", SName: "n"})
	var le *beanfun.LoginError
	if !errors.As(err, &le) || le.Kind != beanfun.KindLoginRequired {
		t.Errorf("got %v, want beanfun.KindLoginRequired (check order: session before env var)", err)
	}
}

func TestLauncherService_SpawnGame_NoSession(t *testing.T) {
	withFakeSpawn(t)
	withEnv(t, gameExeEnvVar, "C:\\Game.exe")

	mgr := bgtask.New()
	login := beanfun.NewLoginService(mgr)
	svc := NewLauncherService(beanfun.NewSessionAccess(login), mgr, nil)

	err := svc.SpawnGame("1", beanfun.Account{SID: "s", SSN: "1", SName: "n"})
	var le *beanfun.LoginError
	if !errors.As(err, &le) || le.Kind != beanfun.KindLoginRequired {
		t.Errorf("got %v, want beanfun.KindLoginRequired", err)
	}
}

func TestLauncherService_SpawnGame_GameExeMissing_NoSessionStillTakesPrecedence(t *testing.T) {
	withFakeSpawn(t)
	withEnv(t, gameExeEnvVar, "")

	mgr := bgtask.New()
	login := beanfun.NewLoginService(mgr)
	svc := NewLauncherService(beanfun.NewSessionAccess(login), mgr, nil)

	err := svc.SpawnGame("1", beanfun.Account{SID: "s", SSN: "1", SName: "n"})
	var le *beanfun.LoginError
	if !errors.As(err, &le) || le.Kind != beanfun.KindLoginRequired {
		t.Errorf("got %v, want beanfun.KindLoginRequired (check order: session before env var)", err)
	}
}

func TestLauncherService_LaunchAccount_NoSession(t *testing.T) {
	withFakeSpawn(t)
	withEnv(t, gameExeEnvVar, "C:\\Game.exe")

	mgr := bgtask.New()
	login := beanfun.NewLoginService(mgr)
	svc := NewLauncherService(beanfun.NewSessionAccess(login), mgr, nil)

	_, err := svc.LaunchAccount("1", beanfun.Account{SID: "s", SSN: "1", SName: "n"})
	var le *beanfun.LoginError
	if !errors.As(err, &le) || le.Kind != beanfun.KindLoginRequired {
		t.Errorf("got %v, want beanfun.KindLoginRequired", err)
	}
}

func TestLauncherService_GetGameState_NoWindow(t *testing.T) {
	mgr := bgtask.New()
	login := beanfun.NewLoginService(mgr)
	svc := NewLauncherService(beanfun.NewSessionAccess(login), mgr, nil)

	state := svc.GetGameState()
	if state.Running {
		t.Errorf("GetGameState.Running = true without a game window, want false")
	}
	if state.Hwnd != 0 {
		t.Errorf("GetGameState.Hwnd = %d, want 0", state.Hwnd)
	}
}

func TestFrontendErrorNeedles(t *testing.T) {
	t.Parallel()
	const needle = "already running"
	if got := errGameAlreadyRunning.Error(); !strings.Contains(got, needle) {
		t.Errorf("%q does not contain %q — frontend/src/lib/errors.ts will stop matching", got, needle)
	}
}
