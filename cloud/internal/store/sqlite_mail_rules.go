package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

// Mail rules, per-message marks (highlight) and per-mailbox preferences. These live in their own tables so the
// base mail tables and their queries stay untouched.

const mailRulesSchema = `
CREATE TABLE IF NOT EXISTS mail_rules (
	id TEXT PRIMARY KEY,
	user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	color TEXT NOT NULL DEFAULT '#3B82F6',
	enabled INTEGER NOT NULL DEFAULT 1,
	sort_order INTEGER NOT NULL DEFAULT 0,
	account_ids TEXT NOT NULL DEFAULT '[]',
	expression TEXT NOT NULL,
	actions TEXT NOT NULL,
	stop_processing INTEGER NOT NULL DEFAULT 0,
	created_at DATETIME NOT NULL,
	updated_at DATETIME NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mail_rules_user ON mail_rules(user_id, sort_order);
CREATE TABLE IF NOT EXISTS mail_message_marks (
	message_id TEXT PRIMARY KEY REFERENCES mail_messages(id) ON DELETE CASCADE,
	highlight_color TEXT NOT NULL DEFAULT '',
	highlight_until DATETIME,
	until_read INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS mail_note_links (
	message_id TEXT NOT NULL REFERENCES mail_messages(id) ON DELETE CASCADE,
	rule_id TEXT NOT NULL,
	note_id TEXT NOT NULL,
	created_at DATETIME NOT NULL,
	PRIMARY KEY (message_id, rule_id)
);
CREATE TABLE IF NOT EXISTS mail_account_prefs (
	account_id TEXT PRIMARY KEY REFERENCES mail_accounts(id) ON DELETE CASCADE,
	load_images INTEGER NOT NULL DEFAULT 0
);
`

func (s *SQLiteStore) initMailRulesSchema() error {
	if _, err := s.DB.Exec(mailRulesSchema); err != nil {
		return fmt.Errorf("failed to create mail rules schema: %w", err)
	}
	return nil
}

// MailRule is "IF expression THEN actions" (see internal/mail/rules.go). Expression and Actions are stored as JSON.
type MailRule struct {
	ID             string          `json:"id"`
	UserID         string          `json:"user_id"`
	Name           string          `json:"name"`
	Color          string          `json:"color"`
	Enabled        bool            `json:"enabled"`
	SortOrder      int             `json:"sort_order"`
	AccountIDs     []string        `json:"account_ids"`
	Expression     json.RawMessage `json:"expression"`
	Actions        json.RawMessage `json:"actions"`
	StopProcessing bool            `json:"stop_processing"`
	CreatedAt      time.Time       `json:"created_at"`
	UpdatedAt      time.Time       `json:"updated_at"`
}

const mailRuleColumns = `id, user_id, name, color, enabled, sort_order, account_ids, expression, actions, stop_processing, created_at, updated_at`

func scanMailRule(sc interface{ Scan(...any) error }) (*MailRule, error) {
	var r MailRule
	var enabled, stop int
	var accounts, expr, actions string
	if err := sc.Scan(&r.ID, &r.UserID, &r.Name, &r.Color, &enabled, &r.SortOrder, &accounts, &expr, &actions, &stop, &r.CreatedAt, &r.UpdatedAt); err != nil {
		return nil, err
	}
	r.Enabled = enabled != 0
	r.StopProcessing = stop != 0
	_ = json.Unmarshal([]byte(accounts), &r.AccountIDs)
	if r.AccountIDs == nil {
		r.AccountIDs = []string{}
	}
	r.Expression = json.RawMessage(expr)
	r.Actions = json.RawMessage(actions)
	return &r, nil
}

func (s *SQLiteStore) CreateMailRule(ctx context.Context, r *MailRule) error {
	now := time.Now().UTC()
	r.CreatedAt, r.UpdatedAt = now, now
	if r.AccountIDs == nil {
		r.AccountIDs = []string{}
	}
	accounts, _ := json.Marshal(r.AccountIDs)
	_, err := s.DB.ExecContext(ctx, `INSERT INTO mail_rules (`+mailRuleColumns+`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		r.ID, r.UserID, r.Name, r.Color, boolToInt(r.Enabled), r.SortOrder, string(accounts), string(r.Expression), string(r.Actions),
		boolToInt(r.StopProcessing), r.CreatedAt, r.UpdatedAt)
	return err
}

func (s *SQLiteStore) ListMailRules(ctx context.Context, userID string) ([]*MailRule, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT `+mailRuleColumns+` FROM mail_rules WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]*MailRule, 0)
	for rows.Next() {
		r, err := scanMailRule(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *SQLiteStore) GetMailRule(ctx context.Context, userID, id string) (*MailRule, error) {
	return scanMailRule(s.DB.QueryRowContext(ctx, `SELECT `+mailRuleColumns+` FROM mail_rules WHERE user_id = ? AND id = ?`, userID, id))
}

func (s *SQLiteStore) UpdateMailRule(ctx context.Context, r *MailRule) error {
	r.UpdatedAt = time.Now().UTC()
	accounts, _ := json.Marshal(nonNilStrings(r.AccountIDs))
	res, err := s.DB.ExecContext(ctx, `UPDATE mail_rules SET name = ?, color = ?, enabled = ?, sort_order = ?, account_ids = ?,
		expression = ?, actions = ?, stop_processing = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
		r.Name, r.Color, boolToInt(r.Enabled), r.SortOrder, string(accounts), string(r.Expression), string(r.Actions),
		boolToInt(r.StopProcessing), r.UpdatedAt, r.ID, r.UserID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return sql.ErrNoRows
	}
	return nil
}

func (s *SQLiteStore) DeleteMailRule(ctx context.Context, userID, id string) error {
	res, err := s.DB.ExecContext(ctx, `DELETE FROM mail_rules WHERE id = ? AND user_id = ?`, id, userID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return sql.ErrNoRows
	}
	return nil
}

func nonNilStrings(v []string) []string {
	if v == nil {
		return []string{}
	}
	return v
}

// SetMailMark highlights a message until `until` (or until it is read).
func (s *SQLiteStore) SetMailMark(ctx context.Context, messageID, color string, until *time.Time, untilRead bool) error {
	_, err := s.DB.ExecContext(ctx, `INSERT INTO mail_message_marks (message_id, highlight_color, highlight_until, until_read) VALUES (?, ?, ?, ?)
		ON CONFLICT(message_id) DO UPDATE SET highlight_color = excluded.highlight_color, highlight_until = excluded.highlight_until, until_read = excluded.until_read`,
		messageID, color, until, boolToInt(untilRead))
	return err
}

// AttachMailMarks fills HighlightColor and Highlighted on the given messages.
func (s *SQLiteStore) AttachMailMarks(ctx context.Context, msgs []*MailMessage) error {
	if len(msgs) == 0 {
		return nil
	}
	byID := make(map[string]*MailMessage, len(msgs))
	args := make([]any, 0, len(msgs))
	marks := make([]string, 0, len(msgs))
	for _, m := range msgs {
		byID[m.ID] = m
		args = append(args, m.ID)
		marks = append(marks, "?")
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT message_id, highlight_color, highlight_until, until_read FROM mail_message_marks WHERE message_id IN (`+strings.Join(marks, ",")+`)`, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	now := time.Now().UTC()
	for rows.Next() {
		var id, color string
		var until sql.NullTime
		var untilRead int
		if err := rows.Scan(&id, &color, &until, &untilRead); err != nil {
			return err
		}
		m := byID[id]
		if m == nil || color == "" {
			continue
		}
		active := (untilRead != 0 && !m.IsRead) || (until.Valid && until.Time.After(now))
		if active {
			m.HighlightColor = color
			m.Highlighted = true
		}
	}
	return rows.Err()
}

// DeleteMailMessage removes a cached message (the server side is handled by the caller).
func (s *SQLiteStore) DeleteMailMessage(ctx context.Context, userID, id string) error {
	res, err := s.DB.ExecContext(ctx, `DELETE FROM mail_messages WHERE id = ? AND user_id = ?`, id, userID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return sql.ErrNoRows
	}
	return nil
}

// MailAccountLoadImages returns, per mailbox of the user, whether remote images are loaded (opt-in).
func (s *SQLiteStore) MailAccountLoadImages(ctx context.Context, userID string) (map[string]bool, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT p.account_id, p.load_images FROM mail_account_prefs p
		JOIN mail_accounts a ON a.id = p.account_id WHERE a.user_id = ?`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var id string
		var v int
		if err := rows.Scan(&id, &v); err != nil {
			return nil, err
		}
		out[id] = v != 0
	}
	return out, rows.Err()
}

// SetMailAccountLoadImages stores the opt-in for remote images of one mailbox.
func (s *SQLiteStore) SetMailAccountLoadImages(ctx context.Context, accountID string, load bool) error {
	_, err := s.DB.ExecContext(ctx, `INSERT INTO mail_account_prefs (account_id, load_images) VALUES (?, ?)
		ON CONFLICT(account_id) DO UPDATE SET load_images = excluded.load_images`, accountID, boolToInt(load))
	return err
}

// RecentMailMessages returns the newest cached messages of a user (with bodies), used to try a rule.
func (s *SQLiteStore) RecentMailMessages(ctx context.Context, userID string, limit int) ([]*MailMessage, error) {
	return s.RecentMailMessagesFor(ctx, userID, nil, limit)
}

// RecentMailMessagesFor is RecentMailMessages limited to some mailboxes (none given: all of them).
func (s *SQLiteStore) RecentMailMessagesFor(ctx context.Context, userID string, accountIDs []string, limit int) ([]*MailMessage, error) {
	if limit <= 0 || limit > 500 {
		limit = 200
	}
	filter := ""
	args := []any{userID}
	if len(accountIDs) > 0 {
		marks := make([]string, len(accountIDs))
		for i, id := range accountIDs {
			marks[i] = "?"
			args = append(args, id)
		}
		filter = " AND m.account_id IN (" + strings.Join(marks, ",") + ")"
	}
	args = append(args, limit)
	rows, err := s.DB.QueryContext(ctx, `
		SELECT m.id, m.user_id, m.account_id, COALESCE(a.label, ''), COALESCE(a.color, '#3B82F6'),
			m.folder, m.uid, m.message_id, m.subject, m.from_name, m.from_address,
			m.to_addresses, m.snippet, m.body_text, m.body_html, m.received_at,
			m.is_read, m.is_starred, m.has_attachments, m.created_at
		FROM mail_messages m LEFT JOIN mail_accounts a ON a.id = m.account_id
		WHERE m.user_id = ?`+filter+` ORDER BY m.received_at DESC LIMIT ?`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]*MailMessage, 0)
	for rows.Next() {
		m, err := scanMailMessage(rows, true)
		if err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// MailNoteLinkExists reports whether a mail was already filed into a note by a rule.
func (s *SQLiteStore) MailNoteLinkExists(ctx context.Context, messageID, ruleID string) (bool, error) {
	var n int
	err := s.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM mail_note_links WHERE message_id = ? AND rule_id = ?`, messageID, ruleID).Scan(&n)
	return n > 0, err
}

// AddMailNoteLink remembers that a rule filed a mail into a note, so it is not filed twice.
func (s *SQLiteStore) AddMailNoteLink(ctx context.Context, messageID, ruleID, noteID string) error {
	_, err := s.DB.ExecContext(ctx, `INSERT OR IGNORE INTO mail_note_links (message_id, rule_id, note_id, created_at) VALUES (?, ?, ?, ?)`,
		messageID, ruleID, noteID, time.Now().UTC())
	return err
}

// MailMessagesInFolder returns up to limit newest cached messages (with bodies) of one mailbox folder.
func (s *SQLiteStore) MailMessagesInFolder(ctx context.Context, userID, accountID, folder string, limit int) ([]*MailMessage, error) {
	if limit <= 0 || limit > 1000 {
		limit = 500
	}
	rows, err := s.DB.QueryContext(ctx, `
		SELECT m.id, m.user_id, m.account_id, COALESCE(a.label, ''), COALESCE(a.color, '#3B82F6'),
			m.folder, m.uid, m.message_id, m.subject, m.from_name, m.from_address,
			m.to_addresses, m.snippet, m.body_text, m.body_html, m.received_at,
			m.is_read, m.is_starred, m.has_attachments, m.created_at
		FROM mail_messages m LEFT JOIN mail_accounts a ON a.id = m.account_id
		WHERE m.user_id = ? AND m.account_id = ? AND m.folder = ? ORDER BY m.received_at DESC LIMIT ?`, userID, accountID, folder, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]*MailMessage, 0)
	for rows.Next() {
		m, err := scanMailMessage(rows, true)
		if err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// MailFolderCacheStats returns how many mails of a folder are cached and the smallest cached UID (0 if none).
func (s *SQLiteStore) MailFolderCacheStats(ctx context.Context, accountID, folder string) (count int, minUID uint32, err error) {
	var min sql.NullInt64
	err = s.DB.QueryRowContext(ctx, `SELECT COUNT(*), MIN(uid) FROM mail_messages WHERE account_id = ? AND folder = ?`, accountID, folder).Scan(&count, &min)
	if min.Valid {
		minUID = uint32(min.Int64)
	}
	return count, minUID, err
}
