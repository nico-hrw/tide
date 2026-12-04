package mail

import (
	"bytes"
	"encoding/base64"
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"log"
	"mime"
	"net"
	"regexp"
	"strings"
	"time"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
	"github.com/emersion/go-message/charset"
	gomail "github.com/emersion/go-message/mail"
	"github.com/google/uuid"
	"github.com/nicoh/tide/internal/store"
)

const (
	maxBodyBytes      = 256 * 1024
	// The HTML body of a mail is shown in full; only a very large one is cut.
	maxHTMLBodyBytes = 8 * 1024 * 1024
	// Inline pictures (cid:) are embedded in the HTML as data URIs, up to this size each.
	maxInlineImageBytes = 3 * 1024 * 1024
	// All embedded pictures of one mail together.
	maxInlineTotalBytes = 6 * 1024 * 1024
	initialFetchLimit = 100
	maxSnippetLen     = 240
)

var htmlTagRe = regexp.MustCompile(`<[^>]+>`)
var multiSpaceRe = regexp.MustCompile(`\s+`)

// ConnectionConfig holds IMAP connection details for testing or syncing.
type ConnectionConfig struct {
	Host     string
	Port     int
	UseTLS   bool
	Username string
	Password string
}

func dialIMAP(ctx context.Context, cfg ConnectionConfig) (*imapclient.Client, error) {
	port := cfg.Port
	if port <= 0 {
		if cfg.UseTLS {
			port = 993
		} else {
			port = 143
		}
	}
	if err := validateTarget(ctx, cfg.Host, port); err != nil {
		return nil, err
	}
	addr := net.JoinHostPort(cfg.Host, fmt.Sprintf("%d", port))
	dialer := &net.Dialer{Timeout: 15 * time.Second, Control: guardControl}
	if d, ok := ctx.Deadline(); ok {
		dialer.Deadline = d
	}
	opts := &imapclient.Options{
		Dialer: dialer,
		TLSConfig: &tls.Config{
			ServerName: cfg.Host,
			MinVersion: tls.VersionTLS12,
		},
		WordDecoder: &mime.WordDecoder{CharsetReader: charset.Reader},
	}

	// Credentials only ever travel over TLS: implicit TLS, or STARTTLS with no fallback to plain text.
	var client *imapclient.Client
	var err error
	if cfg.UseTLS {
		client, err = imapclient.DialTLS(addr, opts)
	} else {
		client, err = imapclient.DialStartTLS(addr, opts)
	}
	if err != nil {
		if errors.Is(err, ErrBlockedHost) {
			return nil, ErrBlockedHost
		}
		log.Printf("[Mail] dial %s failed: %v", addr, err)
		return nil, ErrUnreachable
	}
	if err := client.Login(cfg.Username, cfg.Password).Wait(); err != nil {
		_ = client.Close()
		return nil, fmt.Errorf("imap login failed: %w", err)
	}
	return client, nil
}

// TestConnection verifies IMAP reachability and credentials.
func TestConnection(ctx context.Context, cfg ConnectionConfig) error {
	tctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	client, err := dialIMAP(tctx, cfg)
	if err != nil {
		return err
	}
	defer client.Close()
	if _, err := client.Select("INBOX", &imap.SelectOptions{ReadOnly: true}).Wait(); err != nil {
		return fmt.Errorf("select INBOX failed: %w", err)
	}
	_ = client.Logout().Wait()
	return nil
}

// SyncAccount fetches new messages from INBOX, stores them and applies the user's rules.
func SyncAccount(ctx context.Context, s *store.SQLiteStore, masterKey []byte, acc *store.MailAccount) (int, error) {
	return SyncFolder(ctx, s, masterKey, acc, "INBOX")
}

// SyncFolder fetches new messages of one folder. Rules only run for INBOX (that is where mail arrives).
func SyncFolder(ctx context.Context, s *store.SQLiteStore, masterKey []byte, acc *store.MailAccount, folder string) (int, error) {
	if folder == "" {
		folder = "INBOX"
	}
	password, err := DecryptSecret(masterKey, acc.EncryptedPassword)
	if err != nil {
		_ = s.UpdateMailAccountSyncStatus(ctx, acc.ID, time.Now().UTC(), "failed to decrypt credentials")
		return 0, err
	}

	tctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()

	client, err := dialIMAP(tctx, ConnectionConfig{
		Host:     acc.IMAPHost,
		Port:     acc.IMAPPort,
		UseTLS:   acc.IMAPTls,
		Username: acc.IMAPUsername,
		Password: password,
	})
	if err != nil {
		_ = s.UpdateMailAccountSyncStatus(ctx, acc.ID, time.Now().UTC(), PublicError(err))
		return 0, err
	}
	defer client.Close()

	// Read-write, because rules may move messages or set flags.
	mbox, err := client.Select(folder, nil).Wait()
	if err != nil {
		_ = s.UpdateMailAccountSyncStatus(ctx, acc.ID, time.Now().UTC(), err.Error())
		return 0, err
	}

	if mbox.NumMessages == 0 {
		_ = s.UpdateMailAccountSyncStatus(ctx, acc.ID, time.Now().UTC(), "")
		_ = client.Logout().Wait()
		return 0, nil
	}

	maxUID, err := s.GetMaxMailUID(ctx, acc.ID, folder)
	if err != nil {
		return 0, err
	}

	var numSet imap.NumSet
	if maxUID > 0 {
		var uidSet imap.UIDSet
		uidSet.AddRange(imap.UID(maxUID+1), 0)
		numSet = uidSet
	} else {
		var seqSet imap.SeqSet
		start := uint32(1)
		if mbox.NumMessages > initialFetchLimit {
			start = mbox.NumMessages - initialFetchLimit + 1
		}
		seqSet.AddRange(start, mbox.NumMessages)
		numSet = seqSet
	}

	bodySection := &imap.FetchItemBodySection{Peek: true}
	fetchOpts := &imap.FetchOptions{
		UID:          true,
		Flags:        true,
		Envelope:     true,
		InternalDate: true,
		BodySection:  []*imap.FetchItemBodySection{bodySection},
	}

	buffers, err := client.Fetch(numSet, fetchOpts).Collect()
	if err != nil {
		_ = s.UpdateMailAccountSyncStatus(ctx, acc.ID, time.Now().UTC(), err.Error())
		return 0, err
	}

	parsed := make([]*store.MailMessage, 0, len(buffers))
	for _, buf := range buffers {
		if uint32(buf.UID) <= maxUID && maxUID > 0 {
			continue
		}
		msg := bufferToMailMessage(acc, folder, buf, bodySection)
		msg.AccountLabel = acc.Label
		msg.AccountColor = acc.Color
		parsed = append(parsed, msg)
	}

	if err := s.UpsertMailMessages(ctx, parsed); err != nil {
		_ = s.UpdateMailAccountSyncStatus(ctx, acc.ID, time.Now().UTC(), err.Error())
		return 0, err
	}

	if folder == "INBOX" {
		ProcessNewMail(ctx, s, &clientActions{client: client}, acc, parsed)
	}

	_ = s.UpdateMailAccountSyncStatus(ctx, acc.ID, time.Now().UTC(), "")
	_ = client.Logout().Wait()
	return len(parsed), nil
}

// SetRemoteFlags updates \Seen / \Flagged on the IMAP server (best-effort).
func SetRemoteFlags(ctx context.Context, masterKey []byte, acc *store.MailAccount, folder string, uid uint32, isRead, isStarred *bool) error {
	if isRead == nil && isStarred == nil {
		return nil
	}
	password, err := DecryptSecret(masterKey, acc.EncryptedPassword)
	if err != nil {
		return err
	}
	tctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()

	client, err := dialIMAP(tctx, ConnectionConfig{
		Host:     acc.IMAPHost,
		Port:     acc.IMAPPort,
		UseTLS:   acc.IMAPTls,
		Username: acc.IMAPUsername,
		Password: password,
	})
	if err != nil {
		return err
	}
	defer client.Close()

	if folder == "" {
		folder = "INBOX"
	}
	if _, err := client.Select(folder, nil).Wait(); err != nil {
		return err
	}
	var uidSet imap.UIDSet
	uidSet.AddNum(imap.UID(uid))

	if isRead != nil {
		op := imap.StoreFlagsDel
		if *isRead {
			op = imap.StoreFlagsAdd
		}
		if err := client.Store(uidSet, &imap.StoreFlags{
			Op:     op,
			Silent: true,
			Flags:  []imap.Flag{imap.FlagSeen},
		}, nil).Close(); err != nil {
			return err
		}
	}
	if isStarred != nil {
		op := imap.StoreFlagsDel
		if *isStarred {
			op = imap.StoreFlagsAdd
		}
		if err := client.Store(uidSet, &imap.StoreFlags{
			Op:     op,
			Silent: true,
			Flags:  []imap.Flag{imap.FlagFlagged},
		}, nil).Close(); err != nil {
			return err
		}
	}
	_ = client.Logout().Wait()
	return nil
}

func bufferToMailMessage(acc *store.MailAccount, folder string, buf *imapclient.FetchMessageBuffer, sec *imap.FetchItemBodySection) *store.MailMessage {
	m := &store.MailMessage{
		ID:          uuid.NewString(),
		UserID:      acc.UserID,
		AccountID:   acc.ID,
		Folder:      folder,
		UID:         uint32(buf.UID),
		ReceivedAt:  buf.InternalDate.UTC(),
		ToAddresses: []string{},
	}
	if m.ReceivedAt.IsZero() {
		m.ReceivedAt = time.Now().UTC()
	}

	for _, f := range buf.Flags {
		switch f {
		case imap.FlagSeen:
			m.IsRead = true
		case imap.FlagFlagged:
			m.IsStarred = true
		}
	}

	if env := buf.Envelope; env != nil {
		m.Subject = env.Subject
		m.MessageID = env.MessageID
		if !env.Date.IsZero() {
			m.ReceivedAt = env.Date.UTC()
		}
		if len(env.From) > 0 {
			m.FromName = env.From[0].Name
			m.FromAddress = env.From[0].Addr()
		}
		for _, to := range env.To {
			if addr := to.Addr(); addr != "" {
				m.ToAddresses = append(m.ToAddresses, addr)
			}
		}
	}

	raw := buf.FindBodySection(sec)
	if len(raw) > 0 {
		textBody, htmlBody, hasAttach := parseMIMEBody(raw)
		m.BodyText = textBody
		m.BodyHTML = htmlBody
		m.HasAttachments = hasAttach
	}
	m.Snippet = makeSnippet(m.BodyText, m.BodyHTML)
	return m
}

func parseMIMEBody(raw []byte) (textBody, htmlBody string, hasAttachments bool) {
	mr, err := gomail.CreateReader(bytes.NewReader(raw))
	if err != nil {
		s := string(raw)
		if len(s) > maxHTMLBodyBytes {
			s = s[:maxHTMLBodyBytes]
		}
		return strings.TrimSpace(s), "", false
	}
	// Inline pictures by Content-ID, so that cid: references in the HTML can be resolved.
	cidImages := map[string]string{}
	inlineTotal := 0
	for {
		p, err := mr.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			break
		}
		switch h := p.Header.(type) {
		case *gomail.InlineHeader:
			ct, _, _ := h.ContentType()
			if strings.HasPrefix(ct, "image/") && ct != "image/svg+xml" {
				cid := strings.Trim(strings.TrimSpace(p.Header.Get("Content-Id")), "<>")
				b, _ := io.ReadAll(io.LimitReader(p.Body, maxInlineImageBytes+1))
				if cid != "" && len(b) > 0 && len(b) <= maxInlineImageBytes && inlineTotal+len(b) <= maxInlineTotalBytes {
					inlineTotal += len(b)
					cidImages[cid] = "data:" + ct + ";base64," + base64.StdEncoding.EncodeToString(b)
				}
				continue
			}
			b, _ := io.ReadAll(io.LimitReader(p.Body, maxHTMLBodyBytes))
			s := strings.TrimSpace(string(b))
			if strings.HasPrefix(ct, "text/plain") && textBody == "" {
				textBody = s
			} else if strings.HasPrefix(ct, "text/html") && htmlBody == "" {
				htmlBody = s
			}
		case *gomail.AttachmentHeader:
			hasAttachments = true
			_, _ = io.Copy(io.Discard, p.Body)
		}
	}
	if htmlBody != "" && len(cidImages) > 0 {
		htmlBody = resolveCIDImages(htmlBody, cidImages)
	}
	return textBody, htmlBody, hasAttachments
}

var cidRefRE = regexp.MustCompile(`(?i)cid:([^"'\s>)]+)`)

// resolveCIDImages replaces cid: references with the embedded picture. Unknown references stay as they are.
// The output is capped: a picture referenced many times is expanded each time, so the total growth is bounded
// by maxHTMLBodyBytes; references beyond that are left unresolved.
func resolveCIDImages(html string, images map[string]string) string {
	lookup := make(map[string]string, len(images))
	for k, v := range images {
		lookup[strings.ToLower(k)] = v
	}
	var out strings.Builder
	last := 0
	for _, loc := range cidRefRE.FindAllStringSubmatchIndex(html, -1) {
		id := strings.ToLower(html[loc[2]:loc[3]])
		data, ok := lookup[id]
		if !ok || out.Len()+(loc[0]-last)+len(data) > maxHTMLBodyBytes {
			continue
		}
		out.WriteString(html[last:loc[0]])
		out.WriteString(data)
		last = loc[1]
	}
	out.WriteString(html[last:])
	return out.String()
}

func makeSnippet(textBody, htmlBody string) string {
	src := textBody
	if src == "" && htmlBody != "" {
		src = htmlTagRe.ReplaceAllString(htmlBody, " ")
	}
	src = strings.TrimSpace(multiSpaceRe.ReplaceAllString(src, " "))
	if len(src) > maxSnippetLen {
		return src[:maxSnippetLen] + "…"
	}
	return src
}
