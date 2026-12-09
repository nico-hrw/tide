package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/nicoh/tide/internal/db"
)

func (s *SQLiteStore) initAISchema() error {
	// Backward-compatible column addition for api_tokens.approval_mode
	if !s.columnExists("api_tokens", "approval_mode") {
		if _, err := s.DB.Exec(`ALTER TABLE api_tokens ADD COLUMN approval_mode TEXT NOT NULL DEFAULT '{}'`); err != nil {
			return err
		}
	}

	schema := `
	CREATE TABLE IF NOT EXISTS ai_proposals (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL,
		token_id TEXT NOT NULL,
		batch_id TEXT NOT NULL,
		batch_title TEXT NOT NULL DEFAULT '',
		resource_type TEXT NOT NULL,
		action TEXT NOT NULL,
		target_id TEXT,
		title TEXT NOT NULL DEFAULT '',
		payload TEXT NOT NULL DEFAULT '{}',
		status TEXT NOT NULL DEFAULT 'pending',
		created_at DATETIME NOT NULL,
		resolved_at DATETIME,
		FOREIGN KEY(user_id) REFERENCES users(id)
	);
	CREATE INDEX IF NOT EXISTS idx_ai_proposals_user_status ON ai_proposals(user_id, status, created_at DESC);
	CREATE INDEX IF NOT EXISTS idx_ai_proposals_batch ON ai_proposals(user_id, batch_id);
	CREATE INDEX IF NOT EXISTS idx_ai_proposals_target ON ai_proposals(user_id, target_id, status);

	CREATE TABLE IF NOT EXISTS ai_workspace_keys (
		user_id TEXT NOT NULL,
		workspace TEXT NOT NULL,
		wrapped_wak TEXT NOT NULL,
		key_version INTEGER NOT NULL DEFAULT 1,
		created_at DATETIME NOT NULL,
		updated_at DATETIME NOT NULL,
		PRIMARY KEY(user_id, workspace),
		FOREIGN KEY(user_id) REFERENCES users(id)
	);

	CREATE TABLE IF NOT EXISTS ai_token_workspace_keys (
		token_id TEXT NOT NULL,
		user_id TEXT NOT NULL,
		workspace TEXT NOT NULL,
		wrapped_wak TEXT NOT NULL,
		created_at DATETIME NOT NULL,
		PRIMARY KEY(token_id, workspace),
		FOREIGN KEY(user_id) REFERENCES users(id)
	);
	CREATE INDEX IF NOT EXISTS idx_ai_token_ws_user ON ai_token_workspace_keys(user_id, token_id);

	CREATE TABLE IF NOT EXISTS ai_reports (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL,
		token_id TEXT NOT NULL DEFAULT '',
		report_date TEXT NOT NULL,
		title TEXT NOT NULL,
		summary TEXT NOT NULL DEFAULT '',
		sections TEXT NOT NULL DEFAULT '[]',
		metadata TEXT NOT NULL DEFAULT '{}',
		created_at DATETIME NOT NULL,
		FOREIGN KEY(user_id) REFERENCES users(id)
	);
	CREATE INDEX IF NOT EXISTS idx_ai_reports_user_created ON ai_reports(user_id, created_at DESC);
	`
	_, err := s.DB.Exec(schema)
	return err
}

func (s *SQLiteStore) columnExists(table, column string) bool {
	rows, err := s.DB.Query("PRAGMA table_info(" + table + ")")
	if err != nil {
		return false
	}
	defer rows.Close()
	for rows.Next() {
		var cid int
		var name, ctype string
		var notnull int
		var dfltValue sql.NullString
		var pk int
		if err := rows.Scan(&cid, &name, &ctype, &notnull, &dfltValue, &pk); err == nil {
			if strings.EqualFold(name, column) {
				return true
			}
		}
	}
	return false
}

// --- AI Proposals ---

func (s *SQLiteStore) CreateAIProposal(ctx context.Context, p *db.AIProposal) error {
	payload := p.Payload
	if len(payload) == 0 {
		payload = json.RawMessage("{}")
	}
	_, err := s.DB.ExecContext(ctx, `
		INSERT INTO ai_proposals (id, user_id, token_id, batch_id, batch_title, resource_type, action, target_id, title, payload, status, created_at, resolved_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, p.ID, p.UserID, p.TokenID, p.BatchID, p.BatchTitle, p.ResourceType, p.Action, p.TargetID, p.Title, string(payload), p.Status, p.CreatedAt, p.ResolvedAt)
	return err
}

func (s *SQLiteStore) GetAIProposal(ctx context.Context, id, userID string) (*db.AIProposal, error) {
	row := s.readDB().QueryRowContext(ctx, `
		SELECT id, user_id, token_id, batch_id, batch_title, resource_type, action, target_id, title, payload, status, created_at, resolved_at
		FROM ai_proposals WHERE id = ? AND user_id = ?
	`, id, userID)
	return scanAIProposal(row)
}

func (s *SQLiteStore) ListAIProposals(ctx context.Context, userID, status, resourceType, targetID string) ([]*db.AIProposal, error) {
	query := `
		SELECT id, user_id, token_id, batch_id, batch_title, resource_type, action, target_id, title, payload, status, created_at, resolved_at
		FROM ai_proposals WHERE user_id = ?
	`
	args := []interface{}{userID}
	if status != "" {
		query += ` AND status = ?`
		args = append(args, status)
	}
	if resourceType != "" {
		query += ` AND resource_type = ?`
		args = append(args, resourceType)
	}
	if targetID != "" {
		query += ` AND target_id = ?`
		args = append(args, targetID)
	}
	query += ` ORDER BY created_at DESC LIMIT 200`

	rows, err := s.readDB().QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []*db.AIProposal
	for rows.Next() {
		p, err := scanAIProposal(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, p)
	}
	if list == nil {
		list = []*db.AIProposal{}
	}
	return list, nil
}

func (s *SQLiteStore) ListAIProposalsByBatch(ctx context.Context, userID, batchID, status string) ([]*db.AIProposal, error) {
	query := `
		SELECT id, user_id, token_id, batch_id, batch_title, resource_type, action, target_id, title, payload, status, created_at, resolved_at
		FROM ai_proposals WHERE user_id = ? AND batch_id = ?
	`
	args := []interface{}{userID, batchID}
	if status != "" {
		query += ` AND status = ?`
		args = append(args, status)
	}
	query += ` ORDER BY created_at ASC`

	rows, err := s.readDB().QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []*db.AIProposal
	for rows.Next() {
		p, err := scanAIProposal(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, p)
	}
	if list == nil {
		list = []*db.AIProposal{}
	}
	return list, nil
}

func (s *SQLiteStore) ResolveAIProposal(ctx context.Context, id, userID, status string) error {
	now := time.Now().UTC()
	res, err := s.DB.ExecContext(ctx, `
		UPDATE ai_proposals SET status = ?, resolved_at = ? WHERE id = ? AND user_id = ? AND status = 'pending'
	`, status, now, id, userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

type rowScanner interface {
	Scan(dest ...interface{}) error
}

func scanAIProposal(r rowScanner) (*db.AIProposal, error) {
	var p db.AIProposal
	var payloadStr string
	var targetID sql.NullString
	var resolvedAt sql.NullTime
	if err := r.Scan(&p.ID, &p.UserID, &p.TokenID, &p.BatchID, &p.BatchTitle, &p.ResourceType, &p.Action, &targetID, &p.Title, &payloadStr, &p.Status, &p.CreatedAt, &resolvedAt); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	if targetID.Valid {
		p.TargetID = &targetID.String
	}
	if resolvedAt.Valid {
		t := resolvedAt.Time
		p.ResolvedAt = &t
	}
	p.Payload = json.RawMessage(payloadStr)
	return &p, nil
}

// --- AI Workspace Keys ---

func (s *SQLiteStore) UpsertAIWorkspaceKey(ctx context.Context, k *db.AIWorkspaceKey) error {
	now := time.Now().UTC()
	_, err := s.DB.ExecContext(ctx, `
		INSERT INTO ai_workspace_keys (user_id, workspace, wrapped_wak, key_version, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?)
		ON CONFLICT(user_id, workspace) DO UPDATE SET
			wrapped_wak = excluded.wrapped_wak,
			key_version = excluded.key_version,
			updated_at = excluded.updated_at
	`, k.UserID, k.Workspace, k.WrappedWAK, k.KeyVersion, now, now)
	return err
}

func (s *SQLiteStore) ListAIWorkspaceKeys(ctx context.Context, userID string) ([]*db.AIWorkspaceKey, error) {
	rows, err := s.readDB().QueryContext(ctx, `
		SELECT user_id, workspace, wrapped_wak, key_version, created_at, updated_at
		FROM ai_workspace_keys WHERE user_id = ? ORDER BY workspace ASC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var res []*db.AIWorkspaceKey
	for rows.Next() {
		var k db.AIWorkspaceKey
		if err := rows.Scan(&k.UserID, &k.Workspace, &k.WrappedWAK, &k.KeyVersion, &k.CreatedAt, &k.UpdatedAt); err != nil {
			return nil, err
		}
		res = append(res, &k)
	}
	if res == nil {
		res = []*db.AIWorkspaceKey{}
	}
	return res, nil
}

func (s *SQLiteStore) DeleteAIWorkspaceKey(ctx context.Context, userID, workspace string) error {
	if _, err := s.DB.ExecContext(ctx, `DELETE FROM ai_token_workspace_keys WHERE user_id = ? AND workspace = ?`, userID, workspace); err != nil {
		return err
	}
	res, err := s.DB.ExecContext(ctx, `DELETE FROM ai_workspace_keys WHERE user_id = ? AND workspace = ?`, userID, workspace)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *SQLiteStore) UpsertAITokenWorkspaceKey(ctx context.Context, k *db.AITokenWorkspaceKey) error {
	now := time.Now().UTC()
	_, err := s.DB.ExecContext(ctx, `
		INSERT INTO ai_token_workspace_keys (token_id, user_id, workspace, wrapped_wak, created_at)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(token_id, workspace) DO UPDATE SET
			wrapped_wak = excluded.wrapped_wak
	`, k.TokenID, k.UserID, k.Workspace, k.WrappedWAK, now)
	return err
}

func (s *SQLiteStore) ListAITokenWorkspaceKeys(ctx context.Context, tokenID, userID string) ([]*db.AITokenWorkspaceKey, error) {
	rows, err := s.readDB().QueryContext(ctx, `
		SELECT token_id, user_id, workspace, wrapped_wak, created_at
		FROM ai_token_workspace_keys WHERE token_id = ? AND user_id = ? ORDER BY workspace ASC
	`, tokenID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var res []*db.AITokenWorkspaceKey
	for rows.Next() {
		var k db.AITokenWorkspaceKey
		if err := rows.Scan(&k.TokenID, &k.UserID, &k.Workspace, &k.WrappedWAK, &k.CreatedAt); err != nil {
			return nil, err
		}
		res = append(res, &k)
	}
	if res == nil {
		res = []*db.AITokenWorkspaceKey{}
	}
	return res, nil
}

func (s *SQLiteStore) DeleteAITokenWorkspaceKeysByToken(ctx context.Context, tokenID, userID string) error {
	_, err := s.DB.ExecContext(ctx, `DELETE FROM ai_token_workspace_keys WHERE token_id = ? AND user_id = ?`, tokenID, userID)
	return err
}

// --- AI Reports ---

func (s *SQLiteStore) CreateAIReport(ctx context.Context, r *db.AIReport) error {
	sections := r.Sections
	if len(sections) == 0 {
		sections = json.RawMessage("[]")
	}
	meta := r.Metadata
	if len(meta) == 0 {
		meta = json.RawMessage("{}")
	}
	_, err := s.DB.ExecContext(ctx, `
		INSERT INTO ai_reports (id, user_id, token_id, report_date, title, summary, sections, metadata, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, r.ID, r.UserID, r.TokenID, r.ReportDate, r.Title, r.Summary, string(sections), string(meta), r.CreatedAt)
	return err
}

func (s *SQLiteStore) ListAIReports(ctx context.Context, userID string, limit int) ([]*db.AIReport, error) {
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	rows, err := s.readDB().QueryContext(ctx, `
		SELECT id, user_id, token_id, report_date, title, summary, sections, metadata, created_at
		FROM ai_reports WHERE user_id = ? ORDER BY created_at DESC LIMIT ?
	`, userID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var res []*db.AIReport
	for rows.Next() {
		var rep db.AIReport
		var secStr, metaStr string
		if err := rows.Scan(&rep.ID, &rep.UserID, &rep.TokenID, &rep.ReportDate, &rep.Title, &rep.Summary, &secStr, &metaStr, &rep.CreatedAt); err != nil {
			return nil, err
		}
		rep.Sections = json.RawMessage(secStr)
		rep.Metadata = json.RawMessage(metaStr)
		res = append(res, &rep)
	}
	if res == nil {
		res = []*db.AIReport{}
	}
	return res, nil
}

func (s *SQLiteStore) DeleteAIReport(ctx context.Context, id, userID string) error {
	res, err := s.DB.ExecContext(ctx, `DELETE FROM ai_reports WHERE id = ? AND user_id = ?`, id, userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}
