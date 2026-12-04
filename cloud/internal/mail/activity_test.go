package mail

import (
	"context"
	"testing"
	"time"

	"github.com/nicoh/tide/internal/db"
	"github.com/nicoh/tide/internal/store"
)

type fakePublisher struct {
	created, updated int
	deleted          []string
	notifications    []Notification
}

func (f *fakePublisher) PublishActivity(_ string, _ *db.Activity, created bool) {
	if created {
		f.created++
	} else {
		f.updated++
	}
}
func (f *fakePublisher) PublishActivityDeleted(_, id string) { f.deleted = append(f.deleted, id) }
func (f *fakePublisher) PublishNotification(_ string, n Notification) {
	f.notifications = append(f.notifications, n)
}

func TestMailActivities(t *testing.T) {
	ctx := context.Background()
	s, err := store.NewSQLiteStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.Close() })
	const userID = "user-mail-activity"
	if _, err := s.DB.Exec(`INSERT INTO users (id, encrypted_vault, encrypted_pepper, public_key, username, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
		userID, []byte("v"), []byte("p"), "k", "mailer", time.Now().UTC()); err != nil {
		t.Fatal(err)
	}
	pub := &fakePublisher{}
	SetActivityPublisher(pub)
	t.Cleanup(func() { SetActivityPublisher(nil) })

	acc := &store.MailAccount{ID: "acc-1", UserID: userID, Label: "Uni", Email: "me@uni.edu", Color: "#3B82F6",
		IMAPHost: "imap.uni.edu", IMAPPort: 993, IMAPTls: true, IMAPUsername: "me", EncryptedPassword: "x", SyncEnabled: true}
	if err := s.CreateMailAccount(ctx, acc); err != nil {
		t.Fatal(err)
	}
	if err := s.CreateMailFilter(ctx, &store.MailFilter{ID: "f-prof", UserID: userID, Name: "Professoren", Color: "#111",
		FromContains: "schmidt", ShowInFeed: true}); err != nil {
		t.Fatal(err)
	}
	if err := s.CreateMailFilter(ctx, &store.MailFilter{ID: "f-hidden", UserID: userID, Name: "Newsletter", Color: "#222",
		FromContains: "news", ShowInFeed: false}); err != nil {
		t.Fatal(err)
	}

	now := time.Now().UTC()
	nextUID := uint32(0)
	msg := func(id, from, subject string, ago time.Duration, extra func(*store.MailMessage)) *store.MailMessage {
		nextUID++
		m := &store.MailMessage{ID: id, UserID: userID, AccountID: acc.ID, Folder: "INBOX", UID: nextUID,
			Subject: subject, FromName: "", FromAddress: from, Snippet: "Vorschau…", ReceivedAt: now.Add(-ago)}
		if extra != nil {
			extra(m)
		}
		return m
	}
	match := msg("m1", "schmidt@uni.edu", "Klausurtermin", time.Hour, func(m *store.MailMessage) { m.FromName = "Prof. Schmidt"; m.IsStarred = true; m.HasAttachments = true })
	noFeed := msg("m2", "news@spam.example", "Newsletter", time.Hour, nil)
	noMatch := msg("m3", "friend@example.com", "Hallo", time.Hour, nil)
	old := msg("m4", "schmidt@uni.edu", "Alte Mail", 30*24*time.Hour, nil)
	batch := []*store.MailMessage{match, noFeed, noMatch, old}
	if err := s.UpsertMailMessages(ctx, batch); err != nil {
		t.Fatal(err)
	}

	if n := ReportNewMail(ctx, s, userID, batch); n != 1 {
		t.Fatalf("only the matching recent mail is reported, got %d", n)
	}
	if pub.created != 1 {
		t.Fatalf("created events: %d", pub.created)
	}
	a, err := s.GetActivityByExternalID(ctx, userID, "mail", "m1")
	if err != nil {
		t.Fatal(err)
	}
	if a.Title != "Klausurtermin" || a.Summary != "Von Prof. Schmidt · Uni" || a.Importance != "high" || a.Read ||
		a.Actor == nil || a.Actor.Email != "schmidt@uni.edu" || a.GroupKey != "mail-account:acc-1" || a.Body != "Vorschau…" {
		t.Fatalf("mapping wrong: %+v", a)
	}
	if len(a.Links) != 1 || a.Links[0].Target == nil || a.Links[0].Target.Type != "plugin" || a.Links[0].Target.ID != "mail" {
		t.Fatalf("link wrong: %+v", a.Links)
	}
	if len(a.Tags) != 2 || a.Tags[0] != "Professoren" || a.Tags[1] != "anhang" {
		t.Fatalf("tags wrong: %v", a.Tags)
	}
	for _, id := range []string{"m2", "m3", "m4"} {
		if _, err := s.GetActivityByExternalID(ctx, userID, "mail", id); err == nil {
			t.Errorf("%s must not be reported", id)
		}
	}

	// Reporting again does not duplicate.
	ReportNewMail(ctx, s, userID, batch)
	page, _ := s.ListActivities(ctx, userID, store.ActivityFilter{})
	if len(page.Items) != 1 {
		t.Fatalf("duplicate activities: %d", len(page.Items))
	}

	// Reading the mail reads the card.
	SyncActivityReadState(ctx, s, userID, "m1", true)
	if a, _ = s.GetActivityByExternalID(ctx, userID, "mail", "m1"); !a.Read || pub.updated != 2 {
		t.Fatalf("read state not mirrored: read=%v updated=%d", a.Read, pub.updated)
	}
	SyncActivityReadState(ctx, s, userID, "unknown", true) // no-op, must not panic

	// Removing the mailbox removes its cards.
	RemoveAccountActivities(ctx, s, userID, "acc-1")
	if page, _ = s.ListActivities(ctx, userID, store.ActivityFilter{}); len(page.Items) != 0 || len(pub.deleted) != 1 {
		t.Fatalf("account activities not removed: items=%d deleted=%v", len(page.Items), pub.deleted)
	}
}
