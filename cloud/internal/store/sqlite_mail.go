package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

// MailAccount represents a configured IMAP mailbox belonging to a user.
type MailAccount struct {
	ID                string     `json:"id"`
	UserID            string     `json:"user_id"`
	Label             string     `json:"label"`
	Email             string     `json:"email"`
	Color             string     `json:"color"`
	IMAPHost          string     `json:"imap_host"`
	IMAPPort          int        `json:"imap_port"`
	IMAPTls           bool       `json:"imap_tls"`
	IMAPUsername      string     `json:"imap_username"`
	EncryptedPassword string     `json:"-"`
	SyncEnabled       bool       `json:"sync_enabled"`
	LastSyncAt        *time.Time `json:"last_sync_at,omitempty"`
	LastError         string     `json:"last_error,omitempty"`
	UnreadCount       int        `json:"unread_count"`
	// LoadRemoteImages is the opt-in for images from the sender's servers (off by default, set via mail_account_prefs).
	LoadRemoteImages  bool       `json:"load_remote_images"`
	CreatedAt         time.Time  `json:"created_at"`
	UpdatedAt         time.Time  `json:"updated_at"`
}

// MailMessage represents a cached email message.
type MailMessage struct {
	ID             string    `json:"id"`
	UserID         string    `json:"user_id"`
	AccountID      string    `json:"account_id"`
	AccountLabel   string    `json:"account_label,omitempty"`
	AccountColor   string    `json:"account_color,omitempty"`
	Folder         string    `json:"folder"`
	UID            uint32    `json:"uid"`
	MessageID      string    `json:"message_id,omitempty"`
	Subject        string    `json:"subject"`
	FromName       string    `json:"from_name"`
	FromAddress    string    `json:"from_address"`
	ToAddresses    []string  `json:"to_addresses"`
	Snippet        string    `json:"snippet"`
	BodyText       string    `json:"body_text,omitempty"`
	BodyHTML       string    `json:"body_html,omitempty"`
	ReceivedAt     time.Time `json:"received_at"`
	IsRead         bool      `json:"is_read"`
	IsStarred      bool      `json:"is_starred"`
	HasAttachments bool      `json:"has_attachments"`
	CreatedAt      time.Time `json:"created_at"`
	// Set by AttachMailMarks: a rule highlighted this mail and the highlight is still active.
	Highlighted    bool      `json:"highlighted,omitempty"`
	HighlightColor string    `json:"highlight_color,omitempty"`
}

// MailQuery defines filter and search parameters for listing cached messages.
type MailQuery struct {
	AccountIDs      []string
	Folder          string
	Query           string
	FromContains    string
	SubjectContains string
	OnlyUnread      bool
	OnlyStarred     bool
	Since           *time.Time
	Limit           int
	Offset          int
}

// MailFilter represents a saved search/filter rule that can also feed the activity feed.
type MailFilter struct {
	ID              string    `json:"id"`
	UserID          string    `json:"user_id"`
	Name            string    `json:"name"`
	Color           string    `json:"color"`
	AccountIDs      []string  `json:"account_ids"`
	Folder          string    `json:"folder"`
	FromContains    string    `json:"from_contains"`
	SubjectContains string    `json:"subject_contains"`
	Query           string    `json:"query"`
	OnlyUnread      bool      `json:"only_unread"`
	OnlyStarred     bool      `json:"only_starred"`
	ShowInFeed      bool      `json:"show_in_feed"`
	SortOrder       int       `json:"sort_order"`
	// Condition is the search as a rule tree (same JSON as mail rules, without actions). Empty = no condition.
	Condition json.RawMessage `json:"condition,omitempty"`
	CreatedAt time.Time       `json:"created_at"`
	UpdatedAt time.Time       `json:"updated_at"`
}

// MailFilterBadge is attached to feed items to indicate which saved filters matched.
type MailFilterBadge struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Color string `json:"color"`
}

// MailFeedItem extends a message summary with matched filter badges for the activity feed.
type MailFeedItem struct {
	MailMessage
	MatchedFilters []MailFilterBadge `json:"matched_filters"`
}

// MailFeedQuery configures GET /mail/feed.
type MailFeedQuery struct {
	FilterID   string
	UnreadOnly bool
	Since      *time.Time
	Limit      int
}

func (s *SQLiteStore) CreateMailAccount(ctx context.Context, acc *MailAccount) error {
	now := time.Now().UTC()
	if acc.Color == "" {
		acc.Color = "#3B82F6"
	}
	if acc.IMAPPort == 0 {
		acc.IMAPPort = 993
	}
	acc.CreatedAt = now
	acc.UpdatedAt = now
	_, err := s.DB.ExecContext(ctx, `
		INSERT INTO mail_accounts (
			id, user_id, label, email, color, imap_host, imap_port, imap_tls,
			imap_username, encrypted_password, sync_enabled, last_error, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		acc.ID, acc.UserID, acc.Label, acc.Email, acc.Color, acc.IMAPHost, acc.IMAPPort,
		boolToInt(acc.IMAPTls), acc.IMAPUsername, acc.EncryptedPassword,
		boolToInt(acc.SyncEnabled), acc.LastError, acc.CreatedAt, acc.UpdatedAt,
	)
	return err
}

func scanMailAccount(scanner interface{ Scan(...any) error }) (*MailAccount, error) {
	var acc MailAccount
	var tlsInt, syncInt int
	var lastSync sql.NullTime
	err := scanner.Scan(
		&acc.ID, &acc.UserID, &acc.Label, &acc.Email, &acc.Color,
		&acc.IMAPHost, &acc.IMAPPort, &tlsInt, &acc.IMAPUsername, &acc.EncryptedPassword,
		&syncInt, &lastSync, &acc.LastError, &acc.UnreadCount, &acc.CreatedAt, &acc.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	acc.IMAPTls = tlsInt != 0
	acc.SyncEnabled = syncInt != 0
	if lastSync.Valid {
		t := lastSync.Time
		acc.LastSyncAt = &t
	}
	return &acc, nil
}

func (s *SQLiteStore) ListMailAccounts(ctx context.Context, userID string) ([]*MailAccount, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT
			a.id, a.user_id, a.label, a.email, a.color,
			a.imap_host, a.imap_port, a.imap_tls, a.imap_username, a.encrypted_password,
			a.sync_enabled, a.last_sync_at, a.last_error,
			COALESCE((SELECT COUNT(*) FROM mail_messages m WHERE m.account_id = a.id AND m.is_read = 0), 0) AS unread_count,
			a.created_at, a.updated_at
		FROM mail_accounts a
		WHERE a.user_id = ?
		ORDER BY a.created_at ASC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	accounts := make([]*MailAccount, 0)
	for rows.Next() {
		acc, err := scanMailAccount(rows)
		if err != nil {
			return nil, err
		}
		accounts = append(accounts, acc)
	}
	return accounts, rows.Err()
}

func (s *SQLiteStore) GetMailAccount(ctx context.Context, userID, accountID string) (*MailAccount, error) {
	row := s.DB.QueryRowContext(ctx, `
		SELECT
			a.id, a.user_id, a.label, a.email, a.color,
			a.imap_host, a.imap_port, a.imap_tls, a.imap_username, a.encrypted_password,
			a.sync_enabled, a.last_sync_at, a.last_error,
			COALESCE((SELECT COUNT(*) FROM mail_messages m WHERE m.account_id = a.id AND m.is_read = 0), 0) AS unread_count,
			a.created_at, a.updated_at
		FROM mail_accounts a
		WHERE a.user_id = ? AND a.id = ?`, userID, accountID)
	return scanMailAccount(row)
}

func (s *SQLiteStore) ListSyncEnabledMailAccounts(ctx context.Context) ([]*MailAccount, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT
			a.id, a.user_id, a.label, a.email, a.color,
			a.imap_host, a.imap_port, a.imap_tls, a.imap_username, a.encrypted_password,
			a.sync_enabled, a.last_sync_at, a.last_error,
			0 AS unread_count,
			a.created_at, a.updated_at
		FROM mail_accounts a
		WHERE a.sync_enabled = 1
		ORDER BY a.last_sync_at ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	accounts := make([]*MailAccount, 0)
	for rows.Next() {
		acc, err := scanMailAccount(rows)
		if err != nil {
			return nil, err
		}
		accounts = append(accounts, acc)
	}
	return accounts, rows.Err()
}

func (s *SQLiteStore) UpdateMailAccount(ctx context.Context, acc *MailAccount) error {
	acc.UpdatedAt = time.Now().UTC()
	res, err := s.DB.ExecContext(ctx, `
		UPDATE mail_accounts
		SET label = ?, email = ?, color = ?, imap_host = ?, imap_port = ?, imap_tls = ?,
			imap_username = ?, encrypted_password = ?, sync_enabled = ?, updated_at = ?
		WHERE id = ? AND user_id = ?`,
		acc.Label, acc.Email, acc.Color, acc.IMAPHost, acc.IMAPPort, boolToInt(acc.IMAPTls),
		acc.IMAPUsername, acc.EncryptedPassword, boolToInt(acc.SyncEnabled), acc.UpdatedAt,
		acc.ID, acc.UserID,
	)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return sql.ErrNoRows
	}
	return nil
}

func (s *SQLiteStore) UpdateMailAccountSyncStatus(ctx context.Context, accountID string, syncTime time.Time, syncErr string) error {
	_, err := s.DB.ExecContext(ctx, `
		UPDATE mail_accounts
		SET last_sync_at = ?, last_error = ?, updated_at = ?
		WHERE id = ?`, syncTime.UTC(), syncErr, time.Now().UTC(), accountID)
	return err
}

func (s *SQLiteStore) DeleteMailAccount(ctx context.Context, userID, accountID string) error {
	res, err := s.DB.ExecContext(ctx, `DELETE FROM mail_accounts WHERE id = ? AND user_id = ?`, accountID, userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return sql.ErrNoRows
	}
	return nil
}

func (s *SQLiteStore) GetMaxMailUID(ctx context.Context, accountID, folder string) (uint32, error) {
	var maxUID sql.NullInt64
	err := s.DB.QueryRowContext(ctx, `
		SELECT MAX(uid) FROM mail_messages WHERE account_id = ? AND folder = ?`,
		accountID, folder).Scan(&maxUID)
	if err != nil {
		return 0, err
	}
	if !maxUID.Valid || maxUID.Int64 < 0 {
		return 0, nil
	}
	return uint32(maxUID.Int64), nil
}

func (s *SQLiteStore) UpsertMailMessages(ctx context.Context, msgs []*MailMessage) error {
	if len(msgs) == 0 {
		return nil
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	stmt, err := tx.PrepareContext(ctx, `
		INSERT INTO mail_messages (
			id, user_id, account_id, folder, uid, message_id, subject, from_name,
			from_address, to_addresses, snippet, body_text, body_html, received_at,
			is_read, is_starred, has_attachments, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(account_id, folder, uid) DO UPDATE SET
			subject = excluded.subject,
			from_name = excluded.from_name,
			from_address = excluded.from_address,
			to_addresses = excluded.to_addresses,
			snippet = excluded.snippet,
			body_text = CASE WHEN excluded.body_text != '' THEN excluded.body_text ELSE mail_messages.body_text END,
			body_html = CASE WHEN excluded.body_html != '' THEN excluded.body_html ELSE mail_messages.body_html END,
			is_read = excluded.is_read,
			is_starred = excluded.is_starred,
			has_attachments = excluded.has_attachments`)
	if err != nil {
		_ = tx.Rollback()
		return err
	}
	defer stmt.Close()

	now := time.Now().UTC()
	for _, m := range msgs {
		toJSON, _ := json.Marshal(m.ToAddresses)
		if m.CreatedAt.IsZero() {
			m.CreatedAt = now
		}
		if _, err := stmt.ExecContext(ctx,
			m.ID, m.UserID, m.AccountID, m.Folder, int64(m.UID), m.MessageID, m.Subject,
			m.FromName, m.FromAddress, string(toJSON), m.Snippet, m.BodyText, m.BodyHTML,
			m.ReceivedAt.UTC(), boolToInt(m.IsRead), boolToInt(m.IsStarred),
			boolToInt(m.HasAttachments), m.CreatedAt,
		); err != nil {
			_ = tx.Rollback()
			return err
		}
	}
	return tx.Commit()
}

func buildMailWhereClause(userID string, q MailQuery) (string, []any) {
	clauses := []string{"m.user_id = ?"}
	args := []any{userID}

	if len(q.AccountIDs) > 0 {
		placeholders := make([]string, len(q.AccountIDs))
		for i, id := range q.AccountIDs {
			placeholders[i] = "?"
			args = append(args, id)
		}
		clauses = append(clauses, "m.account_id IN ("+strings.Join(placeholders, ",")+")")
	}
	if q.Folder != "" {
		clauses = append(clauses, "m.folder = ?")
		args = append(args, q.Folder)
	}
	if q.FromContains != "" {
		pat := "%" + escapeLike(strings.ToLower(q.FromContains)) + "%"
		clauses = append(clauses, "(LOWER(m.from_name) LIKE ? ESCAPE '\\' OR LOWER(m.from_address) LIKE ? ESCAPE '\\')")
		args = append(args, pat, pat)
	}
	if q.SubjectContains != "" {
		pat := "%" + escapeLike(strings.ToLower(q.SubjectContains)) + "%"
		clauses = append(clauses, "LOWER(m.subject) LIKE ? ESCAPE '\\'")
		args = append(args, pat)
	}
	if q.Query != "" {
		pat := "%" + escapeLike(strings.ToLower(q.Query)) + "%"
		clauses = append(clauses, "(LOWER(m.subject) LIKE ? ESCAPE '\\' OR LOWER(m.from_name) LIKE ? ESCAPE '\\' OR LOWER(m.from_address) LIKE ? ESCAPE '\\' OR LOWER(m.snippet) LIKE ? ESCAPE '\\' OR LOWER(m.body_text) LIKE ? ESCAPE '\\')")
		args = append(args, pat, pat, pat, pat, pat)
	}
	if q.OnlyUnread {
		clauses = append(clauses, "m.is_read = 0")
	}
	if q.OnlyStarred {
		clauses = append(clauses, "m.is_starred = 1")
	}
	if q.Since != nil {
		clauses = append(clauses, "m.received_at >= ?")
		args = append(args, q.Since.UTC())
	}
	return strings.Join(clauses, " AND "), args
}

func scanMailMessage(scanner interface{ Scan(...any) error }, includeBody bool) (*MailMessage, error) {
	var m MailMessage
	var uidInt int64
	var toJSON string
	var readInt, starInt, attachInt int
	var err error
	if includeBody {
		err = scanner.Scan(
			&m.ID, &m.UserID, &m.AccountID, &m.AccountLabel, &m.AccountColor,
			&m.Folder, &uidInt, &m.MessageID, &m.Subject, &m.FromName, &m.FromAddress,
			&toJSON, &m.Snippet, &m.BodyText, &m.BodyHTML, &m.ReceivedAt,
			&readInt, &starInt, &attachInt, &m.CreatedAt,
		)
	} else {
		err = scanner.Scan(
			&m.ID, &m.UserID, &m.AccountID, &m.AccountLabel, &m.AccountColor,
			&m.Folder, &uidInt, &m.MessageID, &m.Subject, &m.FromName, &m.FromAddress,
			&toJSON, &m.Snippet, &m.ReceivedAt,
			&readInt, &starInt, &attachInt, &m.CreatedAt,
		)
	}
	if err != nil {
		return nil, err
	}
	m.UID = uint32(uidInt)
	m.IsRead = readInt != 0
	m.IsStarred = starInt != 0
	m.HasAttachments = attachInt != 0
	if err := json.Unmarshal([]byte(toJSON), &m.ToAddresses); err != nil {
		m.ToAddresses = []string{}
	}
	return &m, nil
}

func (s *SQLiteStore) ListMailMessages(ctx context.Context, userID string, q MailQuery) ([]*MailMessage, error) {
	limit := q.Limit
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	offset := q.Offset
	if offset < 0 {
		offset = 0
	}
	where, args := buildMailWhereClause(userID, q)
	args = append(args, limit, offset)

	rows, err := s.DB.QueryContext(ctx, fmt.Sprintf(`
		SELECT
			m.id, m.user_id, m.account_id, COALESCE(a.label, ''), COALESCE(a.color, '#3B82F6'),
			m.folder, m.uid, m.message_id, m.subject, m.from_name, m.from_address,
			m.to_addresses, m.snippet, m.received_at, m.is_read, m.is_starred,
			m.has_attachments, m.created_at
		FROM mail_messages m
		LEFT JOIN mail_accounts a ON a.id = m.account_id
		WHERE %s
		ORDER BY m.received_at DESC
		LIMIT ? OFFSET ?`, where), args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	msgs := make([]*MailMessage, 0)
	for rows.Next() {
		m, err := scanMailMessage(rows, false)
		if err != nil {
			return nil, err
		}
		msgs = append(msgs, m)
	}
	return msgs, rows.Err()
}

func (s *SQLiteStore) GetMailMessage(ctx context.Context, userID, messageID string) (*MailMessage, error) {
	row := s.DB.QueryRowContext(ctx, `
		SELECT
			m.id, m.user_id, m.account_id, COALESCE(a.label, ''), COALESCE(a.color, '#3B82F6'),
			m.folder, m.uid, m.message_id, m.subject, m.from_name, m.from_address,
			m.to_addresses, m.snippet, m.body_text, m.body_html, m.received_at,
			m.is_read, m.is_starred, m.has_attachments, m.created_at
		FROM mail_messages m
		LEFT JOIN mail_accounts a ON a.id = m.account_id
		WHERE m.user_id = ? AND m.id = ?`, userID, messageID)
	return scanMailMessage(row, true)
}

func (s *SQLiteStore) UpdateMailMessageFlags(ctx context.Context, userID, messageID string, isRead, isStarred *bool) error {
	sets := []string{}
	args := []any{}
	if isRead != nil {
		sets = append(sets, "is_read = ?")
		args = append(args, boolToInt(*isRead))
	}
	if isStarred != nil {
		sets = append(sets, "is_starred = ?")
		args = append(args, boolToInt(*isStarred))
	}
	if len(sets) == 0 {
		return nil
	}
	args = append(args, messageID, userID)
	res, err := s.DB.ExecContext(ctx, fmt.Sprintf(`
		UPDATE mail_messages SET %s WHERE id = ? AND user_id = ?`, strings.Join(sets, ", ")), args...)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return sql.ErrNoRows
	}
	return nil
}

func (s *SQLiteStore) ListMailFolders(ctx context.Context, userID, accountID string) ([]string, error) {
	query := `SELECT DISTINCT folder FROM mail_messages WHERE user_id = ?`
	args := []any{userID}
	if accountID != "" {
		query += ` AND account_id = ?`
		args = append(args, accountID)
	}
	query += ` ORDER BY folder ASC`
	rows, err := s.DB.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	folders := make([]string, 0)
	for rows.Next() {
		var f string
		if err := rows.Scan(&f); err != nil {
			return nil, err
		}
		folders = append(folders, f)
	}
	return folders, rows.Err()
}

func (s *SQLiteStore) CreateMailFilter(ctx context.Context, f *MailFilter) error {
	now := time.Now().UTC()
	if f.Color == "" {
		f.Color = "#6366F1"
	}
	if f.AccountIDs == nil {
		f.AccountIDs = []string{}
	}
	f.CreatedAt = now
	f.UpdatedAt = now
	accJSON, _ := json.Marshal(f.AccountIDs)
	_, err := s.DB.ExecContext(ctx, `
		INSERT INTO mail_filters (
			id, user_id, name, color, account_ids, folder, from_contains,
			subject_contains, query, only_unread, only_starred, show_in_feed,
			sort_order, condition, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		f.ID, f.UserID, f.Name, f.Color, string(accJSON), f.Folder, f.FromContains,
		f.SubjectContains, f.Query, boolToInt(f.OnlyUnread), boolToInt(f.OnlyStarred),
		boolToInt(f.ShowInFeed), f.SortOrder, conditionText(f.Condition), f.CreatedAt, f.UpdatedAt,
	)
	return err
}

// conditionText stores an empty condition as "" (not the JSON literal null).
func conditionText(c json.RawMessage) string {
	if len(c) == 0 || string(c) == "null" {
		return ""
	}
	return string(c)
}

func scanMailFilter(scanner interface{ Scan(...any) error }) (*MailFilter, error) {
	var f MailFilter
	var accJSON string
	var unreadInt, starredInt, feedInt int
	var condText string
	if err := scanner.Scan(
		&f.ID, &f.UserID, &f.Name, &f.Color, &accJSON, &f.Folder, &f.FromContains,
		&f.SubjectContains, &f.Query, &unreadInt, &starredInt, &feedInt,
		&f.SortOrder, &condText, &f.CreatedAt, &f.UpdatedAt,
	); err != nil {
		return nil, err
	}
	if condText != "" {
		f.Condition = json.RawMessage(condText)
	}
	f.OnlyUnread = unreadInt != 0
	f.OnlyStarred = starredInt != 0
	f.ShowInFeed = feedInt != 0
	if err := json.Unmarshal([]byte(accJSON), &f.AccountIDs); err != nil {
		f.AccountIDs = []string{}
	}
	return &f, nil
}

func (s *SQLiteStore) ListMailFilters(ctx context.Context, userID string) ([]*MailFilter, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT id, user_id, name, color, account_ids, folder, from_contains,
			subject_contains, query, only_unread, only_starred, show_in_feed,
			sort_order, condition, created_at, updated_at
		FROM mail_filters
		WHERE user_id = ?
		ORDER BY sort_order ASC, created_at ASC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	filters := make([]*MailFilter, 0)
	for rows.Next() {
		f, err := scanMailFilter(rows)
		if err != nil {
			return nil, err
		}
		filters = append(filters, f)
	}
	return filters, rows.Err()
}

func (s *SQLiteStore) GetMailFilter(ctx context.Context, userID, filterID string) (*MailFilter, error) {
	row := s.DB.QueryRowContext(ctx, `
		SELECT id, user_id, name, color, account_ids, folder, from_contains,
			subject_contains, query, only_unread, only_starred, show_in_feed,
			sort_order, condition, created_at, updated_at
		FROM mail_filters
		WHERE user_id = ? AND id = ?`, userID, filterID)
	return scanMailFilter(row)
}

func (s *SQLiteStore) UpdateMailFilter(ctx context.Context, f *MailFilter) error {
	f.UpdatedAt = time.Now().UTC()
	if f.AccountIDs == nil {
		f.AccountIDs = []string{}
	}
	accJSON, _ := json.Marshal(f.AccountIDs)
	res, err := s.DB.ExecContext(ctx, `
		UPDATE mail_filters
		SET name = ?, color = ?, account_ids = ?, folder = ?, from_contains = ?,
			subject_contains = ?, query = ?, only_unread = ?, only_starred = ?,
			show_in_feed = ?, sort_order = ?, condition = ?, updated_at = ?
		WHERE id = ? AND user_id = ?`,
		f.Name, f.Color, string(accJSON), f.Folder, f.FromContains, f.SubjectContains,
		f.Query, boolToInt(f.OnlyUnread), boolToInt(f.OnlyStarred), boolToInt(f.ShowInFeed),
		f.SortOrder, conditionText(f.Condition), f.UpdatedAt, f.ID, f.UserID,
	)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return sql.ErrNoRows
	}
	return nil
}

func (s *SQLiteStore) DeleteMailFilter(ctx context.Context, userID, filterID string) error {
	res, err := s.DB.ExecContext(ctx, `DELETE FROM mail_filters WHERE id = ? AND user_id = ?`, filterID, userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return sql.ErrNoRows
	}
	return nil
}

// ListMailFeed evaluates saved filters with show_in_feed=1 (or a specific FilterID),
// deduplicates matching messages, and attaches all matching filter badges.
func (s *SQLiteStore) ListMailFeed(ctx context.Context, userID string, q MailFeedQuery) ([]*MailFeedItem, error) {
	allFilters, err := s.ListMailFilters(ctx, userID)
	if err != nil {
		return nil, err
	}
	activeFilters := make([]*MailFilter, 0)
	for _, f := range allFilters {
		if q.FilterID != "" {
			if f.ID == q.FilterID {
				activeFilters = append(activeFilters, f)
			}
		} else if f.ShowInFeed {
			activeFilters = append(activeFilters, f)
		}
	}
	if len(activeFilters) == 0 {
		return []*MailFeedItem{}, nil
	}

	limit := q.Limit
	if limit <= 0 || limit > 100 {
		limit = 30
	}

	byID := make(map[string]*MailFeedItem)
	order := make([]string, 0)

	for _, f := range activeFilters {
		mq := MailQuery{
			AccountIDs:      f.AccountIDs,
			Folder:          f.Folder,
			Query:           f.Query,
			FromContains:    f.FromContains,
			SubjectContains: f.SubjectContains,
			OnlyUnread:      f.OnlyUnread || q.UnreadOnly,
			OnlyStarred:     f.OnlyStarred,
			Since:           q.Since,
			Limit:           limit,
		}
		msgs, err := s.ListMailMessages(ctx, userID, mq)
		if err != nil {
			return nil, err
		}
		badge := MailFilterBadge{ID: f.ID, Name: f.Name, Color: f.Color}
		for _, m := range msgs {
			item, exists := byID[m.ID]
			if !exists {
				item = &MailFeedItem{
					MailMessage:    *m,
					MatchedFilters: []MailFilterBadge{badge},
				}
				byID[m.ID] = item
				order = append(order, m.ID)
			} else {
				item.MatchedFilters = append(item.MatchedFilters, badge)
			}
		}
	}

	result := make([]*MailFeedItem, 0, len(order))
	for _, id := range order {
		result = append(result, byID[id])
	}
	// Sort descending by ReceivedAt
	for i := 1; i < len(result); i++ {
		for j := i; j > 0 && result[j].ReceivedAt.After(result[j-1].ReceivedAt); j-- {
			result[j], result[j-1] = result[j-1], result[j]
		}
	}
	if len(result) > limit {
		result = result[:limit]
	}
	return result, nil
}
