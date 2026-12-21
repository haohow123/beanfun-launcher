package alertsound

import (
	"errors"
	"fmt"
	"io/fs"
	"path/filepath"
	"strings"

	"github.com/haohow123/beanfun-launcher/internal/localpath"
)

// alias selects SND_ALIAS instead of SND_FILENAME.
var playFn func(target string, alias bool) error

var mediaDirFn func() (string, error)

var errSoundFileMissing = errors.New("sound file not found")

// Play resolves s to a PlaySoundW target and plays it.
func Play(s Sound) error {
	target, alias, err := resolve(s)
	if err != nil || target == "" {
		return err
	}
	return playFn(target, alias)
}

func resolve(s Sound) (target string, alias bool, err error) {
	switch s.Kind {
	case KindNone:
		return "", false, nil
	case KindDefault:
		return "SystemDefault", true, nil
	case KindBuiltin:
		// Reject a tampered settings file pointing a built-in outside Media.
		if s.Name == "" || filepath.Base(s.Name) != s.Name || strings.ContainsAny(s.Name, `\/`) {
			return "", false, fmt.Errorf("invalid built-in sound name %q", s.Name)
		}
		dir, err := mediaDirFn()
		if err != nil {
			return "", false, err
		}
		return filepath.Join(dir, s.Name), false, nil
	case KindCustom:
		if err := localpath.Check(s.Path); err != nil {
			return "", false, err
		}
		if err := localpath.RejectLink(s.Path); err != nil {
			if errors.Is(err, fs.ErrNotExist) {
				return "", false, fmt.Errorf("%w: %w", errSoundFileMissing, err)
			}
			return "", false, err
		}
		return s.Path, false, nil
	}
	return "", false, fmt.Errorf("unknown sound kind %q", s.Kind)
}
