package alertsound

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/haohow123/beanfun-launcher/internal/localpath"
)

type call struct {
	target string
	alias  bool
}

func withFakePlayer(t *testing.T, dir string) *[]call {
	t.Helper()
	origPlay := playFn
	origMediaDir := mediaDirFn

	calls := &[]call{}
	playFn = func(target string, alias bool) error {
		*calls = append(*calls, call{target: target, alias: alias})
		return nil
	}
	mediaDirFn = func() (string, error) { return dir, nil }

	t.Cleanup(func() {
		playFn = origPlay
		mediaDirFn = origMediaDir
	})
	return calls
}

func TestPlay(t *testing.T) {
	const dir = "/media/dir"
	withFakeLstat(t, func(string) (os.FileInfo, error) { return fakeFileInfo{}, nil })
	customPath := filepath.Join(t.TempDir(), "ding.wav")

	tests := []struct {
		name    string
		sound   Sound
		want    *call
		wantErr bool
	}{
		{name: "none", sound: Sound{Kind: KindNone}, want: nil},
		{name: "default", sound: Sound{Kind: KindDefault}, want: &call{target: "SystemDefault", alias: true}},
		{name: "builtin", sound: Sound{Kind: KindBuiltin, Name: "Alarm01.wav"}, want: &call{target: filepath.Join(dir, "Alarm01.wav"), alias: false}},
		{name: "builtin path traversal", sound: Sound{Kind: KindBuiltin, Name: "../x.wav"}, wantErr: true},
		{name: "builtin embedded separator", sound: Sound{Kind: KindBuiltin, Name: `a\b.wav`}, wantErr: true},
		{name: "builtin empty name", sound: Sound{Kind: KindBuiltin, Name: ""}, wantErr: true},
		{name: "custom", sound: Sound{Kind: KindCustom, Path: customPath}, want: &call{target: customPath, alias: false}},
		{name: "unknown kind", sound: Sound{Kind: "bogus"}, wantErr: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			calls := withFakePlayer(t, dir)

			err := Play(tt.sound)
			if tt.wantErr {
				if err == nil {
					t.Fatalf("Play() = nil, want error")
				}
				if len(*calls) != 0 {
					t.Fatalf("Play() called playFn %v, want no call", *calls)
				}
				return
			}
			if err != nil {
				t.Fatalf("Play() = %v, want nil", err)
			}
			if tt.want == nil {
				if len(*calls) != 0 {
					t.Fatalf("Play() called playFn %v, want no call", *calls)
				}
				return
			}
			if len(*calls) != 1 || (*calls)[0] != *tt.want {
				t.Fatalf("Play() calls = %v, want [%v]", *calls, *tt.want)
			}
		})
	}
}

func TestPlay_CustomUNC_WindowsRules(t *testing.T) {
	origCheck := localpath.CheckFn
	localpath.CheckFn = localpath.CheckWindowsPath
	t.Cleanup(func() { localpath.CheckFn = origCheck })
	withFakeRemoteDrive(t, false)

	calls := withFakePlayer(t, "/media/dir")
	err := Play(Sound{Kind: KindCustom, Path: `\\host\share\x.wav`})
	if !errors.Is(err, localpath.ErrNotLocal) {
		t.Fatalf("Play() = %v, want %v", err, localpath.ErrNotLocal)
	}
	if len(*calls) != 0 {
		t.Fatalf("Play() called playFn %v, want no call", *calls)
	}
}

func TestPlay_CustomSymlink_Rejected(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "real.wav")
	if err := os.WriteFile(target, []byte("RIFF"), 0o600); err != nil {
		t.Fatalf("WriteFile() = %v", err)
	}
	link := filepath.Join(dir, "link.wav")
	if err := os.Symlink(target, link); err != nil {
		t.Skipf("os.Symlink unsupported: %v", err)
	}
	calls := withFakePlayer(t, "/media/dir")

	err := Play(Sound{Kind: KindCustom, Path: link})
	if !errors.Is(err, localpath.ErrNotLocal) {
		t.Fatalf("Play() = %v, want %v", err, localpath.ErrNotLocal)
	}
	if len(*calls) != 0 {
		t.Fatalf("Play() called playFn %v, want no call", *calls)
	}
}

func TestPlay_CustomFileGone_SaysSoundFileNotFound(t *testing.T) {
	gone := filepath.Join(t.TempDir(), "gone.wav")
	calls := withFakePlayer(t, "/media/dir")

	err := Play(Sound{Kind: KindCustom, Path: gone})
	if !errors.Is(err, errSoundFileMissing) {
		t.Fatalf("Play() = %v, want %v", err, errSoundFileMissing)
	}
	if !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("Play() = %v, want it to keep the not-exist cause", err)
	}
	if !strings.HasPrefix(err.Error(), "sound file not found") {
		t.Fatalf("Play() text = %q, want it to start with the text the frontend matches", err)
	}
	if len(*calls) != 0 {
		t.Fatalf("Play() called playFn %v, want no call", *calls)
	}
}

func TestPlay_MediaDirError(t *testing.T) {
	origPlay := playFn
	origMediaDir := mediaDirFn
	t.Cleanup(func() {
		playFn = origPlay
		mediaDirFn = origMediaDir
	})

	wantErr := errors.New("no media dir")
	playFn = func(string, bool) error { t.Fatal("playFn should not be called"); return nil }
	mediaDirFn = func() (string, error) { return "", wantErr }

	if err := Play(Sound{Kind: KindBuiltin, Name: "x.wav"}); !errors.Is(err, wantErr) {
		t.Fatalf("Play() = %v, want %v", err, wantErr)
	}
}
