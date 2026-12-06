package store

import (
	"context"
	"strings"
	"time"
)

// --- Push devices (FCM registration tokens) ---
//
// push_devices maps a device token to the user it was registered for. A token is unique: registering it
// again for another user moves it there (a shared phone after a user switch). Tokens that FCM reports as
// unregistered are deleted by the sender.

// UpsertPushDevice stores a device token for a user, or moves an existing token to that user.
func (s *SQLiteStore) UpsertPushDevice(ctx context.Context, userID, token, platform string) error {
	now := time.Now().UTC()
	_, err := s.DB.ExecContext(ctx, `
		INSERT INTO push_devices (token, user_id, platform, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(token) DO UPDATE SET user_id = excluded.user_id, platform = excluded.platform, updated_at = excluded.updated_at`,
		token, userID, platform, now, now)
	return err
}

// DeletePushDevice removes one of a user's tokens. It reports whether a row was removed.
func (s *SQLiteStore) DeletePushDevice(ctx context.Context, userID, token string) (bool, error) {
	res, err := s.DB.ExecContext(ctx, `DELETE FROM push_devices WHERE token = ? AND user_id = ?`, token, userID)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}

// ListPushTokens returns all device tokens registered for a user.
func (s *SQLiteStore) ListPushTokens(ctx context.Context, userID string) ([]string, error) {
	rows, err := s.readDB().QueryContext(ctx, `SELECT token FROM push_devices WHERE user_id = ? ORDER BY created_at`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var t string
		if err := rows.Scan(&t); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// DeletePushTokens removes tokens of any user (used when FCM reports them as invalid).
func (s *SQLiteStore) DeletePushTokens(ctx context.Context, tokens []string) error {
	if len(tokens) == 0 {
		return nil
	}
	placeholders := strings.TrimSuffix(strings.Repeat("?,", len(tokens)), ",")
	args := make([]interface{}, len(tokens))
	for i, t := range tokens {
		args[i] = t
	}
	_, err := s.DB.ExecContext(ctx, `DELETE FROM push_devices WHERE token IN (`+placeholders+`)`, args...)
	return err
}
