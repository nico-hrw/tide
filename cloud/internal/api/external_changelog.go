package api

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
)

type changelogBackupSlot struct {
	SlotName  string    `json:"slot_name"`
	UpdatedAt time.Time `json:"updated_at"`
	Version   int       `json:"version"`
}

type changelogDiffStats struct {
	Additions int `json:"additions"`
	Deletions int `json:"deletions"`
	Changes   int `json:"changes"`
}

type changelogFileEntry struct {
	ID          string                `json:"id"`
	Title       string                `json:"title"`
	Safe        string                `json:"safe"`
	ParentID    *string               `json:"parent_id,omitempty"`
	UpdatedAt   time.Time             `json:"updated_at"`
	Version     int                   `json:"version"`
	Encrypted   bool                  `json:"encrypted"`
	Status      string                `json:"status"`
	BackupSlot  string                `json:"backup_slot,omitempty"`
	Stats       *changelogDiffStats   `json:"stats,omitempty"`
	Patch       string                `json:"patch,omitempty"`
	Backups     []changelogBackupSlot `json:"backups"`
	AIPayload   map[string]interface{} `json:"ai_encrypted_payload,omitempty"`
}

// GetChangelog returns a GitHub-like list of recently changed notes with unified diffs.
func (h *ExternalHandler) GetChangelog(w http.ResponseWriter, r *http.Request) {
	userID, ok := r.Context().Value("user_id").(string)
	if !ok || userID == "" {
		writeExternalError(w, http.StatusUnauthorized, "Unauthorized", "Authentication required")
		return
	}
	safes, folders := extractScopes(r)

	q := r.URL.Query()
	sinceStr := strings.TrimSpace(q.Get("since"))
	var since time.Time
	hasSince := true
	if sinceStr == "all" {
		hasSince = false
	} else if sinceStr == "" {
		since = time.Now().UTC().Add(-7 * 24 * time.Hour)
	} else if t, err := time.Parse(time.RFC3339, sinceStr); err == nil {
		since = t.UTC()
	} else if t, err := time.Parse("2006-01-02", sinceStr); err == nil {
		since = t.UTC()
	} else {
		writeExternalError(w, http.StatusBadRequest, "Bad Request", "Invalid 'since' timestamp (use RFC3339, YYYY-MM-DD, or 'all')")
		return
	}

	limit := 30
	if rawLimit := strings.TrimSpace(q.Get("limit")); rawLimit != "" {
		if n, err := strconv.Atoi(rawLimit); err == nil && n > 0 {
			if n > 100 {
				n = 100
			}
			limit = n
		}
	}

	workspaceFilter := strings.TrimSpace(q.Get("workspace"))
	if workspaceFilter == "" {
		workspaceFilter = strings.TrimSpace(q.Get("safe"))
	}
	if workspaceFilter == "Standard" {
		workspaceFilter = "main"
	}
	includeDiff := strings.TrimSpace(q.Get("include_diff")) != "false"

	allNotes, err := h.Store.ListNotesForExternalAPI(r.Context(), userID, "", 0)
	if err != nil {
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to list notes")
		return
	}

	entries := make([]changelogFileEntry, 0, limit)
	totalAdditions := 0
	totalDeletions := 0

	for _, n := range allNotes {
		if hasSince && n.UpdatedAt.Before(since) {
			continue
		}
		if workspaceFilter != "" && normSafeName(n.Safe) != normSafeName(workspaceFilter) {
			continue
		}
		if len(folders) > 0 || (len(safes) > 0 && n.Safe == "") {
			f, err := h.Store.GetAccessibleFile(r.Context(), n.ID, userID)
			if err != nil || !h.fileMatchesScopeForUser(r.Context(), f, userID, safes, folders) {
				continue
			}
		} else if len(safes) > 0 && !safeInList(n.Safe, safes) {
			continue
		}
		entry, err := h.buildChangelogEntry(r, userID, n.ID, n.Title, n.Safe, n.ParentID, n.UpdatedAt, n.Version, n.Encrypted, "", includeDiff)
		if err != nil {
			continue
		}
		if entry.Stats != nil {
			totalAdditions += entry.Stats.Additions
			totalDeletions += entry.Stats.Deletions
		}
		entries = append(entries, entry)
		if len(entries) >= limit {
			break
		}
	}

	resp := map[string]interface{}{
		"summary": map[string]interface{}{
			"total_files": len(entries),
			"additions":   totalAdditions,
			"deletions":   totalDeletions,
		},
		"files": entries,
	}
	if hasSince {
		resp["since"] = since.Format(time.RFC3339)
	}
	writeExternalJSON(w, http.StatusOK, resp)
}

// GetNoteChangelog returns a GitHub-like unified diff for a single note against a backup slot.
func (h *ExternalHandler) GetNoteChangelog(w http.ResponseWriter, r *http.Request) {
	file, userID, _, _, ok := h.loadScopedNote(w, r, false)
	if !ok {
		return
	}
	metaMap, isUnencrypted := parseNoteMeta(file)
	title := extractNoteTitle(file, metaMap)
	safe := extractNoteSafe(metaMap)
	slot := strings.TrimSpace(r.URL.Query().Get("slot"))
	if slot == "" {
		slot = strings.TrimSpace(chi.URLParam(r, "slot"))
	}

	entry, err := h.buildChangelogEntry(r, userID, file.ID, title, safe, file.ParentID, file.UpdatedAt, file.Version, !isUnencrypted, slot, true)
	if err != nil {
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to build note changelog")
		return
	}
	writeExternalJSON(w, http.StatusOK, entry)
}

func (h *ExternalHandler) buildChangelogEntry(
	r *http.Request,
	userID, fileID, title, safe string,
	parentID *string,
	updatedAt time.Time,
	version int,
	encrypted bool,
	requestedSlot string,
	includeDiff bool,
) (changelogFileEntry, error) {
	ctx := r.Context()
	rawBackups, err := h.Store.GetFileBackups(ctx, fileID)
	if err != nil {
		return changelogFileEntry{}, err
	}

	slots := make([]changelogBackupSlot, 0, len(rawBackups))
	for _, b := range rawBackups {
		slots = append(slots, changelogBackupSlot{
			SlotName:  b.SlotName,
			UpdatedAt: b.UpdatedAt,
			Version:   b.Version,
		})
	}

	status := "added"
	if len(slots) > 0 {
		status = "modified"
	}

	entry := changelogFileEntry{
		ID:        fileID,
		Title:     title,
		Safe:      safe,
		ParentID:  parentID,
		UpdatedAt: updatedAt,
		Version:   version,
		Encrypted: encrypted,
		Status:    status,
		Backups:   slots,
	}

	if !includeDiff {
		return entry, nil
	}

	file, err := h.Store.GetAccessibleFile(ctx, fileID, userID)
	if err != nil {
		return entry, nil
	}

	if encrypted {
		metaMap, _ := parseNoteMeta(file)
		entry.AIPayload = h.extractNoteAIPayload(ctx, file, metaMap)
		return entry, nil
	}

	currentText := h.getNoteContent(ctx, file)
	var oldText string
	var chosenSlot string

	if len(slots) > 0 {
		chosenSlot = requestedSlot
		if chosenSlot == "" {
			chosenSlot = slots[0].SlotName
		}
		if backup, err := h.Store.GetFileBackup(ctx, fileID, chosenSlot); err == nil && backup != nil {
			if isPlaintextBackup(backup.EncryptedBlob) {
				oldText = string(backup.EncryptedBlob)
				entry.BackupSlot = backup.SlotName
			} else {
				chosenSlot = ""
			}
		}
	}

	if chosenSlot == "" && len(slots) > 0 {
		// Fallback to "1 week" full snapshot if the newest slot wasn't plain text (e.g. delta patch).
		if backup, err := h.Store.GetFileBackup(ctx, fileID, "1 week"); err == nil && backup != nil && isPlaintextBackup(backup.EncryptedBlob) {
			oldText = string(backup.EncryptedBlob)
			entry.BackupSlot = backup.SlotName
			chosenSlot = backup.SlotName
		}
	}

	isNew := chosenSlot == ""
	patch, adds, dels := buildUnifiedDiff(title, oldText, currentText, isNew)
	entry.Patch = patch
	entry.Stats = &changelogDiffStats{
		Additions: adds,
		Deletions: dels,
		Changes:   adds + dels,
	}
	return entry, nil
}

func isPlaintextBackup(blob []byte) bool {
	if len(blob) == 0 {
		return true
	}
	if !utf8.Valid(blob) {
		return false
	}
	s := string(blob)
	if strings.HasPrefix(s, "tide:v1:") || strings.HasPrefix(s, "tide:v2:") ||
		strings.Contains(s, `"ciphertext"`) || strings.Contains(s, `"cipherText"`) {
		return false
	}
	return true
}

func extractNoteSafe(metaMap map[string]interface{}) string {
	if s, ok := metaMap["safe"].(string); ok && s != "" && s != "Standard" {
		return s
	}
	return "main"
}

func splitLines(s string) []string {
	s = strings.ReplaceAll(s, "\r\n", "\n")
	if s == "" {
		return nil
	}
	return strings.Split(s, "\n")
}

type diffOp struct {
	kind byte // ' ', '-', '+'
	line string
}

// buildUnifiedDiff computes a GitHub-style unified diff between oldText and newText.
func buildUnifiedDiff(title, oldText, newText string, isNew bool) (string, int, int) {
	oldLines := splitLines(oldText)
	newLines := splitLines(newText)

	if isNew {
		var sb strings.Builder
		sb.WriteString("--- /dev/null\n")
		sb.WriteString(fmt.Sprintf("+++ b/%s\n", title))
		if len(newLines) > 0 {
			sb.WriteString(fmt.Sprintf("@@ -0,0 +1,%d @@\n", len(newLines)))
			for _, l := range newLines {
				sb.WriteString("+" + l + "\n")
			}
		}
		return sb.String(), len(newLines), 0
	}

	const maxLines = 1500
	if len(oldLines) > maxLines || len(newLines) > maxLines {
		return fmt.Sprintf("--- a/%s\n+++ b/%s\n@@ -1,%d +1,%d @@\n... diff omitted (file exceeds %d lines) ...\n",
			title, title, len(oldLines), len(newLines), maxLines), len(newLines), len(oldLines)
	}

	m, n := len(oldLines), len(newLines)
	dp := make([][]int, m+1)
	for i := range dp {
		dp[i] = make([]int, n+1)
	}
	for i := m - 1; i >= 0; i-- {
		for j := n - 1; j >= 0; j-- {
			if oldLines[i] == newLines[j] {
				dp[i][j] = dp[i+1][j+1] + 1
			} else if dp[i+1][j] >= dp[i][j+1] {
				dp[i][j] = dp[i+1][j]
			} else {
				dp[i][j] = dp[i][j+1]
			}
		}
	}

	ops := make([]diffOp, 0, m+n)
	i, j := 0, 0
	adds, dels := 0, 0
	for i < m && j < n {
		if oldLines[i] == newLines[j] {
			ops = append(ops, diffOp{' ', oldLines[i]})
			i++
			j++
		} else if dp[i+1][j] >= dp[i][j+1] {
			ops = append(ops, diffOp{'-', oldLines[i]})
			dels++
			i++
		} else {
			ops = append(ops, diffOp{'+', newLines[j]})
			adds++
			j++
		}
	}
	for i < m {
		ops = append(ops, diffOp{'-', oldLines[i]})
		dels++
		i++
	}
	for j < n {
		ops = append(ops, diffOp{'+', newLines[j]})
		adds++
		j++
	}

	if adds == 0 && dels == 0 {
		return "", 0, 0
	}

	const ctxLines = 3
	var sb strings.Builder
	sb.WriteString(fmt.Sprintf("--- a/%s\n", title))
	sb.WriteString(fmt.Sprintf("+++ b/%s\n", title))

	// Group changed ops into hunks with ctxLines of surrounding context.
	idx := 0
	oldPos, newPos := 1, 1
	for idx < len(ops) {
		if ops[idx].kind == ' ' {
			oldPos++
			newPos++
			idx++
			continue
		}
		hunkStart := idx - ctxLines
		if hunkStart < 0 {
			hunkStart = 0
		}
		hunkOldStart := oldPos
		hunkNewStart := newPos
		for k := idx - 1; k >= hunkStart; k-- {
			if ops[k].kind != '+' {
				hunkOldStart--
			}
			if ops[k].kind != '-' {
				hunkNewStart--
			}
		}

		hunkEnd := idx
		lastChange := idx
		for hunkEnd < len(ops) {
			if ops[hunkEnd].kind != ' ' {
				lastChange = hunkEnd
			} else if hunkEnd-lastChange > ctxLines*2 {
				break
			}
			hunkEnd++
		}
		if hunkEnd > lastChange+ctxLines+1 {
			hunkEnd = lastChange + ctxLines + 1
		}
		if hunkEnd > len(ops) {
			hunkEnd = len(ops)
		}

		hunkOldCount, hunkNewCount := 0, 0
		for k := hunkStart; k < hunkEnd; k++ {
			if ops[k].kind != '+' {
				hunkOldCount++
			}
			if ops[k].kind != '-' {
				hunkNewCount++
			}
		}

		sb.WriteString(fmt.Sprintf("@@ -%d,%d +%d,%d @@\n", hunkOldStart, hunkOldCount, hunkNewStart, hunkNewCount))
		for k := hunkStart; k < hunkEnd; k++ {
			sb.WriteByte(ops[k].kind)
			sb.WriteString(ops[k].line)
			sb.WriteByte('\n')
		}

		for k := idx; k < hunkEnd; k++ {
			if ops[k].kind != '+' {
				oldPos++
			}
			if ops[k].kind != '-' {
				newPos++
			}
		}
		idx = hunkEnd
	}

	return sb.String(), adds, dels
}
