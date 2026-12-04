package mail

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/nicoh/tide/internal/store"
)

type fakeNotes struct {
	notes []MailNote
	fail  bool
}

func (f *fakeNotes) CreateMailNote(_ context.Context, _ string, n MailNote) (string, error) {
	if f.fail {
		return "", errors.New("folder gone")
	}
	f.notes = append(f.notes, n)
	return "note-" + n.MessageID, nil
}

func setupRuleStore(t *testing.T, user string) (*store.SQLiteStore, *store.MailAccount) {
	t.Helper()
	s, err := store.NewSQLiteStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.Close() })
	if _, err := s.DB.Exec(`INSERT INTO users (id, encrypted_vault, encrypted_pepper, public_key, username, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
		user, []byte("v"), []byte("p"), "k", user, time.Now().UTC()); err != nil {
		t.Fatal(err)
	}
	acc := &store.MailAccount{ID: "acc-" + user, UserID: user, Label: "Uni", Email: "me@uni.edu", IMAPHost: "h", IMAPPort: 993, IMAPTls: true,
		IMAPUsername: "u", EncryptedPassword: "x", SyncEnabled: true}
	if err := s.CreateMailAccount(context.Background(), acc); err != nil {
		t.Fatal(err)
	}
	return s, acc
}

func TestRuleFilesMailIntoNotes(t *testing.T) {
	ctx := context.Background()
	s, acc := setupRuleStore(t, "u-notes")
	pub := &fakePublisher{}
	SetActivityPublisher(pub)
	notes := &fakeNotes{}
	SetNoteWriter(notes)
	t.Cleanup(func() { SetActivityPublisher(nil); SetNoteWriter(nil) })

	_ = s.CreateMailRule(ctx, &store.MailRule{ID: "r-notes", UserID: "u-notes", Name: "Uni-Mails ablegen", Enabled: true,
		Expression: mustJSON(t, Expr{Op: "match", Field: "from", Match: "contains", Value: "schmidt"}),
		Actions:    mustJSON(t, Actions{SaveToNotes: &NoteTarget{Safe: "Uni", FolderID: "folder-1"}, ShowInFeed: true, Notify: true})})

	m := &store.MailMessage{ID: "m1", UserID: "u-notes", AccountID: acc.ID, AccountLabel: "Uni", Folder: "INBOX", UID: 1, Subject: "Klausurtermin",
		FromName: "Prof. Schmidt", FromAddress: "schmidt@uni.edu", Snippet: "Die Klausur findet am 14. Januar statt.", ReceivedAt: time.Date(2026, 12, 3, 9, 30, 0, 0, time.UTC)}
	_ = s.UpsertMailMessages(ctx, []*store.MailMessage{m})

	ProcessNewMail(ctx, s, offlineActions{}, acc, []*store.MailMessage{m})

	if len(notes.notes) != 1 {
		t.Fatalf("one note expected, got %d", len(notes.notes))
	}
	n := notes.notes[0]
	if n.Title != "Klausurtermin" || n.Safe != "Uni" || n.FolderID != "folder-1" || n.MessageID != "m1" {
		t.Errorf("note: %+v", n)
	}
	for _, want := range []string{"**Von:** Prof. Schmidt <schmidt@uni.edu>", "03.12.2026 09:30", "**Postfach:** Uni", "> Die Klausur findet am 14. Januar statt.", "[In Mail öffnen](tide://mail/m1)"} {
		if !strings.Contains(n.Content, want) {
			t.Errorf("content lacks %q:\n%s", want, n.Content)
		}
	}
	// The note stands for the mail: no separate card in the feed, even though the rule says show_in_feed.
	if _, err := s.GetActivityByExternalID(ctx, "u-notes", "mail", "m1"); err == nil {
		t.Error("a mail filed into a notes folder must not get its own feed card")
	}
	// Running again (e.g. a manual run) does not file it twice.
	ProcessNewMail(ctx, s, offlineActions{}, acc, []*store.MailMessage{m})
	if len(notes.notes) != 1 {
		t.Errorf("filed twice: %d", len(notes.notes))
	}

	// A failing writer (folder deleted) leaves the mail in the feed.
	notes.fail = true
	m2 := &store.MailMessage{ID: "m2", UserID: "u-notes", AccountID: acc.ID, Folder: "INBOX", UID: 2, Subject: "Zweite", FromAddress: "schmidt@uni.edu", ReceivedAt: time.Now().UTC()}
	_ = s.UpsertMailMessages(ctx, []*store.MailMessage{m2})
	ProcessNewMail(ctx, s, offlineActions{}, acc, []*store.MailMessage{m2})
	if _, err := s.GetActivityByExternalID(ctx, "u-notes", "mail", "m2"); err != nil {
		t.Error("if filing fails the mail should still be reported to the feed")
	}
}

func TestApplyRuleManually(t *testing.T) {
	ctx := context.Background()
	s, acc := setupRuleStore(t, "u-apply")
	pub := &fakePublisher{}
	SetActivityPublisher(pub)
	t.Cleanup(func() { SetActivityPublisher(nil) })
	fixed := time.Date(2026, 12, 3, 12, 0, 0, 0, time.UTC)
	nowFunc = func() time.Time { return fixed }
	t.Cleanup(func() { nowFunc = func() time.Time { return time.Now().UTC() } })

	mk := func(id string, uid uint32, subject string, ago time.Duration) *store.MailMessage {
		return &store.MailMessage{ID: id, UserID: "u-apply", AccountID: acc.ID, Folder: "INBOX", UID: uid, Subject: subject, FromAddress: "a@b.c", ReceivedAt: fixed.Add(-ago)}
	}
	day := 24 * time.Hour
	recent := mk("m-recent", 1, "Klausur neu", 2*day)
	old := mk("m-old", 2, "Klausur alt", 40*day)
	other := mk("m-other", 3, "Hallo", 1*day)
	_ = s.UpsertMailMessages(ctx, []*store.MailMessage{recent, old, other})

	// Time span: only mails of the last 7 days that mention "klausur".
	rule := &store.MailRule{ID: "r1", UserID: "u-apply", Name: "Neue Klausurmails", Enabled: true,
		Expression: mustJSON(t, Expr{Op: "and", Children: []Expr{
			{Op: "match", Field: "subject", Match: "contains", Value: "klausur"},
			{Op: "match", Field: "received", Match: "within_days", Value: "7"}}}),
		Actions: mustJSON(t, Actions{Highlight: &Highlight{Color: "#FACC15", Hours: 24}, ShowInFeed: true, Notify: true})}
	_ = s.CreateMailRule(ctx, rule)

	res, err := ApplyRule(ctx, s, nil, acc, rule, "", "", 0)
	if err != nil {
		t.Fatal(err)
	}
	if res.Checked != 3 || res.Matched != 1 || res.Applied != 1 {
		t.Fatalf("result: %+v", res)
	}
	got, _ := s.GetMailMessage(ctx, "u-apply", "m-recent")
	_ = s.AttachMailMarks(ctx, []*store.MailMessage{got})
	if !got.Highlighted {
		t.Error("highlight not applied to the matching mail")
	}
	if g, _ := s.GetMailMessage(ctx, "u-apply", "m-old"); g != nil {
		_ = s.AttachMailMarks(ctx, []*store.MailMessage{g})
		if g.Highlighted {
			t.Error("old mail must not match the time span")
		}
	}
	if len(pub.notifications) != 0 {
		t.Error("a manual run must not notify")
	}

	// One mail only (the open one), also on a mail that is not part of a folder listing.
	res, err = ApplyRule(ctx, s, nil, acc, rule, "", "m-old", 0)
	if err != nil || res.Checked != 1 || res.Matched != 0 {
		t.Errorf("single mail: %+v %v", res, err)
	}

	// Only the newest N mails are looked at; absurd values are capped.
	if res, err = ApplyRule(ctx, s, nil, acc, rule, "", "", 2); err != nil || res.Checked != 2 {
		t.Errorf("limit 2: %+v %v", res, err)
	}
	if res, _ = ApplyRule(ctx, s, nil, acc, rule, "", "", 1_000_000); res.Checked != 3 {
		t.Errorf("huge limit should be capped, still all 3 here: %+v", res)
	}

	// A rule for another mailbox is refused.
	rule.AccountIDs = []string{"somewhere-else"}
	if _, err := ApplyRule(ctx, s, nil, acc, rule, "", "", 0); !errors.Is(err, ErrRuleNotForAccount) {
		t.Errorf("want ErrRuleNotForAccount, got %v", err)
	}
}
