package store

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/nicoh/tide/internal/db"
)

// MaxActivitiesPerUser caps the stored feed per account; the oldest entries are dropped beyond it.
const MaxActivitiesPerUser = 5000

const activitiesSchema = `
CREATE TABLE IF NOT EXISTS activities (
	id TEXT PRIMARY KEY,
	user_id TEXT NOT NULL,
	source TEXT NOT NULL,
	source_label TEXT NOT NULL DEFAULT '',
	external_id TEXT NOT NULL DEFAULT '',
	type TEXT NOT NULL,
	category TEXT NOT NULL DEFAULT 'other',
	title TEXT NOT NULL,
	summary TEXT NOT NULL DEFAULT '',
	body TEXT NOT NULL DEFAULT '',
	body_format TEXT NOT NULL DEFAULT 'text',
	actor TEXT NOT NULL DEFAULT '',
	actor_id TEXT NOT NULL DEFAULT '',
	actor_name TEXT NOT NULL DEFAULT '',
	actor_email TEXT NOT NULL DEFAULT '',
	participants TEXT NOT NULL DEFAULT '[]',
	occurred_at DATETIME NOT NULL,
	created_at DATETIME NOT NULL,
	updated_at DATETIME NOT NULL,
	importance TEXT NOT NULL DEFAULT 'normal',
	is_read INTEGER NOT NULL DEFAULT 0,
	read_at DATETIME,
	archived INTEGER NOT NULL DEFAULT 0,
	expires_at DATETIME,
	links TEXT NOT NULL DEFAULT '[]',
	attachments TEXT NOT NULL DEFAULT '[]',
	tags TEXT NOT NULL DEFAULT '[]',
	group_key TEXT NOT NULL DEFAULT '',
	safe TEXT NOT NULL DEFAULT '',
	data TEXT NOT NULL DEFAULT '',
	FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_activities_external ON activities(user_id, source, external_id) WHERE external_id != '';
CREATE INDEX IF NOT EXISTS idx_activities_user_time ON activities(user_id, occurred_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_activities_user_source ON activities(user_id, source, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_activities_user_read ON activities(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_activities_user_group ON activities(user_id, group_key) WHERE group_key != '';
`

// initActivitiesSchema creates the activity feed table. It only adds a new table and is safe to run on every start.
func (s *SQLiteStore) initActivitiesSchema() error {
	if _, err := s.DB.Exec(activitiesSchema); err != nil {
		return fmt.Errorf("failed to create activities schema: %w", err)
	}
	return nil
}

// ActivityFilter holds the query options of ListActivities. Empty fields do not filter.
type ActivityFilter struct {
	Sources        []string  // plugin ids
	Types          []string  // exact types or "mail.*" prefixes
	Categories     []string  // message, event, note, task, file, system, other
	Importance     string    // low, normal, high
	Unread         *bool     // true = only unread, false = only read
	IncludeRead    bool      // unused when Unread is set
	Archived       *bool     // nil = hide archived
	Tag            string    // exact tag
	Actor          string    // id (exact) or name/email (contains)
	GroupKey       string    // exact
	Safe           string    // exact workspace
	HasAttachments *bool     // true = only entries with attachments
	Search         string    // substring of title, summary, body or actor
	From           time.Time // occurred_at >= From
	To             time.Time // occurred_at <= To
	Before         string    // opaque cursor from a previous page
	Limit          int       // default 50, max 200
}

// ActivityPage is one page of results. NextCursor is empty on the last page.
type ActivityPage struct {
	Items       []*db.Activity
	NextCursor  string
	UnreadCount int
}

const activitySelectColumns = `
	id, user_id, source, source_label, external_id, type, category,
	title, summary, body, body_format,
	actor, participants,
	occurred_at, created_at, updated_at, importance, is_read, read_at, archived, expires_at,
	links, attachments, tags, group_key, safe, data`

func scanActivity(scanner interface {
	Scan(dest ...interface{}) error
}) (*db.Activity, error) {
	var (
		a                                    db.Activity
		actorJSON, participantsJSON          string
		linksJSON, attachmentsJSON, tagsJSON string
		dataJSON                             string
		isRead, archived                     int
		readAt, expiresAt                    sql.NullTime
	)
	err := scanner.Scan(
		&a.ID, &a.UserID, &a.Source, &a.SourceLabel, &a.ExternalID, &a.Type, &a.Category,
		&a.Title, &a.Summary, &a.Body, &a.BodyFormat,
		&actorJSON, &participantsJSON,
		&a.OccurredAt, &a.CreatedAt, &a.UpdatedAt, &a.Importance, &isRead, &readAt, &archived, &expiresAt,
		&linksJSON, &attachmentsJSON, &tagsJSON, &a.GroupKey, &a.Safe, &dataJSON,
	)
	if err != nil {
		return nil, err
	}
	a.Read = isRead == 1
	a.Archived = archived == 1
	if readAt.Valid {
		t := readAt.Time
		a.ReadAt = &t
	}
	if expiresAt.Valid {
		t := expiresAt.Time
		a.ExpiresAt = &t
	}
	if actorJSON != "" {
		var actor db.ActivityActor
		if json.Unmarshal([]byte(actorJSON), &actor) == nil {
			a.Actor = &actor
		}
	}
	_ = json.Unmarshal([]byte(participantsJSON), &a.Participants)
	_ = json.Unmarshal([]byte(linksJSON), &a.Links)
	_ = json.Unmarshal([]byte(attachmentsJSON), &a.Attachments)
	_ = json.Unmarshal([]byte(tagsJSON), &a.Tags)
	if dataJSON != "" {
		a.Data = json.RawMessage(dataJSON)
	}
	return &a, nil
}

func mustJSON(v interface{}, empty string) string {
	b, err := json.Marshal(v)
	if err != nil {
		return empty
	}
	return string(b)
}

func encodeActivityCursor(t time.Time, id string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(t.UTC().Format(time.RFC3339Nano) + "|" + id))
}

func decodeActivityCursor(c string) (time.Time, string, bool) {
	raw, err := base64.RawURLEncoding.DecodeString(c)
	if err != nil {
		return time.Time{}, "", false
	}
	parts := strings.SplitN(string(raw), "|", 2)
	if len(parts) != 2 || parts[1] == "" {
		return time.Time{}, "", false
	}
	t, err := time.Parse(time.RFC3339Nano, parts[0])
	if err != nil {
		return time.Time{}, "", false
	}
	return t.UTC(), parts[1], true
}

// UpsertActivity stores an activity. When a.ExternalID is set and an entry with the same (user, source, external_id)
// exists, that entry is updated in place (its id, created_at and, unless applyRead is set, its read state stay).
// It returns whether a new entry was created. a.ID, CreatedAt, UpdatedAt and the read state are filled in.
func (s *SQLiteStore) UpsertActivity(ctx context.Context, userID string, a *db.Activity, applyRead bool) (bool, error) {
	now := time.Now().UTC()
	a.UserID = userID
	a.OccurredAt = a.OccurredAt.UTC()
	if a.OccurredAt.IsZero() {
		a.OccurredAt = now
	}

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback() }()

	created := true
	if a.ExternalID != "" {
		var (
			existingID string
			createdAt  time.Time
			isRead     int
			readAt     sql.NullTime
			archived   int
		)
		err := tx.QueryRowContext(ctx,
			`SELECT id, created_at, is_read, read_at, archived FROM activities WHERE user_id = ? AND source = ? AND external_id = ?`,
			userID, a.Source, a.ExternalID).Scan(&existingID, &createdAt, &isRead, &readAt, &archived)
		switch {
		case err == nil:
			created = false
			a.ID = existingID
			a.CreatedAt = createdAt
			if !applyRead {
				a.Read = isRead == 1
				a.ReadAt = nil
				if readAt.Valid {
					t := readAt.Time
					a.ReadAt = &t
				}
			}
			a.Archived = a.Archived || archived == 1
		case errors.Is(err, sql.ErrNoRows):
			// new entry
		default:
			return false, err
		}
	}

	if created {
		if a.ID == "" {
			a.ID = uuid.New().String()
		}
		a.CreatedAt = now
	}
	a.UpdatedAt = now
	if a.Read && a.ReadAt == nil {
		a.ReadAt = &now
	}
	if !a.Read {
		a.ReadAt = nil
	}

	actorJSON, actorID, actorName, actorEmail := "", "", "", ""
	if a.Actor != nil {
		actorJSON = mustJSON(a.Actor, "")
		actorID, actorName, actorEmail = a.Actor.ID, strings.ToLower(a.Actor.Name), strings.ToLower(a.Actor.Email)
	}
	data := ""
	if len(a.Data) > 0 {
		data = string(a.Data)
	}
	// The 27 values shared by INSERT and UPDATE, in column order.
	shared := []interface{}{
		a.Source, a.SourceLabel, a.ExternalID, a.Type, a.Category,
		a.Title, a.Summary, a.Body, a.BodyFormat,
		actorJSON, actorID, actorName, actorEmail, mustJSON(nilIfEmptyActors(a.Participants), "[]"),
		a.OccurredAt, a.UpdatedAt, a.Importance, boolToInt(a.Read), a.ReadAt, boolToInt(a.Archived), a.ExpiresAt,
		mustJSON(nilIfEmptyLinks(a.Links), "[]"), mustJSON(nilIfEmptyAttachments(a.Attachments), "[]"),
		mustJSON(nonNilTags(a.Tags), "[]"), a.GroupKey, a.Safe, data,
	}

	if created {
		insertArgs := append([]interface{}{a.ID, userID, a.CreatedAt}, shared...)
		_, err = tx.ExecContext(ctx, `
			INSERT INTO activities (
				id, user_id, created_at,
				source, source_label, external_id, type, category,
				title, summary, body, body_format,
				actor, actor_id, actor_name, actor_email, participants,
				occurred_at, updated_at, importance, is_read, read_at, archived, expires_at,
				links, attachments, tags, group_key, safe, data
			) VALUES (`+strings.TrimSuffix(strings.Repeat("?, ", len(insertArgs)), ", ")+`)`,
			insertArgs...)
	} else {
		updateArgs := append(append([]interface{}{}, shared...), a.ID, userID)
		_, err = tx.ExecContext(ctx, `
			UPDATE activities SET
				source = ?, source_label = ?, external_id = ?, type = ?, category = ?,
				title = ?, summary = ?, body = ?, body_format = ?,
				actor = ?, actor_id = ?, actor_name = ?, actor_email = ?, participants = ?,
				occurred_at = ?, updated_at = ?, importance = ?, is_read = ?, read_at = ?, archived = ?, expires_at = ?,
				links = ?, attachments = ?, tags = ?, group_key = ?, safe = ?, data = ?
			WHERE id = ? AND user_id = ?`, updateArgs...)
	}
	if err != nil {
		return false, err
	}

	if created {
		if _, err := tx.ExecContext(ctx, `
			DELETE FROM activities WHERE user_id = ? AND id IN (
				SELECT id FROM activities WHERE user_id = ? ORDER BY occurred_at DESC, id DESC LIMIT -1 OFFSET ?
			)`, userID, userID, MaxActivitiesPerUser); err != nil {
			return false, err
		}
	}

	if err := tx.Commit(); err != nil {
		return false, err
	}
	return created, nil
}

func nilIfEmptyActors(v []db.ActivityActor) []db.ActivityActor {
	if v == nil {
		return []db.ActivityActor{}
	}
	return v
}

func nilIfEmptyLinks(v []db.ActivityLink) []db.ActivityLink {
	if v == nil {
		return []db.ActivityLink{}
	}
	return v
}

func nilIfEmptyAttachments(v []db.ActivityAttachment) []db.ActivityAttachment {
	if v == nil {
		return []db.ActivityAttachment{}
	}
	return v
}

func nonNilTags(v []string) []string {
	if v == nil {
		return []string{}
	}
	return v
}

// GetActivity fetches one activity of the user.
func (s *SQLiteStore) GetActivity(ctx context.Context, userID, id string) (*db.Activity, error) {
	row := s.readDB().QueryRowContext(ctx,
		"SELECT "+activitySelectColumns+" FROM activities WHERE id = ? AND user_id = ?", id, userID)
	a, err := scanActivity(row)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return a, nil
}

// GetActivityByExternalID fetches an activity by the plugin's own id.
func (s *SQLiteStore) GetActivityByExternalID(ctx context.Context, userID, source, externalID string) (*db.Activity, error) {
	row := s.readDB().QueryRowContext(ctx,
		"SELECT "+activitySelectColumns+" FROM activities WHERE user_id = ? AND source = ? AND external_id = ?",
		userID, source, externalID)
	a, err := scanActivity(row)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return a, nil
}

func inClause(column string, values []string, args *[]interface{}) string {
	marks := make([]string, 0, len(values))
	for _, v := range values {
		marks = append(marks, "?")
		*args = append(*args, v)
	}
	return column + " IN (" + strings.Join(marks, ",") + ")"
}

// ListActivities returns the newest activities first, filtered by f.
func (s *SQLiteStore) ListActivities(ctx context.Context, userID string, f ActivityFilter) (*ActivityPage, error) {
	now := time.Now().UTC()
	var (
		where []string
		args  []interface{}
	)
	where = append(where, "user_id = ?")
	args = append(args, userID)
	where = append(where, "(expires_at IS NULL OR expires_at > ?)")
	args = append(args, now)

	if len(f.Sources) > 0 {
		where = append(where, inClause("source", f.Sources, &args))
	}
	if len(f.Categories) > 0 {
		where = append(where, inClause("category", f.Categories, &args))
	}
	if len(f.Types) > 0 {
		var parts []string
		for _, t := range f.Types {
			if strings.HasSuffix(t, "*") {
				parts = append(parts, `type LIKE ? ESCAPE '\'`)
				args = append(args, escapeLike(strings.TrimSuffix(t, "*"))+"%")
			} else {
				parts = append(parts, "type = ?")
				args = append(args, t)
			}
		}
		where = append(where, "("+strings.Join(parts, " OR ")+")")
	}
	if f.Importance != "" {
		where = append(where, "importance = ?")
		args = append(args, f.Importance)
	}
	if f.Unread != nil {
		if *f.Unread {
			where = append(where, "is_read = 0")
		} else {
			where = append(where, "is_read = 1")
		}
	}
	if f.Archived == nil || !*f.Archived {
		where = append(where, "archived = 0")
	}
	if f.Tag != "" {
		where = append(where, `tags LIKE ? ESCAPE '\'`)
		args = append(args, `%"`+escapeLike(f.Tag)+`"%`)
	}
	if f.Actor != "" {
		needle := strings.ToLower(strings.TrimSpace(f.Actor))
		where = append(where, `(actor_id = ? OR actor_name LIKE ? ESCAPE '\' OR actor_email LIKE ? ESCAPE '\')`)
		like := "%" + escapeLike(needle) + "%"
		args = append(args, strings.TrimSpace(f.Actor), like, like)
	}
	if f.GroupKey != "" {
		where = append(where, "group_key = ?")
		args = append(args, f.GroupKey)
	}
	if f.Safe != "" {
		where = append(where, "safe = ?")
		args = append(args, f.Safe)
	}
	if f.HasAttachments != nil {
		if *f.HasAttachments {
			where = append(where, "attachments != '[]'")
		} else {
			where = append(where, "attachments = '[]'")
		}
	}
	if q := strings.ToLower(strings.TrimSpace(f.Search)); q != "" {
		like := "%" + escapeLike(q) + "%"
		where = append(where, `(LOWER(title) LIKE ? ESCAPE '\' OR LOWER(summary) LIKE ? ESCAPE '\' OR LOWER(body) LIKE ? ESCAPE '\' OR actor_name LIKE ? ESCAPE '\' OR actor_email LIKE ? ESCAPE '\')`)
		args = append(args, like, like, like, like, like)
	}
	if !f.From.IsZero() {
		where = append(where, "occurred_at >= ?")
		args = append(args, f.From.UTC())
	}
	if !f.To.IsZero() {
		where = append(where, "occurred_at <= ?")
		args = append(args, f.To.UTC())
	}
	if f.Before != "" {
		t, id, ok := decodeActivityCursor(f.Before)
		if !ok {
			return nil, fmt.Errorf("invalid cursor")
		}
		where = append(where, "(occurred_at < ? OR (occurred_at = ? AND id < ?))")
		args = append(args, t, t, id)
	}

	limit := f.Limit
	if limit <= 0 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}

	query := "SELECT " + activitySelectColumns + " FROM activities WHERE " + strings.Join(where, " AND ") +
		" ORDER BY occurred_at DESC, id DESC LIMIT ?"
	rows, err := s.readDB().QueryContext(ctx, query, append(args, limit+1)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	page := &ActivityPage{Items: make([]*db.Activity, 0, limit)}
	for rows.Next() {
		a, err := scanActivity(rows)
		if err != nil {
			return nil, err
		}
		page.Items = append(page.Items, a)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(page.Items) > limit {
		page.Items = page.Items[:limit]
		last := page.Items[limit-1]
		page.NextCursor = encodeActivityCursor(last.OccurredAt, last.ID)
	}

	if err := s.readDB().QueryRowContext(ctx,
		`SELECT COUNT(*) FROM activities WHERE user_id = ? AND is_read = 0 AND archived = 0 AND (expires_at IS NULL OR expires_at > ?)`,
		userID, now).Scan(&page.UnreadCount); err != nil {
		return nil, err
	}
	return page, nil
}

// ListActivitySources summarises the feed per source for the filter bar.
func (s *SQLiteStore) ListActivitySources(ctx context.Context, userID string) ([]db.ActivitySourceSummary, error) {
	rows, err := s.readDB().QueryContext(ctx, `
		SELECT source, MAX(source_label), COUNT(*), SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END), MAX(occurred_at)
		FROM activities
		WHERE user_id = ? AND archived = 0 AND (expires_at IS NULL OR expires_at > ?)
		GROUP BY source
		ORDER BY MAX(occurred_at) DESC`, userID, time.Now().UTC())
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]db.ActivitySourceSummary, 0)
	for rows.Next() {
		var (
			row  db.ActivitySourceSummary
			last string
		)
		if err := rows.Scan(&row.Source, &row.SourceLabel, &row.Count, &row.UnreadCount, &last); err != nil {
			return nil, err
		}
		row.LastOccurredAt = parseSQLiteTime(last)
		out = append(out, row)
	}
	return out, rows.Err()
}

func parseSQLiteTime(raw string) time.Time {
	layouts := []string{
		"2006-01-02 15:04:05.999999999 -0700 MST",
		"2006-01-02 15:04:05.999999999-07:00",
		"2006-01-02T15:04:05.999999999Z07:00",
		"2006-01-02 15:04:05",
	}
	for _, l := range layouts {
		if t, err := time.Parse(l, raw); err == nil {
			return t.UTC()
		}
	}
	return time.Time{}
}

// SetActivityState changes the read/archived state of one activity. nil leaves a field as it is.
func (s *SQLiteStore) SetActivityState(ctx context.Context, userID, id string, read, archived *bool) (*db.Activity, error) {
	now := time.Now().UTC()
	var sets []string
	var args []interface{}
	if read != nil {
		sets = append(sets, "is_read = ?")
		args = append(args, boolToInt(*read))
		if *read {
			sets = append(sets, "read_at = ?")
			args = append(args, now)
		} else {
			sets = append(sets, "read_at = NULL")
		}
	}
	if archived != nil {
		sets = append(sets, "archived = ?")
		args = append(args, boolToInt(*archived))
	}
	if len(sets) == 0 {
		return s.GetActivity(ctx, userID, id)
	}
	sets = append(sets, "updated_at = ?")
	args = append(args, now, id, userID)
	res, err := s.DB.ExecContext(ctx, "UPDATE activities SET "+strings.Join(sets, ", ")+" WHERE id = ? AND user_id = ?", args...)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, ErrNotFound
	}
	return s.GetActivity(ctx, userID, id)
}

// MarkActivitiesRead marks entries as read. With ids it marks those; otherwise every unread entry that
// matches source (optional) and occurred before the given time (optional). It returns how many changed.
func (s *SQLiteStore) MarkActivitiesRead(ctx context.Context, userID string, ids []string, source string, before time.Time) (int64, error) {
	now := time.Now().UTC()
	where := []string{"user_id = ?", "is_read = 0"}
	args := []interface{}{now, now, userID}
	if len(ids) > 0 {
		where = append(where, inClause("id", ids, &args))
	}
	if source != "" {
		where = append(where, "source = ?")
		args = append(args, source)
	}
	if !before.IsZero() {
		where = append(where, "occurred_at <= ?")
		args = append(args, before.UTC())
	}
	res, err := s.DB.ExecContext(ctx,
		"UPDATE activities SET is_read = 1, read_at = ?, updated_at = ? WHERE "+strings.Join(where, " AND "), args...)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// DeleteActivity removes one activity by id.
func (s *SQLiteStore) DeleteActivity(ctx context.Context, userID, id string) error {
	res, err := s.DB.ExecContext(ctx, "DELETE FROM activities WHERE id = ? AND user_id = ?", id, userID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

// DeleteActivityByExternalID removes the activity a plugin reported under (source, external_id).
// It returns the removed id so callers can broadcast it.
func (s *SQLiteStore) DeleteActivityByExternalID(ctx context.Context, userID, source, externalID string) (string, error) {
	a, err := s.GetActivityByExternalID(ctx, userID, source, externalID)
	if err != nil {
		return "", err
	}
	if err := s.DeleteActivity(ctx, userID, a.ID); err != nil {
		return "", err
	}
	return a.ID, nil
}

// SetActivityReadByExternalID sets the read state of the activity a plugin reported under (source, external_id).
// It returns ErrNotFound when there is none.
func (s *SQLiteStore) SetActivityReadByExternalID(ctx context.Context, userID, source, externalID string, read bool) (*db.Activity, error) {
	a, err := s.GetActivityByExternalID(ctx, userID, source, externalID)
	if err != nil {
		return nil, err
	}
	if a.Read == read {
		return a, nil
	}
	return s.SetActivityState(ctx, userID, a.ID, &read, nil)
}

// DeleteActivitiesByGroup removes every activity of a source that carries the given group_key and returns their ids.
func (s *SQLiteStore) DeleteActivitiesByGroup(ctx context.Context, userID, source, groupKey string) ([]string, error) {
	rows, err := s.DB.QueryContext(ctx,
		`SELECT id FROM activities WHERE user_id = ? AND source = ? AND group_key = ?`, userID, source, groupKey)
	if err != nil {
		return nil, err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return nil, err
		}
		ids = append(ids, id)
	}
	rows.Close()
	if len(ids) == 0 {
		return nil, nil
	}
	if _, err := s.DB.ExecContext(ctx,
		`DELETE FROM activities WHERE user_id = ? AND source = ? AND group_key = ?`, userID, source, groupKey); err != nil {
		return nil, err
	}
	return ids, nil
}
