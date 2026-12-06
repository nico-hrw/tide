package mail

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/nicoh/tide/internal/store"
)

type fakeImap struct {
	moved []string
	flags []string
	junk  string
}

func (f *fakeImap) Move(uid uint32, dest string) error {
	f.moved = append(f.moved, dest)
	return nil
}
func (f *fakeImap) SetFlags(uid uint32, read, star *bool) error {
	if read != nil {
		f.flags = append(f.flags, "read")
	}
	if star != nil {
		f.flags = append(f.flags, "star")
	}
	return nil
}
func (f *fakeImap) ResolveFolder(kind string) (string, error) {
	if kind == "junk" && f.junk != "" {
		return f.junk, nil
	}
	return "", context.DeadlineExceeded
}

func mustJSON(t *testing.T, v any) json.RawMessage {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func TestProcessNewMailRules(t *testing.T) {
	ctx := context.Background()
	s, err := store.NewSQLiteStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.Close() })
	const userID = "user-rules"
	if _, err := s.DB.Exec(`INSERT INTO users (id, encrypted_vault, encrypted_pepper, public_key, username, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
		userID, []byte("v"), []byte("p"), "k", "ruler", time.Now().UTC()); err != nil {
		t.Fatal(err)
	}
	pub := &fakePublisher{}
	SetActivityPublisher(pub)
	t.Cleanup(func() { SetActivityPublisher(nil) })

	acc := &store.MailAccount{ID: "acc-1", UserID: userID, Label: "Uni", Email: "me@uni.edu", Color: "#3B82F6",
		IMAPHost: "imap.uni.edu", IMAPPort: 993, IMAPTls: true, IMAPUsername: "me", EncryptedPassword: "x", SyncEnabled: true}
	other := &store.MailAccount{ID: "acc-2", UserID: userID, Label: "Privat", Email: "me@x.de", Color: "#10B981",
		IMAPHost: "imap.x.de", IMAPPort: 993, IMAPTls: true, IMAPUsername: "me", EncryptedPassword: "x", SyncEnabled: true}
	for _, a := range []*store.MailAccount{acc, other} {
		if err := s.CreateMailAccount(ctx, a); err != nil {
			t.Fatal(err)
		}
	}

	addRule := func(r *store.MailRule) {
		t.Helper()
		r.UserID = userID
		r.Enabled = !(r.Name == "disabled")
		if r.Color == "" {
			r.Color = "#3B82F6"
		}
		if err := s.CreateMailRule(ctx, r); err != nil {
			t.Fatal(err)
		}
	}
	contains := func(field, v string) json.RawMessage {
		return mustJSON(t, Expr{Op: "match", Field: field, Match: "contains", Value: v})
	}
	addRule(&store.MailRule{ID: "r-spam", Name: "Spam weg", SortOrder: 0, Expression: contains("subject", "gewinn"),
		Actions: mustJSON(t, Actions{MoveToFolder: SpamFolder, ShowInFeed: true, Notify: true})})
	addRule(&store.MailRule{ID: "r-prof", Name: "Professoren", SortOrder: 1, Expression: mustJSON(t, Expr{Op: "and", Children: []Expr{
		{Op: "match", Field: "from", Match: "contains", Value: "schmidt"},
		{Op: "not", Children: []Expr{{Op: "match", Field: "subject", Match: "contains", Value: "newsletter"}}}}}),
		Actions: mustJSON(t, Actions{ShowInFeed: true, Notify: true, Highlight: &Highlight{Color: "#FACC15", Hours: 24}, Star: true})})
	addRule(&store.MailRule{ID: "r-off", Name: "disabled", SortOrder: 2, Expression: contains("subject", "hallo"),
		Actions: mustJSON(t, Actions{Notify: true})})
	addRule(&store.MailRule{ID: "r-other", Name: "nur Privat", SortOrder: 3, AccountIDs: []string{"acc-2"},
		Expression: contains("subject", "rechnung"), Actions: mustJSON(t, Actions{MarkRead: true})})

	now := time.Now().UTC()
	uid := uint32(0)
	mk := func(id, from, subject string) *store.MailMessage {
		uid++
		return &store.MailMessage{ID: id, UserID: userID, AccountID: "acc-1", AccountLabel: "Uni", Folder: "INBOX", UID: uid,
			Subject: subject, FromAddress: from, ReceivedAt: now.Add(-time.Hour), Snippet: "Vorschau"}
	}
	prof := mk("m-prof", "schmidt@uni.edu", "Klausurtermin")
	profNews := mk("m-news", "schmidt@uni.edu", "Newsletter der Fakultät")
	spam := mk("m-spam", "x@spam.example", "Ihr Gewinn wartet")
	disabled := mk("m-off", "a@b.c", "Hallo")
	privat := mk("m-rechnung", "shop@example.com", "Rechnung November")
	batch := []*store.MailMessage{prof, profNews, spam, disabled, privat}
	if err := s.UpsertMailMessages(ctx, batch); err != nil {
		t.Fatal(err)
	}

	acts := &fakeImap{junk: "Junk"}
	ProcessNewMail(ctx, s, acts, acc, batch)

	// Spam: moved to the junk folder, gone from the cache, no activity, no notification.
	if len(acts.moved) != 1 || acts.moved[0] != "Junk" {
		t.Fatalf("spam must be moved to the junk folder: %v", acts.moved)
	}
	if _, err := s.GetMailMessage(ctx, userID, "m-spam"); err == nil {
		t.Error("moved mail must be removed from the local cache")
	}
	if _, err := s.GetActivityByExternalID(ctx, userID, "mail", "m-spam"); err == nil {
		t.Error("spam must not appear in the feed")
	}

	// Professor mail: activity with the rule name as tag, starred, highlighted, notified.
	a, err := s.GetActivityByExternalID(ctx, userID, "mail", "m-prof")
	if err != nil {
		t.Fatalf("rule with show_in_feed must create an activity: %v", err)
	}
	if len(a.Tags) != 1 || a.Tags[0] != "Professoren" || a.Importance != "high" {
		t.Errorf("activity: tags=%v importance=%s", a.Tags, a.Importance)
	}
	got, _ := s.GetMailMessage(ctx, userID, "m-prof")
	if !got.IsStarred {
		t.Error("star action not applied")
	}
	_ = s.AttachMailMarks(ctx, []*store.MailMessage{got})
	if !got.Highlighted || got.HighlightColor != "#FACC15" {
		t.Errorf("highlight not applied: %+v", got)
	}
	if len(pub.notifications) != 1 || pub.notifications[0].Title != "Neue Mail von schmidt@uni.edu" || pub.notifications[0].Link != "mail" {
		t.Errorf("notifications: %+v", pub.notifications)
	}

	// NOT clause keeps the newsletter out; the disabled rule and the other account's rule do nothing.
	for _, id := range []string{"m-news", "m-off", "m-rechnung"} {
		if _, err := s.GetActivityByExternalID(ctx, userID, "mail", id); err == nil {
			t.Errorf("%s must not be reported", id)
		}
	}
	if r, _ := s.GetMailMessage(ctx, userID, "m-rechnung"); r.IsRead {
		t.Error("a rule restricted to another mailbox must not apply")
	}
	if len(acts.flags) != 1 || acts.flags[0] != "star" {
		t.Errorf("remote flags: %v", acts.flags)
	}
}

func TestStopProcessingAndMissingJunkFolder(t *testing.T) {
	ctx := context.Background()
	s, err := store.NewSQLiteStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.Close() })
	const userID = "user-stop"
	_, _ = s.DB.Exec(`INSERT INTO users (id, encrypted_vault, encrypted_pepper, public_key, username, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
		userID, []byte("v"), []byte("p"), "k", "stopper", time.Now().UTC())
	acc := &store.MailAccount{ID: "acc-s", UserID: userID, Label: "L", Email: "a@b.c", IMAPHost: "h", IMAPPort: 993, IMAPTls: true, IMAPUsername: "u", EncryptedPassword: "x", SyncEnabled: true}
	_ = s.CreateMailAccount(ctx, acc)
	ex := mustJSON(t, Expr{Op: "match", Field: "subject", Match: "contains", Value: "x"})
	_ = s.CreateMailRule(ctx, &store.MailRule{ID: "a", UserID: userID, Name: "erste", Enabled: true, SortOrder: 0, Expression: ex,
		Actions: mustJSON(t, Actions{MarkRead: true}), StopProcessing: true})
	_ = s.CreateMailRule(ctx, &store.MailRule{ID: "b", UserID: userID, Name: "zweite", Enabled: true, SortOrder: 1, Expression: ex,
		Actions: mustJSON(t, Actions{MoveToFolder: SpamFolder})})
	m := &store.MailMessage{ID: "m1", UserID: userID, AccountID: acc.ID, Folder: "INBOX", UID: 1, Subject: "x", FromAddress: "a@b.c", ReceivedAt: time.Now().UTC()}
	_ = s.UpsertMailMessages(ctx, []*store.MailMessage{m})
	acts := &fakeImap{} // no junk folder
	ProcessNewMail(ctx, s, acts, acc, []*store.MailMessage{m})
	if len(acts.moved) != 0 {
		t.Error("stop_processing must keep later rules from running")
	}
	if got, _ := s.GetMailMessage(ctx, userID, "m1"); !got.IsRead {
		t.Error("first rule must apply")
	}

	// Without a junk folder a spam rule leaves the mail where it is.
	_ = s.DeleteMailRule(ctx, userID, "a")
	m2 := &store.MailMessage{ID: "m2", UserID: userID, AccountID: acc.ID, Folder: "INBOX", UID: 2, Subject: "x", FromAddress: "a@b.c", ReceivedAt: time.Now().UTC()}
	_ = s.UpsertMailMessages(ctx, []*store.MailMessage{m2})
	ProcessNewMail(ctx, s, acts, acc, []*store.MailMessage{m2})
	if _, err := s.GetMailMessage(ctx, userID, "m2"); err != nil {
		t.Error("mail must stay when no junk folder exists")
	}
}

// A rule with "Benachrichtigung" and "als gelesen markieren" must still notify: the rule's own mark_read
// must not count as "already read" when the notification decision is made.
func TestNotifyRuleWithMarkReadStillNotifies(t *testing.T) {
	ctx := context.Background()
	s, err := store.NewSQLiteStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.Close() })
	const userID = "user-notify"
	if _, err := s.DB.Exec(`INSERT INTO users (id, encrypted_vault, encrypted_pepper, public_key, username, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
		userID, []byte("v"), []byte("p"), "k", "notifier", time.Now().UTC()); err != nil {
		t.Fatal(err)
	}
	pub := &fakePublisher{}
	SetActivityPublisher(pub)
	t.Cleanup(func() { SetActivityPublisher(nil) })

	acc := &store.MailAccount{ID: "acc-n", UserID: userID, Label: "Uni", Email: "me@uni.edu", Color: "#3B82F6",
		IMAPHost: "imap.uni.edu", IMAPPort: 993, IMAPTls: true, IMAPUsername: "me", EncryptedPassword: "x", SyncEnabled: true}
	if err := s.CreateMailAccount(ctx, acc); err != nil {
		t.Fatal(err)
	}
	rule := &store.MailRule{ID: "r-n", UserID: userID, Name: "Chef", Enabled: true, Color: "#3B82F6", SortOrder: 0,
		Expression: mustJSON(t, Expr{Op: "match", Field: "from", Match: "contains", Value: "chef"}),
		Actions:    mustJSON(t, Actions{MarkRead: true, Notify: true})}
	if err := s.CreateMailRule(ctx, rule); err != nil {
		t.Fatal(err)
	}

	m := &store.MailMessage{ID: "m-n", UserID: userID, AccountID: acc.ID, AccountLabel: "Uni", Folder: "INBOX", UID: 1,
		Subject: "Bitte prüfen", FromAddress: "chef@uni.edu", FromName: "Chef", ReceivedAt: time.Now().UTC()}
	if err := s.UpsertMailMessages(ctx, []*store.MailMessage{m}); err != nil {
		t.Fatal(err)
	}
	ProcessNewMail(ctx, s, &fakeImap{}, acc, []*store.MailMessage{m})

	if len(pub.notifications) != 1 {
		t.Fatalf("a new unread mail matching a notify rule must notify even if the rule marks it read: %+v", pub.notifications)
	}
}
