package api

import (
	"strings"
	"testing"
)

func TestBuildUnifiedDiff(t *testing.T) {
	t.Run("modified file", func(t *testing.T) {
		oldText := "line 1\nline 2\nline 3\n"
		newText := "line 1\nline 2 edited\nline 3\nline 4\n"
		patch, adds, dels := buildUnifiedDiff("notes.md", oldText, newText, false)
		if adds != 2 || dels != 1 {
			t.Fatalf("expected adds=2 dels=1, got adds=%d dels=%d", adds, dels)
		}
		if !strings.Contains(patch, "--- a/notes.md\n+++ b/notes.md\n") {
			t.Fatalf("missing unified diff header:\n%s", patch)
		}
		if !strings.Contains(patch, "-line 2\n+line 2 edited\n") {
			t.Fatalf("missing expected line change:\n%s", patch)
		}
	})

	t.Run("new file", func(t *testing.T) {
		patch, adds, dels := buildUnifiedDiff("new.md", "", "alpha\nbeta", true)
		if adds != 2 || dels != 0 {
			t.Fatalf("expected adds=2 dels=0, got adds=%d dels=%d", adds, dels)
		}
		if !strings.Contains(patch, "--- /dev/null\n+++ b/new.md\n@@ -0,0 +1,2 @@\n+alpha\n+beta\n") {
			t.Fatalf("unexpected new file diff:\n%s", patch)
		}
	})

	t.Run("identical file", func(t *testing.T) {
		patch, adds, dels := buildUnifiedDiff("same.md", "hello\n", "hello\n", false)
		if patch != "" || adds != 0 || dels != 0 {
			t.Fatalf("expected empty diff, got adds=%d dels=%d patch=%q", adds, dels, patch)
		}
	})
}

func TestIsPlaintextBackup(t *testing.T) {
	if !isPlaintextBackup([]byte("# Heading\nSome text")) {
		t.Fatal("expected markdown to be plaintext")
	}
	if isPlaintextBackup([]byte("tide:v2:abc123")) {
		t.Fatal("expected tide:v2 prefix to be treated as ciphertext")
	}
	if isPlaintextBackup([]byte(`{"ciphertext":"abc"}`)) {
		t.Fatal("expected ciphertext JSON to be treated as ciphertext")
	}
}
