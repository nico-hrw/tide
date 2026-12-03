package store

import (
	"context"
	"testing"
	"time"
)

func setupMailTestStore(t *testing.T) (*SQLiteStore, string) {
	t.Helper()
	s, err := NewSQLiteStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewSQLiteStore failed: %v", err)
	}
	t.Cleanup(func() { _ = s.Close() })

	userID := "user-mail-1"
	_, err = s.DB.Exec(`INSERT INTO users (id, encrypted_vault, encrypted_pepper, public_key, username, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
		userID, []byte("vault"), []byte("pepper"), "pubkey", "mailtester", time.Now().UTC())
	if err != nil {
		t.Fatalf("insert user failed: %v", err)
	}
	return s, userID
}

func TestMailAccountsMessagesFiltersAndFeed(t *testing.T) {
	ctx := context.Background()
	s, userID := setupMailTestStore(t)

	acc1 := &MailAccount{
		ID:                "acc-1",
		UserID:            userID,
		Label:             "Uni",
		Email:             "uni@uni.edu",
		Color:             "#3B82F6",
		IMAPHost:          "imap.uni.edu",
		IMAPPort:          993,
		IMAPTls:           true,
		IMAPUsername:      "uni@uni.edu",
		EncryptedPassword: "enc",
		SyncEnabled:       true,
	}
	acc2 := &MailAccount{
		ID:                "acc-2",
		UserID:            userID,
		Label:             "Privat",
		Email:             "me@fastmail.com",
		Color:             "#10B981",
		IMAPHost:          "imap.fastmail.com",
		IMAPPort:          993,
		IMAPTls:           true,
		IMAPUsername:      "me@fastmail.com",
		EncryptedPassword: "enc",
		SyncEnabled:       true,
	}
	if err := s.CreateMailAccount(ctx, acc1); err != nil {
		t.Fatalf("CreateMailAccount acc1: %v", err)
	}
	if err := s.CreateMailAccount(ctx, acc2); err != nil {
		t.Fatalf("CreateMailAccount acc2: %v", err)
	}

	now := time.Now().UTC()
	msgs := []*MailMessage{
		{
			ID: "msg-1", UserID: userID, AccountID: "acc-1", Folder: "INBOX", UID: 10,
			Subject: "Prüfungsanmeldung Bestätigung", FromName: "Prüfungsamt", FromAddress: "amt@uni.edu",
			Snippet: "Ihre Anmeldung wurde registriert", BodyText: "Details zur Prüfung",
			ReceivedAt: now.Add(-2 * time.Hour), IsRead: false, IsStarred: true,
		},
		{
			ID: "msg-2", UserID: userID, AccountID: "acc-2", Folder: "INBOX", UID: 20,
			Subject: "Rechnung #42", FromName: "Cloud Hosting", FromAddress: "billing@host.io",
			Snippet: "Neue Rechnung verfügbar", BodyText: "Betrag 12 EUR",
			ReceivedAt: now.Add(-1 * time.Hour), IsRead: false, IsStarred: false,
		},
		{
			ID: "msg-3", UserID: userID, AccountID: "acc-2", Folder: "INBOX", UID: 21,
			Subject: "Newsletter", FromName: "News", FromAddress: "news@example.org",
			Snippet: "Wöchentliche Updates", BodyText: "Hallo",
			ReceivedAt: now.Add(-30 * time.Minute), IsRead: true, IsStarred: false,
		},
	}
	if err := s.UpsertMailMessages(ctx, msgs); err != nil {
		t.Fatalf("UpsertMailMessages: %v", err)
	}

	// Unified inbox
	allMsgs, err := s.ListMailMessages(ctx, userID, MailQuery{})
	if err != nil {
		t.Fatalf("ListMailMessages unified: %v", err)
	}
	if len(allMsgs) != 3 {
		t.Fatalf("expected 3 unified messages, got %d", len(allMsgs))
	}

	// Separate account
	acc1Msgs, err := s.ListMailMessages(ctx, userID, MailQuery{AccountIDs: []string{"acc-1"}})
	if err != nil {
		t.Fatalf("ListMailMessages acc-1: %v", err)
	}
	if len(acc1Msgs) != 1 || acc1Msgs[0].ID != "msg-1" {
		t.Fatalf("expected only msg-1 for acc-1, got %+v", acc1Msgs)
	}

	// Search query
	searchMsgs, err := s.ListMailMessages(ctx, userID, MailQuery{Query: "Rechnung"})
	if err != nil {
		t.Fatalf("ListMailMessages search: %v", err)
	}
	if len(searchMsgs) != 1 || searchMsgs[0].ID != "msg-2" {
		t.Fatalf("expected msg-2 for search 'Rechnung', got %+v", searchMsgs)
	}

	// Unread counts on accounts
	accounts, err := s.ListMailAccounts(ctx, userID)
	if err != nil {
		t.Fatalf("ListMailAccounts: %v", err)
	}
	if len(accounts) != 2 || accounts[0].UnreadCount != 1 || accounts[1].UnreadCount != 1 {
		t.Fatalf("unexpected unread counts: %+v", accounts)
	}

	// Saved filters + Activity Feed deduplication
	f1 := &MailFilter{
		ID: "flt-1", UserID: userID, Name: "Uni Wichtig", Color: "#3B82F6",
		AccountIDs: []string{"acc-1"}, OnlyUnread: true, ShowInFeed: true,
	}
	f2 := &MailFilter{
		ID: "flt-2", UserID: userID, Name: "Alle Ungelesenen", Color: "#F59E0B",
		OnlyUnread: true, ShowInFeed: true,
	}
	fHidden := &MailFilter{
		ID: "flt-3", UserID: userID, Name: "Newsletter", Color: "#6B7280",
		FromContains: "news@", ShowInFeed: false,
	}
	for _, f := range []*MailFilter{f1, f2, fHidden} {
		if err := s.CreateMailFilter(ctx, f); err != nil {
			t.Fatalf("CreateMailFilter %s: %v", f.ID, err)
		}
	}

	feed, err := s.ListMailFeed(ctx, userID, MailFeedQuery{})
	if err != nil {
		t.Fatalf("ListMailFeed: %v", err)
	}
	// msg-1 matches flt-1 & flt-2 (deduplicated!), msg-2 matches flt-2, msg-3 is read & flt-3 has ShowInFeed=false
	if len(feed) != 2 {
		t.Fatalf("expected 2 deduplicated feed items, got %d", len(feed))
	}
	if feed[0].ID != "msg-2" || feed[1].ID != "msg-1" {
		t.Fatalf("unexpected feed order: %s, %s", feed[0].ID, feed[1].ID)
	}
	if len(feed[1].MatchedFilters) != 2 {
		t.Fatalf("expected msg-1 to have 2 matched filter badges, got %d", len(feed[1].MatchedFilters))
	}

	// Delete account cascades messages
	if err := s.DeleteMailAccount(ctx, userID, "acc-1"); err != nil {
		t.Fatalf("DeleteMailAccount: %v", err)
	}
	remaining, err := s.ListMailMessages(ctx, userID, MailQuery{})
	if err != nil {
		t.Fatalf("ListMailMessages after delete: %v", err)
	}
	if len(remaining) != 2 {
		t.Fatalf("expected 2 messages after deleting acc-1, got %d", len(remaining))
	}
}
