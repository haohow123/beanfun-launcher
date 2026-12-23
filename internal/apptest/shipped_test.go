package apptest

import (
	"os"
	"os/exec"
	"strings"
	"testing"
)

func TestShippedBuildHasNoFakeServer(t *testing.T) {
	t.Parallel()
	for _, tags := range []string{"", "production"} {
		cmd := exec.Command("go", "list", "-deps", "-tags", tags, "../..")
		cmd.Env = append(os.Environ(), "GOOS=windows", "CGO_ENABLED=0")
		out, err := cmd.Output()
		if err != nil {
			t.Fatalf("go list -tags %q: %v", tags, err)
		}
		if !strings.Contains(string(out), "/internal/beanfun\n") {
			t.Fatalf("go list -tags %q did not list the launcher's packages", tags)
		}
		if strings.Contains(string(out), "/internal/apptest") {
			t.Errorf("a build with tags %q contains the fake server", tags)
		}
	}
}

func TestReleaseNeverUsesTheTestTag(t *testing.T) {
	t.Parallel()
	for _, path := range []string{"../../.github/workflows/release.yml", "../../Taskfile.yml", "../../build/Taskfile.yml", "../../build/windows/Taskfile.yml"} {
		content, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(string(content), "apptest") {
			t.Errorf("%s mentions the apptest build tag", path)
		}
	}
}
