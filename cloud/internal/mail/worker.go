package mail

import (
	"context"
	"log"
	"time"

	"github.com/nicoh/tide/internal/store"
)

// StartSyncWorker periodically syncs all sync-enabled mail accounts in the background.
func StartSyncWorker(ctx context.Context, s *store.SQLiteStore, masterKey []byte, interval time.Duration) {
	if interval <= 0 {
		interval = 3 * time.Minute
	}
	go func() {
		ticker := time.NewTicker(interval)
		defer ticker.Stop()

		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				syncAllAccounts(ctx, s, masterKey)
			}
		}
	}()
}

func syncAllAccounts(ctx context.Context, s *store.SQLiteStore, masterKey []byte) {
	accounts, err := s.ListSyncEnabledMailAccounts(ctx)
	if err != nil {
		log.Printf("[MailWorker] failed to list accounts: %v", err)
		return
	}
	for _, acc := range accounts {
		if ctx.Err() != nil {
			return
		}
		if _, err := SyncAccount(ctx, s, masterKey, acc); err != nil {
			log.Printf("[MailWorker] sync account %s (%s) failed: %v", acc.ID, acc.Email, err)
		}
	}
}
