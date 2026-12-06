package store

import (
	"context"
	"testing"
	"time"
)

func TestPushDevicesRegisterMoveAndRemove(t *testing.T) {
	ctx := context.Background()
	s, err := NewSQLiteStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewSQLiteStore: %v", err)
	}
	t.Cleanup(func() { _ = s.Close() })

	for _, id := range []string{"push-u1", "push-u2"} {
		if _, err := s.DB.Exec(`INSERT INTO users (id, encrypted_vault, encrypted_pepper, public_key, username, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
			id, []byte("vault"), []byte("pepper"), "pubkey", id, time.Now().UTC()); err != nil {
			t.Fatalf("insert user: %v", err)
		}
	}

	const tokA = "token-device-a-0001"
	const tokB = "token-device-b-0002"
	if err := s.UpsertPushDevice(ctx, "push-u1", tokA, "android"); err != nil {
		t.Fatal(err)
	}
	if err := s.UpsertPushDevice(ctx, "push-u1", tokB, "android"); err != nil {
		t.Fatal(err)
	}
	// Registering again is idempotent.
	if err := s.UpsertPushDevice(ctx, "push-u1", tokA, "android"); err != nil {
		t.Fatal(err)
	}
	got, err := s.ListPushTokens(ctx, "push-u1")
	if err != nil || len(got) != 2 {
		t.Fatalf("expected 2 tokens for u1, got %v (%v)", got, err)
	}

	// A shared phone: the same token registered for a second user moves to that user.
	if err := s.UpsertPushDevice(ctx, "push-u2", tokA, "android"); err != nil {
		t.Fatal(err)
	}
	if got, _ := s.ListPushTokens(ctx, "push-u1"); len(got) != 1 || got[0] != tokB {
		t.Fatalf("token should have moved to u2, u1 has %v", got)
	}

	// Unregister only works for the owner.
	if removed, _ := s.DeletePushDevice(ctx, "push-u1", tokA); removed {
		t.Fatal("u1 must not remove a token owned by u2")
	}
	if removed, _ := s.DeletePushDevice(ctx, "push-u2", tokA); !removed {
		t.Fatal("u2 should remove its own token")
	}

	if err := s.DeletePushTokens(ctx, []string{tokB}); err != nil {
		t.Fatal(err)
	}
	if got, _ := s.ListPushTokens(ctx, "push-u1"); len(got) != 0 {
		t.Fatalf("expected no tokens left, got %v", got)
	}
}
