package mail

import (
	"context"
	"fmt"
	"log"
	"strings"

	"github.com/nicoh/tide/internal/store"
)

// A rule can file a mail into a notes folder. The entry is an ordinary (unencrypted) note whose text names the
// sender and date, quotes the preview and links back to the mail with tide://mail/<id>. Because it is a note,
// it can be mentioned and linked from other notes like any other. The mail's content is already stored in
// plain text on the server (it is cached for the mail view), so the entry adds no new exposure.

// MailNote is what the note writer creates.
type MailNote struct {
	Title     string
	Content   string
	Safe      string
	FolderID  string
	MessageID string
	AccountID string
}

// NoteWriter creates the note (implemented in the API package, which owns note storage).
type NoteWriter interface {
	CreateMailNote(ctx context.Context, userID string, n MailNote) (noteID string, err error)
}

var noteWriter NoteWriter

// SetNoteWriter registers the note writer; without one the action is skipped.
func SetNoteWriter(w NoteWriter) { noteWriter = w }

// NoteMarkdown is the text of a mail entry.
func NoteMarkdown(m *store.MailMessage) string {
	sender := strings.TrimSpace(m.FromName)
	if sender == "" {
		sender = m.FromAddress
	} else if m.FromAddress != "" {
		sender += " <" + m.FromAddress + ">"
	}
	var b strings.Builder
	fmt.Fprintf(&b, "**Von:** %s  \n", sender)
	fmt.Fprintf(&b, "**Datum:** %s", m.ReceivedAt.UTC().Format("02.01.2006 15:04"))
	if m.AccountLabel != "" {
		fmt.Fprintf(&b, " · **Postfach:** %s", m.AccountLabel)
	}
	// Header, separator, quoted preview and link are separate blocks, so they do not run into each other.
	b.WriteString("\n\n---\n\n")
	if snip := strings.TrimSpace(m.Snippet); snip != "" {
		b.WriteString("> " + strings.ReplaceAll(truncateRunes(snip, 600), "\n", " ") + "\n\n")
	}
	fmt.Fprintf(&b, "[In Mail öffnen](tide://mail/%s)\n", m.ID)
	return b.String()
}

// fileToNotes files a mail into the folder of a rule and returns the note id ("" when nothing was created).
func fileToNotes(ctx context.Context, s *store.SQLiteStore, ruleID string, target *NoteTarget, m *store.MailMessage) string {
	if noteWriter == nil || target == nil {
		return ""
	}
	if exists, err := s.MailNoteLinkExists(ctx, m.ID, ruleID); err != nil || exists {
		return ""
	}
	title := strings.TrimSpace(m.Subject)
	if title == "" {
		title = "(Kein Betreff)"
	}
	id, err := noteWriter.CreateMailNote(ctx, m.UserID, MailNote{
		Title: truncateRunes(title, 200), Content: NoteMarkdown(m), Safe: target.Safe, FolderID: target.FolderID,
		MessageID: m.ID, AccountID: m.AccountID,
	})
	if err != nil {
		log.Printf("[MailRules] filing %s into notes failed: %v", m.ID, err)
		return ""
	}
	_ = s.AddMailNoteLink(ctx, m.ID, ruleID, id)
	return id
}
