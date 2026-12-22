package reminders

import (
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

func TestFailureWordingMatchesTheModule(t *testing.T) {
	out, err := exec.CommandContext(t.Context(), "go", "list", "-m", "-f", "{{.Dir}}", "github.com/haohow123/windows-discord-reminders").Output()
	if err != nil {
		t.Fatalf("go list: %v", err)
	}
	readme, err := os.ReadFile(filepath.Join(strings.TrimSpace(string(out)), "README.md"))
	if err != nil {
		t.Fatal(err)
	}
	source, err := os.ReadFile("../../frontend/src/lib/reminders.ts")
	if err != nil {
		t.Fatal(err)
	}
	_, table, found := strings.Cut(string(readme), "| `reason` |")
	if !found {
		t.Fatal("the module README has no reason table")
	}
	table, _, _ = strings.Cut(table, "\n\n")
	rows := regexp.MustCompile("(?m)^\\| `(\\w+)` \\| [^|]* \\| ([^|]+) \\|").FindAllStringSubmatch(table, -1)
	if len(rows) < 5 {
		t.Fatalf("found %d reasons in the module README", len(rows))
	}
	for _, row := range rows {
		want := regexp.MustCompile(regexp.QuoteMeta(row[1]) + `:\s*"` + regexp.QuoteMeta(row[2]) + `"`)
		if !want.Match(source) {
			t.Errorf("frontend/src/lib/reminders.ts does not say %q for %q", row[2], row[1])
		}
	}
}
