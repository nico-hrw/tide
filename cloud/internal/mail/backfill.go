package mail

import (
	"context"
	"fmt"
	"time"

	"github.com/emersion/go-imap/v2"
	"github.com/nicoh/tide/internal/store"
)

const backfillChunk = 100

// BackfillFolder caches older mail of a folder so that the newest `want` messages are available locally. Sync only
// fetches the newest 100 of a folder, a manual rule run over more mails needs the rest. It adds mail below the
// oldest cached one, never runs rules and never changes ids of cached mails. Returns how many mails were added.
func BackfillFolder(ctx context.Context, s *store.SQLiteStore, masterKey []byte, acc *store.MailAccount, folder string, want int) (int, error) {
	if want > MaxApplyMails {
		want = MaxApplyMails
	}
	have, minUID, err := s.MailFolderCacheStats(ctx, acc.ID, folder)
	if err != nil {
		return 0, err
	}
	if have >= want {
		return 0, nil
	}
	password, err := DecryptSecret(masterKey, acc.EncryptedPassword)
	if err != nil {
		return 0, err
	}
	tctx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()
	client, err := dialIMAP(tctx, ConnectionConfig{
		Host: acc.IMAPHost, Port: acc.IMAPPort, UseTLS: acc.IMAPTls, Username: acc.IMAPUsername, Password: password,
	})
	if err != nil {
		return 0, err
	}
	defer client.Close()
	mbox, err := client.Select(folder, &imap.SelectOptions{ReadOnly: true}).Wait()
	if err != nil {
		return 0, fmt.Errorf("select %s failed: %w", folder, err)
	}
	total := int(mbox.NumMessages)
	if total == 0 {
		return 0, nil
	}
	first := total - want + 1
	if first < 1 {
		first = 1
	}
	bodySection := &imap.FetchItemBodySection{Peek: true}
	opts := &imap.FetchOptions{UID: true, Flags: true, Envelope: true, InternalDate: true, BodySection: []*imap.FetchItemBodySection{bodySection}}

	added := 0
	for start := first; start <= total; start += backfillChunk {
		end := start + backfillChunk - 1
		if end > total {
			end = total
		}
		var set imap.SeqSet
		set.AddRange(uint32(start), uint32(end))
		bufs, err := client.Fetch(set, opts).Collect()
		if err != nil {
			return added, err
		}
		parsed := make([]*store.MailMessage, 0, len(bufs))
		for _, buf := range bufs {
			if minUID > 0 && uint32(buf.UID) >= minUID {
				continue // already cached (the newest ones)
			}
			m := bufferToMailMessage(acc, folder, buf, bodySection)
			m.AccountLabel, m.AccountColor = acc.Label, acc.Color
			parsed = append(parsed, m)
		}
		if err := s.UpsertMailMessages(ctx, parsed); err != nil {
			return added, err
		}
		added += len(parsed)
	}
	_ = client.Logout().Wait()
	return added, nil
}
