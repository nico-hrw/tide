package store

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"time"

	"github.com/nicoh/tide/internal/db"
	_ "modernc.org/sqlite" // Register modernc.org/sqlite driver
)

// SQLiteStore implements the database interface using SQLite.
type SQLiteStore struct {
	DB     *sql.DB // Writer connection pool (MaxOpenConns: 1)
	reader *sql.DB // Multi-connection reader pool (MaxOpenConns: N)
}

// NewSQLiteStore initializes the SQLite database and runs migrations.
func NewSQLiteStore(dataDir string) (*SQLiteStore, error) {
	if err := os.MkdirAll(dataDir, 0700); err != nil {
		return nil, fmt.Errorf("failed to create data dir: %w", err)
	}

	dbPath := filepath.Join(dataDir, "tide.db")
	dsn := fmt.Sprintf("file:%s?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(ON)&_pragma=temp_store(MEMORY)&_pragma=cache_size(-16000)", dbPath)

	conn, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("failed to open db: %w", err)
	}

	// SQLite-specific optimizations for concurrency
	conn.SetMaxOpenConns(1)
	conn.SetMaxIdleConns(1)
	conn.SetConnMaxLifetime(time.Hour)

	if err := conn.Ping(); err != nil {
		conn.Close()
		return nil, fmt.Errorf("failed to ping db: %w", err)
	}

	numCPU := runtime.NumCPU()
	maxReaders := numCPU * 2
	if maxReaders < 4 {
		maxReaders = 4
	}
	readerDSN := fmt.Sprintf("file:%s?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=query_only(true)&_pragma=foreign_keys(ON)&_pragma=temp_store(MEMORY)&_pragma=cache_size(-16000)", dbPath)
	readerConn, err := sql.Open("sqlite", readerDSN)
	if err != nil {
		conn.Close()
		return nil, fmt.Errorf("failed to open reader db: %w", err)
	}
	readerConn.SetMaxOpenConns(maxReaders)
	readerConn.SetMaxIdleConns(max(2, numCPU))
	readerConn.SetConnMaxLifetime(time.Hour)

	if err := readerConn.Ping(); err != nil {
		readerConn.Close()
		conn.Close()
		return nil, fmt.Errorf("failed to ping reader db: %w", err)
	}

	s := &SQLiteStore{DB: conn, reader: readerConn}
	if err := s.migrate(); err != nil {
		s.Close()
		return nil, fmt.Errorf("migration failed: %w", err)
	}

	return s, nil
}

func (s *SQLiteStore) readDB() *sql.DB {
	if s.reader != nil {
		return s.reader
	}
	return s.DB
}

func (s *SQLiteStore) Close() error {
	var errs []error
	if s.reader != nil {
		if err := s.reader.Close(); err != nil {
			errs = append(errs, err)
		}
	}
	if s.DB != nil {
		if err := s.DB.Close(); err != nil {
			errs = append(errs, err)
		}
	}
	if len(errs) > 0 {
		return fmt.Errorf("failed to close sqlite store: %v", errs)
	}
	return nil
}

func (s *SQLiteStore) migrate() error {
	// 1. Create Tables
	tables := `
	CREATE TABLE IF NOT EXISTS users (
		id TEXT PRIMARY KEY,
		email_blind_index TEXT UNIQUE,
		username_blind_index TEXT,
		phone_blind_index TEXT UNIQUE,
		encrypted_vault BLOB NOT NULL,
		encrypted_pepper BLOB NOT NULL,
		public_key TEXT NOT NULL,
		enabled_extensions TEXT DEFAULT '[]',
		pin_hash TEXT,
		login_code TEXT,
		username TEXT,
		created_at DATETIME NOT NULL
	);

	CREATE TABLE IF NOT EXISTS files (
		id TEXT PRIMARY KEY,
		owner_id TEXT NOT NULL,
		parent_id TEXT,
		type TEXT NOT NULL,
		mime_type TEXT,
		size INTEGER NOT NULL,
		created_at DATETIME NOT NULL,
		updated_at DATETIME NOT NULL,
		blob_path TEXT,
		-- visibility column might be missing in old DBs, handled below
		public_meta JSON,
		secured_meta BLOB,
		FOREIGN KEY(owner_id) REFERENCES users(id)
	);

	CREATE TABLE IF NOT EXISTS file_backups (
		id TEXT PRIMARY KEY,
		file_id TEXT NOT NULL,
		slot_name TEXT NOT NULL,
		encrypted_blob TEXT NOT NULL,
		secured_meta BLOB,
		updated_at DATETIME NOT NULL,
		FOREIGN KEY(file_id) REFERENCES files(id),
		UNIQUE(file_id, slot_name)
	);

    CREATE TABLE IF NOT EXISTS file_shares (
		file_id TEXT NOT NULL,
		user_id TEXT NOT NULL,
		secured_meta BLOB,
		status TEXT DEFAULT 'pending',
		permission TEXT NOT NULL DEFAULT 'view',
		can_reshare INTEGER NOT NULL DEFAULT 0,
		created_at DATETIME NOT NULL,
		PRIMARY KEY (file_id, user_id),
		FOREIGN KEY(file_id) REFERENCES files(id),
		FOREIGN KEY(user_id) REFERENCES users(id)
	);

	CREATE TABLE IF NOT EXISTS links (
		source_id TEXT NOT NULL,
		target_id TEXT NOT NULL,
		type TEXT NOT NULL,
		created_at DATETIME NOT NULL,
		PRIMARY KEY (source_id, target_id),
		FOREIGN KEY(source_id) REFERENCES files(id),
		FOREIGN KEY(target_id) REFERENCES files(id)
	);

	CREATE TABLE IF NOT EXISTS messages (
		id TEXT PRIMARY KEY,
		sender_id TEXT NOT NULL,
		recipient_id TEXT NOT NULL,
		content TEXT NOT NULL,
		status TEXT DEFAULT 'pending',
		created_at DATETIME NOT NULL,
		FOREIGN KEY(sender_id) REFERENCES users(id),
		FOREIGN KEY(recipient_id) REFERENCES users(id)
	);

	CREATE TABLE IF NOT EXISTS contacts (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL,
		contact_id TEXT NOT NULL,
		status TEXT NOT NULL, -- 'pending', 'accepted'
		created_at DATETIME NOT NULL,
		FOREIGN KEY(user_id) REFERENCES users(id),
		FOREIGN KEY(contact_id) REFERENCES users(id),
		UNIQUE(user_id, contact_id)
	);

	CREATE TABLE IF NOT EXISTS tasks (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL,
		encrypted_vault BLOB NOT NULL,
		created_at DATETIME NOT NULL,
		updated_at DATETIME NOT NULL,
		FOREIGN KEY(user_id) REFERENCES users(id)
	);

	CREATE TABLE IF NOT EXISTS profiles (
		user_id TEXT PRIMARY KEY,
		avatar_seed TEXT NOT NULL,
		avatar_style TEXT NOT NULL DEFAULT 'notionists',
		avatar_salt TEXT NOT NULL DEFAULT '',
		bio TEXT NOT NULL,
		title TEXT NOT NULL,
		profile_status INTEGER NOT NULL DEFAULT 0,
		FOREIGN KEY(user_id) REFERENCES users(id)
	);

	CREATE TABLE IF NOT EXISTS api_tokens (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL,
		name TEXT NOT NULL,
		token_hash TEXT NOT NULL UNIQUE,
		token_prefix TEXT NOT NULL,
		scopes TEXT NOT NULL DEFAULT '[]',
		created_at DATETIME NOT NULL,
		expires_at DATETIME,
		last_used_at DATETIME,
		FOREIGN KEY(user_id) REFERENCES users(id)
	);

	CREATE TABLE IF NOT EXISTS quicknotes (
		slug TEXT PRIMARY KEY,
		parent_slug TEXT,
		owner_id TEXT,
		access_mode TEXT NOT NULL DEFAULT 'open',
		title TEXT NOT NULL DEFAULT 'Untitled Quicknote',
		content TEXT NOT NULL DEFAULT '',
		snapshot_iv BLOB,
		snapshot_ciphertext BLOB,
		snapshot_seq_id INTEGER DEFAULT 0,
		created_at DATETIME NOT NULL,
		updated_at DATETIME NOT NULL
	);

	CREATE TABLE IF NOT EXISTS quicknote_access_requests (
		slug TEXT NOT NULL,
		user_id TEXT NOT NULL,
		status TEXT NOT NULL DEFAULT 'pending',
		created_at DATETIME NOT NULL,
		updated_at DATETIME NOT NULL,
		PRIMARY KEY (slug, user_id),
		FOREIGN KEY(slug) REFERENCES quicknotes(slug) ON DELETE CASCADE
	);
	CREATE INDEX IF NOT EXISTS idx_quicknote_access_requests_slug_status ON quicknote_access_requests(slug, status);

	CREATE TABLE IF NOT EXISTS quicknote_wal (
		seq_id INTEGER PRIMARY KEY AUTOINCREMENT,
		slug TEXT NOT NULL,
		key_epoch INTEGER NOT NULL DEFAULT 1,
		iv BLOB NOT NULL,
		ciphertext BLOB NOT NULL,
		created_at INTEGER NOT NULL,
		FOREIGN KEY(slug) REFERENCES quicknotes(slug) ON DELETE CASCADE
	);

	CREATE TABLE IF NOT EXISTS quicknote_files (
		id TEXT PRIMARY KEY,
		slug TEXT NOT NULL,
		name TEXT NOT NULL,
		mime_type TEXT,
		size INTEGER NOT NULL,
		blob_path TEXT NOT NULL,
		created_at DATETIME NOT NULL,
		FOREIGN KEY(slug) REFERENCES quicknotes(slug) ON DELETE CASCADE
	);

	CREATE TABLE IF NOT EXISTS todos (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL,
		title TEXT NOT NULL,
		description TEXT DEFAULT '',
		status TEXT DEFAULT 'todo',
		priority TEXT DEFAULT 'medium',
		due_date TEXT DEFAULT '',
		scheduled_date TEXT DEFAULT '',
		tags TEXT DEFAULT '[]',
		color TEXT DEFAULT '',
		is_completed INTEGER DEFAULT 0,
		completed_at DATETIME,
		folder TEXT DEFAULT '',
		linked_note_id TEXT DEFAULT '',
		recurrence TEXT DEFAULT 'none',
		recurrence_rule TEXT DEFAULT '',
		recurrence_end TEXT DEFAULT '',
		completed_dates TEXT DEFAULT '[]',
		show_in_calendar INTEGER DEFAULT 0,
		is_archived INTEGER DEFAULT 0,
		parent_id TEXT DEFAULT '',
		sort_order INTEGER DEFAULT 0,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		FOREIGN KEY (user_id) REFERENCES users(id)
	);

	CREATE TABLE IF NOT EXISTS user_settings (
		user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
		workspaces TEXT NOT NULL DEFAULT '["main","Archiv"]',
		active_workspaces TEXT NOT NULL DEFAULT '["main"]',
		preferences TEXT NOT NULL DEFAULT '{}',
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);

	CREATE TABLE IF NOT EXISTS mail_accounts (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		label TEXT NOT NULL,
		email TEXT NOT NULL,
		color TEXT NOT NULL DEFAULT '#3B82F6',
		imap_host TEXT NOT NULL,
		imap_port INTEGER NOT NULL DEFAULT 993,
		imap_tls INTEGER NOT NULL DEFAULT 1,
		imap_username TEXT NOT NULL,
		encrypted_password TEXT NOT NULL,
		sync_enabled INTEGER NOT NULL DEFAULT 1,
		last_sync_at DATETIME,
		last_error TEXT NOT NULL DEFAULT '',
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);

	CREATE TABLE IF NOT EXISTS mail_messages (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		account_id TEXT NOT NULL REFERENCES mail_accounts(id) ON DELETE CASCADE,
		folder TEXT NOT NULL DEFAULT 'INBOX',
		uid INTEGER NOT NULL,
		message_id TEXT NOT NULL DEFAULT '',
		subject TEXT NOT NULL DEFAULT '',
		from_name TEXT NOT NULL DEFAULT '',
		from_address TEXT NOT NULL DEFAULT '',
		to_addresses TEXT NOT NULL DEFAULT '[]',
		snippet TEXT NOT NULL DEFAULT '',
		body_text TEXT NOT NULL DEFAULT '',
		body_html TEXT NOT NULL DEFAULT '',
		received_at DATETIME NOT NULL,
		is_read INTEGER NOT NULL DEFAULT 0,
		is_starred INTEGER NOT NULL DEFAULT 0,
		has_attachments INTEGER NOT NULL DEFAULT 0,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(account_id, folder, uid)
	);

	CREATE TABLE IF NOT EXISTS mail_filters (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		name TEXT NOT NULL,
		color TEXT NOT NULL DEFAULT '#6366F1',
		account_ids TEXT NOT NULL DEFAULT '[]',
		folder TEXT NOT NULL DEFAULT '',
		from_contains TEXT NOT NULL DEFAULT '',
		subject_contains TEXT NOT NULL DEFAULT '',
		query TEXT NOT NULL DEFAULT '',
		only_unread INTEGER NOT NULL DEFAULT 0,
		only_starred INTEGER NOT NULL DEFAULT 0,
		show_in_feed INTEGER NOT NULL DEFAULT 1,
		sort_order INTEGER NOT NULL DEFAULT 0,
		condition TEXT NOT NULL DEFAULT '',
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);
	`
	if _, err := s.DB.Exec(tables); err != nil {
		return err
	}
	// Search conditions (rule tree) for saved searches; test-phase schema, so no compatibility shims beyond this.
	if _, err := s.DB.Exec(`ALTER TABLE mail_filters ADD COLUMN condition TEXT NOT NULL DEFAULT ''`); err != nil && !isDuplicateColumnError(err) {
		return fmt.Errorf("failed to add mail_filters.condition: %w", err)
	}

	// 2. Robust Migrations (Handle legacy encrypted_data column by recreation)
	if err := s.handleUserSchemaMigration(); err != nil {
		return fmt.Errorf("failed to migrate users table: %w", err)
	}

	// 3. Deterministic Sequential Migrations (ARC-02)
	if err := s.runDeterministicMigrations(); err != nil {
		return err
	}

	// 4. Create Indices (Now that columns exist)
	indices := `
	CREATE INDEX IF NOT EXISTS idx_files_parent ON files(parent_id);
	CREATE INDEX IF NOT EXISTS idx_files_parent_file ON files(parent_file_id);
	CREATE INDEX IF NOT EXISTS idx_files_owner ON files(owner_id);
	CREATE INDEX IF NOT EXISTS idx_files_visibility ON files(visibility);
	CREATE INDEX IF NOT EXISTS idx_files_blob_path ON files(blob_path) WHERE blob_path IS NOT NULL AND blob_path != '';
	
	CREATE INDEX IF NOT EXISTS idx_links_source ON links(source_id);
	CREATE INDEX IF NOT EXISTS idx_links_target ON links(target_id);

	CREATE INDEX IF NOT EXISTS idx_api_tokens_user ON api_tokens(user_id);
	CREATE INDEX IF NOT EXISTS idx_api_tokens_hash ON api_tokens(token_hash);

	CREATE INDEX IF NOT EXISTS idx_file_shares_user ON file_shares(user_id);
	CREATE INDEX IF NOT EXISTS idx_messages_recipient_created ON messages(recipient_id, created_at);
	CREATE INDEX IF NOT EXISTS idx_messages_sender_recipient_created ON messages(sender_id, recipient_id, created_at);
	CREATE INDEX IF NOT EXISTS idx_contacts_contact_status ON contacts(contact_id, status);
	CREATE INDEX IF NOT EXISTS idx_tasks_user ON tasks(user_id);
	CREATE INDEX IF NOT EXISTS idx_quicknote_wal_slug ON quicknote_wal(slug, seq_id);
	CREATE INDEX IF NOT EXISTS idx_quicknotes_parent_slug ON quicknotes(parent_slug);
	CREATE INDEX IF NOT EXISTS idx_quicknote_files_slug ON quicknote_files(slug);
	CREATE INDEX IF NOT EXISTS idx_todos_user ON todos(user_id);
	CREATE INDEX IF NOT EXISTS idx_todos_due_date ON todos(due_date);
	CREATE INDEX IF NOT EXISTS idx_todos_status ON todos(status);
	CREATE INDEX IF NOT EXISTS idx_todos_priority ON todos(priority);
	CREATE INDEX IF NOT EXISTS idx_todos_created ON todos(created_at);
	CREATE INDEX IF NOT EXISTS idx_files_owner_type_updated ON files(owner_id, type, updated_at DESC);
	CREATE INDEX IF NOT EXISTS idx_files_owner_parent ON files(owner_id, parent_id);
	CREATE INDEX IF NOT EXISTS idx_todos_user_completed_due ON todos(user_id, is_completed, due_date);
	CREATE INDEX IF NOT EXISTS idx_mail_accounts_user ON mail_accounts(user_id);
	CREATE INDEX IF NOT EXISTS idx_mail_messages_user_received ON mail_messages(user_id, received_at DESC);
	CREATE INDEX IF NOT EXISTS idx_mail_messages_account_folder_received ON mail_messages(user_id, account_id, folder, received_at DESC);
	CREATE INDEX IF NOT EXISTS idx_mail_filters_user ON mail_filters(user_id, sort_order);
	`
	if _, err := s.DB.Exec(indices); err != nil {
		return err
	}

	// 5. Activity feed (own table, defined in sqlite_activities.go)
	if err := s.initActivitiesSchema(); err != nil {
		return err
	}
	if err := s.initMailRulesSchema(); err != nil {
		return err
	}
	if err := s.initAISchema(); err != nil {
		return err
	}

	return nil
}

func (s *SQLiteStore) handleUserSchemaMigration() error {
	// Check if legacy column exists
	rows, err := s.DB.Query("PRAGMA table_info(users)")
	if err != nil {
		// Table might not exist yet if this is first run, handled by tables creation above
		return nil
	}
	defer rows.Close()

	hasLegacy := false
	hasEncryptedData := false
	hasLegacyVault := false

	for rows.Next() {
		var cid int
		var name, dtype string
		var notnull, pk int
		var dfltValue interface{}
		if err := rows.Scan(&cid, &name, &dtype, &notnull, &dfltValue, &pk); err != nil {
			return err
		}
		if name == "encrypted_data" {
			hasEncryptedData = true
			hasLegacy = true
		}
		if name == "encrypted_vault" {
			hasLegacyVault = true
		}
	}

	// Check if the table still has the old UNIQUE constraint on username
	var tableSQL string
	err = s.DB.QueryRow("SELECT sql FROM sqlite_schema WHERE type='table' AND name='users'").Scan(&tableSQL)
	if err == nil && strings.Contains(tableSQL, "username_blind_index TEXT UNIQUE") {
		log.Println("CRITICAL MIGRATION: Legacy UNIQUE constraint detected on username_blind_index.")
		hasLegacy = true
	}

	if !hasLegacy {
		// Still try to add new columns if they don't exist (ALTER TABLE is safer for small updates)
		userCols := []string{
			"ALTER TABLE users ADD COLUMN encrypted_vault BLOB",
			"ALTER TABLE users ADD COLUMN encrypted_pepper BLOB",
			"ALTER TABLE users ADD COLUMN enabled_extensions TEXT DEFAULT '[]'",
			"ALTER TABLE users ADD COLUMN pin_hash TEXT",
			"ALTER TABLE users ADD COLUMN login_code TEXT",
			"ALTER TABLE users ADD COLUMN username TEXT",
			// Vault recovery (additive, nullable): a second, client-encrypted wrapping of the private
			// key and one previous generation of encrypted_vault kept by replace-vault.
			"ALTER TABLE users ADD COLUMN recovery_vault TEXT",
			"ALTER TABLE users ADD COLUMN encrypted_vault_prev TEXT",
			"ALTER TABLE users ADD COLUMN recovery_vault_prev TEXT",
			"ALTER TABLE users ADD COLUMN vault_replaced_at INTEGER",
		}
		for _, stmt := range userCols {
			if _, err := s.DB.Exec(stmt); err != nil && !isDuplicateColumnError(err) {
				return fmt.Errorf("failed to migrate users table column: %w", err)
			}
		}
		return nil
	}

	log.Println("CRITICAL MIGRATION: Legacy 'encrypted_data' column detected in 'users' table. Recreating table to ensure schema consistency.")

	// Standard SQLite table recreation pattern
	tx, err := s.DB.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// 1. Rename existing table
	if _, err := tx.Exec("ALTER TABLE users RENAME TO users_old"); err != nil {
		return err
	}

	// 2. Create new table (same as in tables definition)
	newTable := `
	CREATE TABLE users (
		id TEXT PRIMARY KEY,
		email_blind_index TEXT UNIQUE,
		username_blind_index TEXT,
		phone_blind_index TEXT UNIQUE,
		encrypted_vault BLOB NOT NULL,
		encrypted_pepper BLOB NOT NULL,
		public_key TEXT NOT NULL,
		enabled_extensions TEXT DEFAULT '[]',
		pin_hash TEXT,
		login_code TEXT,
		username TEXT,
		created_at DATETIME NOT NULL,
		is_verified INTEGER NOT NULL DEFAULT 0
	);`
	if _, err := tx.Exec(newTable); err != nil {
		return err
	}

	// 3. Move data (Mapping old fields, initializing new ones with empty values since they are broken anyway)
	var copyData string
	if hasLegacyVault && !hasEncryptedData {
		log.Println("CRITICAL MIGRATION: Preserving existing encrypted_vault and encrypted_pepper data.")
		copyData = `
		INSERT INTO users (id, email_blind_index, username_blind_index, phone_blind_index, encrypted_vault, encrypted_pepper, public_key, enabled_extensions, pin_hash, login_code, username, created_at, is_verified)
		SELECT id, email_blind_index, username_blind_index, phone_blind_index, encrypted_vault, encrypted_pepper, public_key, COALESCE(enabled_extensions, '[]'), pin_hash, login_code, '', created_at, 0
		FROM users_old;`
	} else {
		log.Println("CRITICAL MIGRATION: Initializing empty vaults for legacy encrypted_data users.")
		copyData = `
		INSERT INTO users (id, email_blind_index, username_blind_index, phone_blind_index, encrypted_vault, encrypted_pepper, public_key, enabled_extensions, pin_hash, login_code, username, created_at, is_verified)
		SELECT id, email_blind_index, username_blind_index, phone_blind_index, '', '', public_key, COALESCE(enabled_extensions, '[]'), pin_hash, login_code, '', created_at, 0
		FROM users_old;`
	}
	if _, err := tx.Exec(copyData); err != nil {
		return err
	}

	// 4. Drop old table
	if _, err := tx.Exec("DROP TABLE users_old"); err != nil {
		return err
	}

	return tx.Commit()
}

// --- Deterministic Migrations (ARC-02) ---

type schemaMigration struct {
	version int
	name    string
	stmts   []string
}

func isDuplicateColumnError(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "duplicate column name")
}

func (s *SQLiteStore) runDeterministicMigrations() error {
	var currentVersion int
	if err := s.DB.QueryRow("PRAGMA user_version;").Scan(&currentVersion); err != nil {
		return fmt.Errorf("failed to get current database schema user_version: %w", err)
	}

	migrations := []schemaMigration{
		{
			version: 1,
			name:    "file_visibility_and_shares_metadata",
			stmts: []string{
				"ALTER TABLE files ADD COLUMN visibility TEXT DEFAULT 'private'",
				"ALTER TABLE file_shares ADD COLUMN secured_meta BLOB",
				"ALTER TABLE file_shares ADD COLUMN status TEXT DEFAULT 'pending'",
				"ALTER TABLE file_shares ADD COLUMN permission TEXT NOT NULL DEFAULT 'view'",
				"ALTER TABLE file_shares ADD COLUMN can_reshare INTEGER NOT NULL DEFAULT 0",
				"ALTER TABLE messages ADD COLUMN status TEXT DEFAULT 'pending'",
			},
		},
		{
			version: 2,
			name:    "finance_linked_accounts",
			stmts:   []string{},
		},
		{
			version: 3,
			name:    "file_versions_metadata_and_access_keys",
			stmts: []string{
				"ALTER TABLE files ADD COLUMN version INTEGER DEFAULT 1",
				"ALTER TABLE files ADD COLUMN metadata TEXT",
				"ALTER TABLE files ADD COLUMN access_keys TEXT",
			},
		},
		{
			version: 4,
			name:    "user_verification_and_avatar_salt",
			stmts: []string{
				"ALTER TABLE users ADD COLUMN is_verified INTEGER DEFAULT 0",
				"ALTER TABLE profiles ADD COLUMN avatar_salt TEXT NOT NULL DEFAULT ''",
			},
		},
		{
			version: 5,
			name:    "file_backups_v2",
			stmts: []string{
				"ALTER TABLE file_backups ADD COLUMN secured_meta BLOB",
				"ALTER TABLE file_backups ADD COLUMN access_keys TEXT DEFAULT '{}'",
				"ALTER TABLE file_backups ADD COLUMN version INTEGER DEFAULT 1",
			},
		},
		{
			version: 6,
			name:    "yjs_wal_and_crdt_fields",
			stmts: []string{
				`CREATE TABLE IF NOT EXISTS yjs_wal (
					seq_id INTEGER PRIMARY KEY AUTOINCREMENT,
					file_id TEXT NOT NULL,
					key_epoch INTEGER NOT NULL,
					iv BLOB NOT NULL,
					ciphertext BLOB NOT NULL,
					created_at INTEGER NOT NULL,
					FOREIGN KEY(file_id) REFERENCES files(id) ON DELETE CASCADE
				);`,
				"CREATE INDEX IF NOT EXISTS idx_yjs_wal_file_seq ON yjs_wal(file_id, seq_id);",
				"ALTER TABLE files ADD COLUMN parent_file_id TEXT REFERENCES files(id) ON DELETE CASCADE",
				"ALTER TABLE files ADD COLUMN key_epoch INTEGER NOT NULL DEFAULT 1",
				"ALTER TABLE files ADD COLUMN snapshot_seq_id INTEGER NOT NULL DEFAULT 0",
				"ALTER TABLE files ADD COLUMN snapshot_iv BLOB",
				"ALTER TABLE files ADD COLUMN content BLOB",
			},
		},
		{
			version: 7,
			name:    "quicknotes_and_wal",
			stmts: []string{
				`CREATE TABLE IF NOT EXISTS quicknotes (
					slug TEXT PRIMARY KEY,
					title TEXT NOT NULL DEFAULT 'Untitled Quicknote',
					content TEXT NOT NULL DEFAULT '',
					snapshot_iv BLOB,
					snapshot_ciphertext BLOB,
					snapshot_seq_id INTEGER DEFAULT 0,
					created_at DATETIME NOT NULL,
					updated_at DATETIME NOT NULL
				);`,
				`CREATE TABLE IF NOT EXISTS quicknote_wal (
					seq_id INTEGER PRIMARY KEY AUTOINCREMENT,
					slug TEXT NOT NULL,
					key_epoch INTEGER NOT NULL DEFAULT 1,
					iv BLOB NOT NULL,
					ciphertext BLOB NOT NULL,
					created_at INTEGER NOT NULL,
					FOREIGN KEY(slug) REFERENCES quicknotes(slug) ON DELETE CASCADE
				);`,
				"CREATE INDEX IF NOT EXISTS idx_quicknote_wal_slug ON quicknote_wal(slug, seq_id);",
			},
		},
		{
			version: 8,
			name:    "quicknotes_parent_slug",
			stmts: []string{
				"ALTER TABLE quicknotes ADD COLUMN parent_slug TEXT;",
				"CREATE INDEX IF NOT EXISTS idx_quicknotes_parent_slug ON quicknotes(parent_slug);",
			},
		},
		{
			version: 9,
			name:    "quicknote_files",
			stmts: []string{
				`CREATE TABLE IF NOT EXISTS quicknote_files (
					id TEXT PRIMARY KEY,
					slug TEXT NOT NULL,
					name TEXT NOT NULL,
					mime_type TEXT,
					size INTEGER NOT NULL,
					blob_path TEXT NOT NULL,
					created_at DATETIME NOT NULL,
					FOREIGN KEY(slug) REFERENCES quicknotes(slug) ON DELETE CASCADE
				);`,
				"CREATE INDEX IF NOT EXISTS idx_quicknote_files_slug ON quicknote_files(slug);",
			},
		},
		{
			version: 10,
			name:    "todos_api_table",
			stmts: []string{
				`CREATE TABLE IF NOT EXISTS todos (
					id TEXT PRIMARY KEY,
					user_id TEXT NOT NULL,
					title TEXT NOT NULL,
					description TEXT DEFAULT '',
					status TEXT DEFAULT 'todo',
					priority TEXT DEFAULT 'medium',
					due_date TEXT DEFAULT '',
					scheduled_date TEXT DEFAULT '',
					tags TEXT DEFAULT '[]',
					color TEXT DEFAULT '',
					is_completed INTEGER DEFAULT 0,
					completed_at DATETIME,
					created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
					updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
					FOREIGN KEY (user_id) REFERENCES users(id)
				);`,
				"CREATE INDEX IF NOT EXISTS idx_todos_user ON todos(user_id);",
				"CREATE INDEX IF NOT EXISTS idx_todos_due_date ON todos(due_date);",
				"CREATE INDEX IF NOT EXISTS idx_todos_status ON todos(status);",
				"CREATE INDEX IF NOT EXISTS idx_todos_priority ON todos(priority);",
				"CREATE INDEX IF NOT EXISTS idx_todos_created ON todos(created_at);",
			},
		},
		{
			version: 11,
			name:    "surveys_api_table",
			stmts: []string{
				`CREATE TABLE IF NOT EXISTS survey_responses (
					id TEXT PRIMARY KEY,
					user_id TEXT NOT NULL,
					survey_id TEXT NOT NULL,
					data TEXT NOT NULL DEFAULT '{}',
					created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
					updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
				);`,
				"CREATE INDEX IF NOT EXISTS idx_survey_responses_user ON survey_responses(user_id);",
				"CREATE INDEX IF NOT EXISTS idx_survey_responses_survey ON survey_responses(survey_id);",
				"CREATE INDEX IF NOT EXISTS idx_survey_responses_created ON survey_responses(created_at);",
			},
		},
		{
			version: 12,
			name:    "additional_query_indexes",
			stmts: []string{
				"CREATE INDEX IF NOT EXISTS idx_messages_sender_recipient_created ON messages(sender_id, recipient_id, created_at);",
				"CREATE INDEX IF NOT EXISTS idx_contacts_contact_status ON contacts(contact_id, status);",
				"CREATE INDEX IF NOT EXISTS idx_files_parent_file ON files(parent_file_id);",
				"CREATE INDEX IF NOT EXISTS idx_files_blob_path ON files(blob_path) WHERE blob_path IS NOT NULL AND blob_path != '';",
			},
		},
		{
			version: 13,
			name:    "quicknotes_access_control",
			stmts: []string{
				"ALTER TABLE quicknotes ADD COLUMN owner_id TEXT;",
				"ALTER TABLE quicknotes ADD COLUMN access_mode TEXT NOT NULL DEFAULT 'open';",
				`CREATE TABLE IF NOT EXISTS quicknote_access_requests (
					slug TEXT NOT NULL,
					user_id TEXT NOT NULL,
					status TEXT NOT NULL DEFAULT 'pending',
					created_at DATETIME NOT NULL,
					updated_at DATETIME NOT NULL,
					PRIMARY KEY (slug, user_id),
					FOREIGN KEY(slug) REFERENCES quicknotes(slug) ON DELETE CASCADE
				);`,
				"CREATE INDEX IF NOT EXISTS idx_quicknote_access_requests_slug_status ON quicknote_access_requests(slug, status);",
				"DROP TABLE IF EXISTS tokens;",
			},
		},
		{
			// The Surveys / Mood plugin was removed: its table and all stored responses are deleted for good.
			version: 14,
			name:    "drop_survey_responses",
			stmts: []string{
				"DROP TABLE IF EXISTS survey_responses;",
			},
		},
		{
			version: 15,
			name:    "external_api_settings_workspaces_todos",
			stmts: []string{
				`CREATE TABLE IF NOT EXISTS user_settings (
					user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
					workspaces TEXT NOT NULL DEFAULT '["main","Archiv"]',
					active_workspaces TEXT NOT NULL DEFAULT '["main"]',
					preferences TEXT NOT NULL DEFAULT '{}',
					updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
				);`,
				"ALTER TABLE todos ADD COLUMN folder TEXT DEFAULT '';",
				"ALTER TABLE todos ADD COLUMN linked_note_id TEXT DEFAULT '';",
				"ALTER TABLE todos ADD COLUMN recurrence TEXT DEFAULT 'none';",
				"ALTER TABLE todos ADD COLUMN recurrence_rule TEXT DEFAULT '';",
				"ALTER TABLE todos ADD COLUMN recurrence_end TEXT DEFAULT '';",
				"ALTER TABLE todos ADD COLUMN completed_dates TEXT DEFAULT '[]';",
				"ALTER TABLE todos ADD COLUMN show_in_calendar INTEGER DEFAULT 0;",
				"ALTER TABLE todos ADD COLUMN is_archived INTEGER DEFAULT 0;",
				"ALTER TABLE todos ADD COLUMN parent_id TEXT DEFAULT '';",
				"ALTER TABLE todos ADD COLUMN sort_order INTEGER DEFAULT 0;",
			},
		},
		{
			// Passkeys (WebAuthn). Additive table only; credential_json holds the go-webauthn credential
			// record (public data: public key, flags, counter), the other columns serve listing.
			version: 16,
			name:    "webauthn_credentials",
			stmts: []string{
				`CREATE TABLE IF NOT EXISTS webauthn_credentials (
					credential_id TEXT PRIMARY KEY,
					user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
					public_key BLOB NOT NULL,
					sign_count INTEGER NOT NULL DEFAULT 0,
					transports TEXT NOT NULL DEFAULT '[]',
					aaguid TEXT NOT NULL DEFAULT '',
					name TEXT NOT NULL DEFAULT '',
					credential_json TEXT NOT NULL,
					created_at INTEGER NOT NULL,
					last_used_at INTEGER
				);`,
				"CREATE INDEX IF NOT EXISTS idx_webauthn_credentials_user ON webauthn_credentials(user_id);",
			},
		},
		{
			// Workspace membership for todos (same model as notes: home workspace + linked workspaces). Additive, nullable-like defaults.
			version: 17,
			name:    "todo_safes",
			stmts: []string{
				"ALTER TABLE todos ADD COLUMN safe TEXT DEFAULT '';",
				"ALTER TABLE todos ADD COLUMN linked_safes TEXT DEFAULT '[]';",
			},
		},
		{
			version: 18,
			name:    "mail_plugin_tables",
			stmts: []string{
				`CREATE TABLE IF NOT EXISTS mail_accounts (
					id TEXT PRIMARY KEY,
					user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
					label TEXT NOT NULL,
					email TEXT NOT NULL,
					color TEXT NOT NULL DEFAULT '#3B82F6',
					imap_host TEXT NOT NULL,
					imap_port INTEGER NOT NULL DEFAULT 993,
					imap_tls INTEGER NOT NULL DEFAULT 1,
					imap_username TEXT NOT NULL,
					encrypted_password TEXT NOT NULL,
					sync_enabled INTEGER NOT NULL DEFAULT 1,
					last_sync_at DATETIME,
					last_error TEXT NOT NULL DEFAULT '',
					created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
					updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
				);`,
				`CREATE TABLE IF NOT EXISTS mail_messages (
					id TEXT PRIMARY KEY,
					user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
					account_id TEXT NOT NULL REFERENCES mail_accounts(id) ON DELETE CASCADE,
					folder TEXT NOT NULL DEFAULT 'INBOX',
					uid INTEGER NOT NULL,
					message_id TEXT NOT NULL DEFAULT '',
					subject TEXT NOT NULL DEFAULT '',
					from_name TEXT NOT NULL DEFAULT '',
					from_address TEXT NOT NULL DEFAULT '',
					to_addresses TEXT NOT NULL DEFAULT '[]',
					snippet TEXT NOT NULL DEFAULT '',
					body_text TEXT NOT NULL DEFAULT '',
					body_html TEXT NOT NULL DEFAULT '',
					received_at DATETIME NOT NULL,
					is_read INTEGER NOT NULL DEFAULT 0,
					is_starred INTEGER NOT NULL DEFAULT 0,
					has_attachments INTEGER NOT NULL DEFAULT 0,
					created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
					UNIQUE(account_id, folder, uid)
				);`,
				`CREATE TABLE IF NOT EXISTS mail_filters (
					id TEXT PRIMARY KEY,
					user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
					name TEXT NOT NULL,
					color TEXT NOT NULL DEFAULT '#6366F1',
					account_ids TEXT NOT NULL DEFAULT '[]',
					folder TEXT NOT NULL DEFAULT '',
					from_contains TEXT NOT NULL DEFAULT '',
					subject_contains TEXT NOT NULL DEFAULT '',
					query TEXT NOT NULL DEFAULT '',
					only_unread INTEGER NOT NULL DEFAULT 0,
					only_starred INTEGER NOT NULL DEFAULT 0,
					show_in_feed INTEGER NOT NULL DEFAULT 1,
					sort_order INTEGER NOT NULL DEFAULT 0,
					created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
					updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
				);`,
				"CREATE INDEX IF NOT EXISTS idx_mail_accounts_user ON mail_accounts(user_id);",
				"CREATE INDEX IF NOT EXISTS idx_mail_messages_user_received ON mail_messages(user_id, received_at DESC);",
				"CREATE INDEX IF NOT EXISTS idx_mail_messages_account_folder_received ON mail_messages(user_id, account_id, folder, received_at DESC);",
				"CREATE INDEX IF NOT EXISTS idx_mail_filters_user ON mail_filters(user_id, sort_order);",
			},
		},
		{
			// Push devices (FCM registration tokens of the Android app). Additive; a token belongs to one user at a time.
			version: 19,
			name:    "push_devices",
			stmts: []string{
				`CREATE TABLE IF NOT EXISTS push_devices (
					token TEXT PRIMARY KEY,
					user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
					platform TEXT NOT NULL DEFAULT 'android',
					created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
					updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
				);`,
				"CREATE INDEX IF NOT EXISTS idx_push_devices_user ON push_devices(user_id);",
			},
		},
	}

	for _, m := range migrations {
		if currentVersion >= m.version {
			continue
		}

		tx, err := s.DB.BeginTx(context.Background(), nil)
		if err != nil {
			return fmt.Errorf("migration to version %d failed to begin transaction: %w", m.version, err)
		}

		for _, stmt := range m.stmts {
			if _, execErr := tx.Exec(stmt); execErr != nil {
				if isDuplicateColumnError(execErr) {
					continue
				}
				_ = tx.Rollback()
				return fmt.Errorf("migration to version %d failed: %w", m.version, execErr)
			}
		}

		if _, err := tx.Exec(fmt.Sprintf("PRAGMA user_version = %d;", m.version)); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("migration to version %d failed to update user_version: %w", m.version, err)
		}

		if err := tx.Commit(); err != nil {
			return fmt.Errorf("migration to version %d failed to commit: %w", m.version, err)
		}

		currentVersion = m.version
	}

	return nil
}

// --- Atomic Access Key Store Helpers ---

// UpdateFileAccessKey atomically updates the access_keys JSON map for a file.
func (s *SQLiteStore) UpdateFileAccessKey(ctx context.Context, fileID, userID, wrappedKeyJSON string) error {
	jsonPath := fmt.Sprintf(`$."%s"`, userID)
	query := `UPDATE files SET access_keys = json_set(COALESCE(NULLIF(access_keys, ''), '{}'), ?, json(?)), updated_at = ? WHERE id = ?`
	_, err := s.DB.ExecContext(ctx, query, jsonPath, wrappedKeyJSON, time.Now(), fileID)
	return err
}

// RemoveFileAccessKey atomically removes a user from the access_keys JSON map for a file.
func (s *SQLiteStore) RemoveFileAccessKey(ctx context.Context, fileID, userID string) error {
	jsonPath := fmt.Sprintf(`$."%s"`, userID)
	query := `UPDATE files SET access_keys = json_remove(COALESCE(NULLIF(access_keys, ''), '{}'), ?), updated_at = ? WHERE id = ?`
	_, err := s.DB.ExecContext(ctx, query, jsonPath, time.Now(), fileID)
	return err
}

// --- User Operations ---

func (s *SQLiteStore) CreateUser(ctx context.Context, user *db.User) error {
	query := `
		INSERT INTO users (id, email_blind_index, username_blind_index, phone_blind_index, encrypted_vault, encrypted_pepper, public_key, enabled_extensions, pin_hash, login_code, username, created_at, is_verified)
		VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, '[]'), ?, ?, ?, ?, ?)
	`
	_, err := s.DB.ExecContext(ctx, query,
		user.ID,
		user.EmailHash,
		user.UsernameHash,
		user.PhoneHash,
		user.EncryptedVault,
		user.EncryptedPepper,
		user.PublicKey,
		user.EnabledExtensions,
		user.PinHash,
		user.LoginCode,
		user.Username,
		user.CreatedAt,
		user.IsVerified,
	)
	if err != nil {
		// Detect unique constraint violation
		// modernc/sqlite error handling might vary, simplifying
		return err
	}
	return nil
}

func (s *SQLiteStore) GetUser(ctx context.Context, id string) (*db.User, error) {
	query := `SELECT id, email_blind_index, username_blind_index, phone_blind_index, encrypted_vault, encrypted_pepper, public_key, COALESCE(enabled_extensions, '[]') as enabled_extensions, COALESCE(pin_hash, '') as pin_hash, COALESCE(login_code, '') as login_code, COALESCE(username, '') as username, created_at, COALESCE(is_verified, 0) as is_verified FROM users WHERE id = ?`
	row := s.readDB().QueryRowContext(ctx, query, id)

	var user db.User
	var ext string
	err := row.Scan(
		&user.ID,
		&user.EmailHash,
		&user.UsernameHash,
		&user.PhoneHash,
		&user.EncryptedVault,
		&user.EncryptedPepper,
		&user.PublicKey,
		&ext,
		&user.PinHash,
		&user.LoginCode,
		&user.Username,
		&user.CreatedAt,
		&user.IsVerified,
	)
	if err == nil {
		user.EnabledExtensions = []byte(ext)
	}
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &user, nil
}

// GetUserExtensions returns the unmarshalled array of enabled extensions for a user
func (s *SQLiteStore) GetUserExtensions(ctx context.Context, id string) ([]string, error) {
	user, err := s.GetUser(ctx, id)
	if err != nil {
		return nil, err
	}
	if user == nil { // GetUser returns ErrNotFound, so user would be nil if not found
		return nil, ErrNotFound
	}

	var extensions []string
	if len(user.EnabledExtensions) > 0 {
		if err := json.Unmarshal(user.EnabledExtensions, &extensions); err != nil {
			return nil, err
		}
	} else {
		extensions = []string{}
	}

	return extensions, nil
}

func (s *SQLiteStore) GetUserByEmailHash(ctx context.Context, emailHash string) (*db.User, error) {
	// We query by the Blind Index
	query := `SELECT id, email_blind_index, username_blind_index, phone_blind_index, encrypted_vault, encrypted_pepper, public_key, COALESCE(enabled_extensions, '[]') as enabled_extensions, COALESCE(pin_hash, '') as pin_hash, COALESCE(login_code, '') as login_code, COALESCE(username, '') as username, created_at, COALESCE(is_verified, 0) as is_verified FROM users WHERE email_blind_index = ?`
	row := s.readDB().QueryRowContext(ctx, query, emailHash)

	var user db.User
	var ext string
	err := row.Scan(
		&user.ID,
		&user.EmailHash,
		&user.UsernameHash,
		&user.PhoneHash,
		&user.EncryptedVault,
		&user.EncryptedPepper,
		&user.PublicKey,
		&ext,
		&user.PinHash,
		&user.LoginCode,
		&user.Username,
		&user.CreatedAt,
		&user.IsVerified,
	)
	if err == nil {
		user.EnabledExtensions = []byte(ext)
	}
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &user, nil
}

func (s *SQLiteStore) UpdateUserUsername(ctx context.Context, id string, username string) error {
	// Update both the plaintext username and the blind index
	h := sha256.Sum256([]byte(username))
	usernameHash := hex.EncodeToString(h[:])

	query := `UPDATE users SET username = ?, username_blind_index = ? WHERE id = ?`
	_, err := s.DB.ExecContext(ctx, query, username, usernameHash, id)
	return err
}

func (s *SQLiteStore) SetLoginCode(ctx context.Context, userID, code string) error {
	query := `UPDATE users SET login_code = ? WHERE id = ?`
	_, err := s.DB.ExecContext(ctx, query, code, userID)
	return err
}

func (s *SQLiteStore) UpdateUserPin(ctx context.Context, id string, pinHash string) error {
	query := `UPDATE users SET pin_hash = ? WHERE id = ?`
	_, err := s.DB.ExecContext(ctx, query, pinHash, id)
	return err
}

func (s *SQLiteStore) UpdateUserExtensions(ctx context.Context, id string, extensions []byte) error {
	query := `UPDATE users SET enabled_extensions = ? WHERE id = ?`
	_, err := s.DB.ExecContext(ctx, query, string(extensions), id)
	return err
}

func (s *SQLiteStore) UpdateUserEmail(ctx context.Context, id string, emailHash string) error {
	query := `UPDATE users SET email_blind_index = ? WHERE id = ?`
	_, err := s.DB.ExecContext(ctx, query, emailHash, id)
	return err
}

// --- File Operations ---

func (s *SQLiteStore) CreateFile(ctx context.Context, file *db.File) error {
	query := `
		INSERT INTO files (id, owner_id, parent_id, type, mime_type, size, 
created_at, updated_at, blob_path, visibility, public_meta, secured_meta, version, metadata, access_keys, parent_file_id, key_epoch, snapshot_seq_id, snapshot_iv, content)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`
	md := string(file.Metadata)
	if md == "" {
		md = "{}"
	}
	ak := string(file.AccessKeys)
	if ak == "" {
		ak = "{}"
	}
	pm := string(file.PublicMeta)
	if pm == "" {
		pm = "{}"
	}
	epoch := file.KeyEpoch
	if epoch == 0 {
		epoch = 1
	}
	_, err := s.DB.ExecContext(ctx, query,
		file.ID,
		file.OwnerID,
		file.ParentID,
		file.Type,
		file.MIMEType,
		file.Size,
		file.CreatedAt,
		file.UpdatedAt,
		file.BlobPath,
		file.Visibility,
		pm,
		file.SecuredMeta,
		file.Version,
		md,
		ak,
		file.ParentFileID,
		epoch,
		file.SnapshotSeqID,
		file.SnapshotIV,
		file.Content,
	)
	return err
}

func (s *SQLiteStore) GetFile(ctx context.Context, id string) (*db.File, error) {
	query := `SELECT id, owner_id, parent_id, type, mime_type, size, created_at, updated_at, blob_path, COALESCE(visibility, 'private') as visibility, COALESCE(NULLIF(public_meta, ''), '{}') as public_meta, COALESCE(secured_meta, x'') as secured_meta, COALESCE(version, 1) as version, COALESCE(NULLIF(metadata, ''), '{}') as metadata, COALESCE(NULLIF(access_keys, ''), '{}') as access_keys, '' as permission, parent_file_id, COALESCE(key_epoch, 1) as key_epoch, COALESCE(snapshot_seq_id, 0) as snapshot_seq_id, snapshot_iv, content FROM files WHERE id = ?`
	row := s.readDB().QueryRowContext(ctx, query, id)

	var file db.File
	var md, ak, pm string
	var parentFileID sql.NullString
	var snapshotIV, content []byte
	err := row.Scan(
		&file.ID,
		&file.OwnerID,
		&file.ParentID,
		&file.Type,
		&file.MIMEType,
		&file.Size,
		&file.CreatedAt,
		&file.UpdatedAt,
		&file.BlobPath,
		&file.Visibility,
		&pm,
		&file.SecuredMeta,
		&file.Version,
		&md,
		&ak,
		&file.Permission,
		&parentFileID,
		&file.KeyEpoch,
		&file.SnapshotSeqID,
		&snapshotIV,
		&content,
	)
	if err == nil {
		file.Metadata = json.RawMessage(md)
		file.AccessKeys = json.RawMessage(ak)
		file.PublicMeta = json.RawMessage(pm)
		if parentFileID.Valid {
			file.ParentFileID = &parentFileID.String
		}
		file.SnapshotIV = snapshotIV
		file.Content = content
	}
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &file, nil
}

// GetAccessibleFile returns a file if it's owned by, shared with, or public to the viewer.
func (s *SQLiteStore) UserHasFileAccess(ctx context.Context, userID, fileID string) (bool, error) {
	// First check if they own the file directly
	var count int
	err := s.readDB().QueryRowContext(ctx, "SELECT COUNT(1) FROM files WHERE id = ? AND owner_id = ?", fileID, userID).Scan(&count)
	if err != nil {
		return false, err
	}
	if count > 0 {
		return true, nil
	}

	// Then check if it has been shared with them
	// Join with users to handle legacy/draft shares vs accepted invitations
	err = s.readDB().QueryRowContext(ctx, "SELECT COUNT(1) FROM file_shares WHERE file_id = ? AND user_id = ? AND status = 'accepted'", fileID, userID).Scan(&count)
	if err != nil {
		return false, err
	}

	// If it's a public file, technically they also have access
	if count == 0 {
		var visibility string
		err = s.readDB().QueryRowContext(ctx, "SELECT visibility FROM files WHERE id = ?", fileID).Scan(&visibility)
		if err == nil && visibility == "public" {
			return true, nil
		}
	}

	return count > 0, nil
}

// GetAccessibleFile returns a file if it's owned by, shared with, or public to the viewer.
// Crucially, it returns the viewable SecuredMeta (joining from shares if needed).
func (s *SQLiteStore) GetAccessibleFile(ctx context.Context, id string, viewerID string) (*db.File, error) {
	query := `
		SELECT f.id, f.owner_id, f.parent_id, f.type, f.mime_type, f.size, f.created_at, f.updated_at, f.blob_path,
		       COALESCE(f.visibility, 'private') as visibility, COALESCE(NULLIF(f.public_meta, ''), '{}') as public_meta,
		       COALESCE(fs.secured_meta, f.secured_meta, x'') as secured_meta,
		       CASE
		           WHEN f.owner_id = ? OR (parent.owner_id IS NOT NULL AND parent.owner_id = ?) THEN 'owner'
		           WHEN fs.status IS NOT NULL THEN fs.status
		           WHEN pfs.status IS NOT NULL THEN pfs.status
		           ELSE ''
		       END as share_status,
		       CASE
		           WHEN f.owner_id = ? OR (parent.owner_id IS NOT NULL AND parent.owner_id = ?) THEN 'owner'
		           WHEN fs.permission IS NOT NULL AND fs.permission != '' THEN fs.permission
		           WHEN pfs.permission IS NOT NULL AND pfs.permission != '' THEN pfs.permission
		           WHEN COALESCE(f.visibility, 'private') = 'public' THEN 'view'
		           ELSE ''
		       END as permission,
		       CASE
		           WHEN f.owner_id = ? OR (parent.owner_id IS NOT NULL AND parent.owner_id = ?) THEN 1
		           WHEN fs.can_reshare IS NOT NULL THEN fs.can_reshare
		           WHEN pfs.can_reshare IS NOT NULL THEN pfs.can_reshare
		           ELSE 0
		       END as can_reshare,
		       COALESCE(f.version, 1) as version,
		       COALESCE(NULLIF(f.metadata, ''), '{}') as metadata,
		       COALESCE(NULLIF(f.access_keys, ''), '{}') as access_keys,
		       f.parent_file_id,
		       COALESCE(f.key_epoch, 1) as key_epoch,
		       COALESCE(f.snapshot_seq_id, 0) as snapshot_seq_id,
		       f.snapshot_iv,
		       f.content
		FROM files f
		LEFT JOIN file_shares fs ON f.id = fs.file_id AND fs.user_id = ? AND fs.status = 'accepted'
		LEFT JOIN files parent ON f.parent_file_id = parent.id
		LEFT JOIN file_shares pfs ON parent.id = pfs.file_id AND pfs.user_id = ? AND pfs.status = 'accepted'
		WHERE f.id = ?
	`
	row := s.readDB().QueryRowContext(ctx, query,
		viewerID, viewerID,
		viewerID, viewerID,
		viewerID, viewerID,
		viewerID,
		viewerID,
		id,
	)

	var f db.File
	var md, ak, pm string
	var parentFileID sql.NullString
	var snapshotIV, content []byte
	err := row.Scan(
		&f.ID,
		&f.OwnerID,
		&f.ParentID,
		&f.Type,
		&f.MIMEType,
		&f.Size,
		&f.CreatedAt,
		&f.UpdatedAt,
		&f.BlobPath,
		&f.Visibility,
		&pm,
		&f.SecuredMeta,
		&f.ShareStatus,
		&f.Permission,
		&f.CanReshare,
		&f.Version,
		&md,
		&ak,
		&parentFileID,
		&f.KeyEpoch,
		&f.SnapshotSeqID,
		&snapshotIV,
		&content,
	)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	if f.Permission == "" {
		return nil, ErrNotFound
	}
	f.Metadata = json.RawMessage(md)
	f.AccessKeys = json.RawMessage(ak)
	f.PublicMeta = json.RawMessage(pm)
	if parentFileID.Valid {
		f.ParentFileID = &parentFileID.String
	}
	f.SnapshotIV = snapshotIV
	f.Content = content
	if f.OwnerID == viewerID {
		f.CanReshare = true
	}
	return &f, nil
}

func (s *SQLiteStore) UpdateFile(ctx context.Context, file *db.File) error {
	query := `
		UPDATE files
		SET owner_id=?, parent_id=?, type=?, mime_type=?, size=?, updated_at=?, 
blob_path=?, visibility=?, public_meta=?, secured_meta=?, version=?, metadata=?, access_keys=?, parent_file_id=?, key_epoch=?, snapshot_seq_id=?, snapshot_iv=?, content=?
		WHERE id=?
	`
	md := string(file.Metadata)
	if md == "" {
		md = "{}"
	}
	ak := string(file.AccessKeys)
	if ak == "" {
		ak = "{}"
	}
	pm := string(file.PublicMeta)
	if pm == "" {
		pm = "{}"
	}
	epoch := file.KeyEpoch
	if epoch == 0 {
		epoch = 1
	}
	_, err := s.DB.ExecContext(ctx, query,
		file.OwnerID,
		file.ParentID,
		file.Type,
		file.MIMEType,
		file.Size,
		file.UpdatedAt,
		file.BlobPath,
		file.Visibility,
		pm,
		file.SecuredMeta,
		file.Version,
		md,
		ak,
		file.ParentFileID,
		epoch,
		file.SnapshotSeqID,
		file.SnapshotIV,
		file.Content,
		file.ID,
	)
	return err
}

// UpdateFileWithOCC updates a file record only if the current version matches expectedVersion (Optimistic Concurrency Control).
func (s *SQLiteStore) UpdateFileWithOCC(ctx context.Context, file *db.File, expectedVersion int) error {
	query := `
		UPDATE files
		SET owner_id=?, parent_id=?, type=?, mime_type=?, size=?, updated_at=?, 
		    blob_path=?, visibility=?, public_meta=?, secured_meta=?, version=version+1, metadata=?, access_keys=?
		WHERE id=? AND version=?
	`
	md := string(file.Metadata)
	if md == "" {
		md = "{}"
	}
	ak := string(file.AccessKeys)
	if ak == "" {
		ak = "{}"
	}
	res, err := s.DB.ExecContext(ctx, query,
		file.OwnerID,
		file.ParentID,
		file.Type,
		file.MIMEType,
		file.Size,
		file.UpdatedAt,
		file.BlobPath,
		file.Visibility,
		file.PublicMeta,
		file.SecuredMeta,
		md,
		ak,
		file.ID,
		expectedVersion,
	)
	if err != nil {
		return err
	}
	rows, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if rows == 0 {
		return ErrVersionConflict
	}
	file.Version = expectedVersion + 1
	return nil
}

func (s *SQLiteStore) DeleteFile(ctx context.Context, id string) error {
	// Find all descendant IDs including the file itself using a recursive CTE query
	queryDescendants := `
		WITH RECURSIVE descendants(id, lvl) AS (
			SELECT id, 0 FROM files WHERE id = ?
			UNION ALL
			SELECT f.id, d.lvl + 1 FROM files f JOIN descendants d ON f.parent_id = d.id
			WHERE d.lvl < 100
		)
		SELECT id FROM descendants
	`
	rows, err := s.DB.QueryContext(ctx, queryDescendants, id)
	if err != nil {
		return err
	}
	defer rows.Close()

	var ids []string
	for rows.Next() {
		var dID string
		if err := rows.Scan(&dID); err != nil {
			return err
		}
		ids = append(ids, dID)
	}

	if len(ids) == 0 {
		return ErrNotFound
	}

	// Delete all descendants from dependent tables and files table in a transaction
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	for _, dID := range ids {
		_, err = tx.ExecContext(ctx, `DELETE FROM file_shares WHERE file_id = ?`, dID)
		if err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `DELETE FROM file_backups WHERE file_id = ?`, dID)
		if err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `DELETE FROM links WHERE source_id = ? OR target_id = ?`, dID, dID)
		if err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `DELETE FROM yjs_wal WHERE file_id = ?`, dID)
		if err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `DELETE FROM files WHERE id = ?`, dID)
		if err != nil {
			return err
		}
	}

	return tx.Commit()
}

// GetFileBlobPaths returns all non-empty blob paths in the file hierarchy starting from rootFileID.
func (s *SQLiteStore) GetFileBlobPaths(ctx context.Context, rootFileID string) ([]string, error) {
	query := `
		WITH RECURSIVE descendants(id, lvl) AS (
			SELECT id, 0 FROM files WHERE id = ?
			UNION ALL
			SELECT f.id, d.lvl + 1 FROM files f JOIN descendants d ON f.parent_id = d.id
			WHERE d.lvl < 100
		)
		SELECT DISTINCT blob_path 
		FROM files 
		WHERE id IN (SELECT id FROM descendants) AND blob_path IS NOT NULL AND blob_path != ''
	`
	rows, err := s.readDB().QueryContext(ctx, query, rootFileID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var blobPaths []string
	for rows.Next() {
		var bp string
		if err := rows.Scan(&bp); err != nil {
			return nil, err
		}
		blobPaths = append(blobPaths, bp)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if blobPaths == nil {
		blobPaths = []string{}
	}
	return blobPaths, nil
}

// CountBlobReferencesExcluding counts how many files in files and quicknote_files tables still reference blobPath outside excludedFileIDs.
func (s *SQLiteStore) CountBlobReferencesExcluding(ctx context.Context, blobPath string, excludedFileIDs []string) (int, error) {
	if len(excludedFileIDs) == 0 {
		var count int
		query := `SELECT (SELECT COUNT(1) FROM files WHERE blob_path = ?) + (SELECT COUNT(1) FROM quicknote_files WHERE blob_path = ?)`
		err := s.readDB().QueryRowContext(ctx, query, blobPath, blobPath).Scan(&count)
		return count, err
	}

	placeholders := make([]string, len(excludedFileIDs))
	args := make([]interface{}, 0, 2+len(excludedFileIDs))
	args = append(args, blobPath)
	for i, id := range excludedFileIDs {
		placeholders[i] = "?"
		args = append(args, id)
	}
	args = append(args, blobPath)

	query := fmt.Sprintf(
		`SELECT (SELECT COUNT(1) FROM files WHERE blob_path = ? AND id NOT IN (%s)) + (SELECT COUNT(1) FROM quicknote_files WHERE blob_path = ?)`,
		strings.Join(placeholders, ","),
	)
	var count int
	err := s.readDB().QueryRowContext(ctx, query, args...).Scan(&count)
	return count, err
}

func (s *SQLiteStore) SetVisibility(ctx context.Context, fileID string, visibility string) error {
	query := `UPDATE files SET visibility = ?, updated_at = ? WHERE id = ?`
	_, err := s.DB.ExecContext(ctx, query, visibility, time.Now(), fileID)
	return err
}

func (s *SQLiteStore) SetVisibilityRecursive(ctx context.Context, folderID string, visibility string) error {
	// 1. Find all descendants using recursive CTE
	// 2. Update their visibility
	// We can do this in a single query if SQLite version is recent (3.8.3+)
	query := `
		WITH RECURSIVE descendants(id, lvl) AS (
			SELECT id, 0 FROM files WHERE id = ?
			UNION ALL
			SELECT f.id, d.lvl + 1 FROM files f JOIN descendants d ON f.parent_id = d.id
			WHERE d.lvl < 100
		)
		UPDATE files 
		SET visibility = ?, updated_at = ?
		WHERE id IN (SELECT id FROM descendants)
	`
	_, err := s.DB.ExecContext(ctx, query, folderID, visibility, time.Now())
	return err
}

func (s *SQLiteStore) RemoveShare(ctx context.Context, fileID, userID string) error {
	query := `DELETE FROM file_shares WHERE file_id = ? AND user_id = ?`
	res, err := s.DB.ExecContext(ctx, query, fileID, userID)
	if err != nil {
		return err
	}
	rows, _ := res.RowsAffected()
	if rows == 0 {
		// If they don't have a direct share, they might be trying to leave a file they inherited access to.
		// We still want to remove them from access_keys below, so we shouldn't return ErrNotFound immediately
		// if we are just trying to leave. But wait, if they have no share, they can't leave.
		// For now, let's just proceed to clean up access keys anyway just in case.
	}

	// Clean up access_keys recursively so they lose V2 access
	cleanQuery := `
		WITH RECURSIVE descendants(id, lvl) AS (
			SELECT id, 0 FROM files WHERE id = ?
			UNION ALL
			SELECT f.id, d.lvl + 1 FROM files f JOIN descendants d ON f.parent_id = d.id
			WHERE d.lvl < 100
		)
		UPDATE files
		SET access_keys = json_remove(COALESCE(NULLIF(access_keys, ''), '{}'), '$."' || ? || '"')
		WHERE id IN (SELECT id FROM descendants)
	`
	s.DB.ExecContext(ctx, cleanQuery, fileID, userID)

	if rows == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *SQLiteStore) ShareFile(ctx context.Context, fileID string, userID string, securedMeta []byte) error {
	query := `INSERT OR REPLACE INTO file_shares (file_id, user_id, secured_meta, status, permission, created_at) VALUES (?, ?, ?, ?, ?, ?)`
	_, err := s.DB.ExecContext(ctx, query, fileID, userID, securedMeta, "accepted", "view", time.Now())
	return err
}

// ShareFileWithPermission shares with an explicit permission level (view|edit|share).
func (s *SQLiteStore) ShareFileWithPermission(ctx context.Context, fileID string, userID string, securedMeta []byte, permission string, canReshare bool) error {
	if permission != "view" && permission != "edit" && permission != "share" {
		permission = "view"
	}
	canReshareInt := 0
	if canReshare {
		canReshareInt = 1
	}
	query := `INSERT OR REPLACE INTO file_shares (file_id, user_id, secured_meta, status, permission, can_reshare, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
	_, err := s.DB.ExecContext(ctx, query, fileID, userID, securedMeta, "accepted", permission, canReshareInt, time.Now())
	return err
}

// UpdateSharePermission changes the permission level of an existing share.
func (s *SQLiteStore) UpdateSharePermission(ctx context.Context, fileID string, userID string, permission string) error {
	if permission != "view" && permission != "edit" && permission != "share" {
		return fmt.Errorf("invalid permission: %s", permission)
	}
	query := `UPDATE file_shares SET permission = ? WHERE file_id = ? AND user_id = ?`
	res, err := s.DB.ExecContext(ctx, query, permission, fileID, userID)
	if err != nil {
		return err
	}
	rows, _ := res.RowsAffected()
	if rows == 0 {
		return ErrNotFound
	}
	return nil
}

// GetSharePermission returns the permission level for a given (file, user) share, or empty if no accepted share.
func (s *SQLiteStore) GetSharePermission(ctx context.Context, fileID string, userID string) (string, error) {
	var permission string
	err := s.readDB().QueryRowContext(ctx, `SELECT permission FROM file_shares WHERE file_id = ? AND user_id = ? AND status = 'accepted'`, fileID, userID).Scan(&permission)
	if err == sql.ErrNoRows {
		return "", nil
	}
	return permission, err
}

// GetShare returns a specific file share by fileID and userID.
func (s *SQLiteStore) GetShare(ctx context.Context, fileID string, userID string) (*db.FileShare, error) {
	row := s.readDB().QueryRowContext(ctx, `
		SELECT fs.file_id, fs.user_id, fs.status, fs.permission, COALESCE(fs.can_reshare, 0) as can_reshare, fs.created_at, 
		       COALESCE(u.username, '') as username,
		       COALESCE(p.avatar_seed, '') as avatar_seed,
		       COALESCE(p.avatar_salt, '') as avatar_salt,
		       COALESCE(p.avatar_style, '') as avatar_style
		FROM file_shares fs
		LEFT JOIN users u ON u.id = fs.user_id
		LEFT JOIN profiles p ON p.user_id = fs.user_id
		WHERE fs.file_id = ? AND fs.user_id = ?
	`, fileID, userID)

	var sh db.FileShare
	if err := row.Scan(&sh.FileID, &sh.UserID, &sh.Status, &sh.Permission, &sh.CanReshare, &sh.CreatedAt, &sh.Username, &sh.AvatarSeed, &sh.AvatarSalt, &sh.AvatarStyle); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &sh, nil
}

// ListSharesForFile returns all shares for a given file (owner-only call).
func (s *SQLiteStore) ListSharesForFile(ctx context.Context, fileID string) ([]*db.FileShare, error) {
	rows, err := s.readDB().QueryContext(ctx, `
		SELECT fs.file_id, fs.user_id, fs.status, fs.permission, COALESCE(fs.can_reshare, 0) as can_reshare, fs.created_at, 
		       COALESCE(u.username, '') as username,
		       COALESCE(p.avatar_seed, '') as avatar_seed,
		       COALESCE(p.avatar_salt, '') as avatar_salt,
		       COALESCE(p.avatar_style, '') as avatar_style
		FROM file_shares fs
		LEFT JOIN users u ON u.id = fs.user_id
		LEFT JOIN profiles p ON p.user_id = fs.user_id
		WHERE fs.file_id = ?
		ORDER BY fs.created_at ASC
	`, fileID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*db.FileShare
	for rows.Next() {
		var sh db.FileShare
		if err := rows.Scan(&sh.FileID, &sh.UserID, &sh.Status, &sh.Permission, &sh.CanReshare, &sh.CreatedAt, &sh.Username, &sh.AvatarSeed, &sh.AvatarSalt, &sh.AvatarStyle); err != nil {
			return nil, err
		}
		out = append(out, &sh)
	}
	return out, nil
}

func (s *SQLiteStore) AcceptShare(ctx context.Context, fileID string, userID string) error {
	query := `UPDATE file_shares SET status = 'accepted' WHERE file_id = ? AND user_id = ?`
	_, err := s.DB.ExecContext(ctx, query, fileID, userID)

	// Auto-accept children shares recursively if this is a folder
	queryChildren := `
		WITH RECURSIVE descendants(id, lvl) AS (
			SELECT id, 0 FROM files WHERE parent_id = ?
			UNION ALL
			SELECT f.id, d.lvl + 1 FROM files f JOIN descendants d ON f.parent_id = d.id
			WHERE d.lvl < 100
		)
		UPDATE file_shares 
		SET status = 'accepted' 
		WHERE user_id = ? AND file_id IN (SELECT id FROM descendants)
	`
	s.DB.ExecContext(ctx, queryChildren, fileID, userID)

	return err
}

func (s *SQLiteStore) ListAccessibleFiles(ctx context.Context, viewerID string, parentID *string, filterType *string, recursive bool) ([]*db.File, error) {
	var rows *sql.Rows
	var err error

	typeFilter := ""
	args := []interface{}{}
	args = append(args, viewerID) // for permission CASE owner check

	if filterType != nil {
		typeFilter = " AND f.type = ? "
	}

	if recursive {
		// Flat list of EVERYTHING accessible (Owned, Shared)
		query := `
			SELECT f.id, f.owner_id, f.parent_id, f.type, f.mime_type, f.size, f.created_at, f.updated_at, f.blob_path, COALESCE(f.visibility, 'private') as visibility, COALESCE(NULLIF(f.public_meta, ''), '{}') as public_meta, 
			       COALESCE(fs.secured_meta, f.secured_meta, x'') as secured_meta,
			       COALESCE(fs.status, 'owner') as share_status,
			       CASE
			           WHEN f.owner_id = ? THEN 'owner'
			           WHEN fs.status = 'accepted' AND fs.permission IS NOT NULL AND fs.permission != '' THEN fs.permission
			           ELSE 'view'
			       END as permission,
			       COALESCE(fs.can_reshare, 0) as can_reshare,
			       COALESCE(f.version, 1) as version,
			       COALESCE(NULLIF(f.metadata, ''), '{}') as metadata,
			       COALESCE(NULLIF(f.access_keys, ''), '{}') as access_keys
			FROM files f
			LEFT JOIN file_shares fs ON f.id = fs.file_id AND fs.user_id = ?
			WHERE (
				f.owner_id = ? 
				OR fs.user_id = ?
				OR COALESCE(f.visibility, 'private') = 'public'
				OR json_extract(COALESCE(NULLIF(f.access_keys, ''), '{}'), '$."' || ? || '"') IS NOT NULL
			) AND json_extract(COALESCE(NULLIF(f.metadata, ''), '{}'), '$.deleted_at') IS NULL ` + typeFilter + `
			ORDER BY (f.type = 'folder') DESC, f.updated_at DESC, f.created_at DESC, f.id ASC
		`

		args = append(args, viewerID, viewerID, viewerID, viewerID)
		if filterType != nil {
			args = append(args, *filterType)
		}
		rows, err = s.readDB().QueryContext(ctx, query, args...)
	} else if parentID != nil {
		query := `
			SELECT f.id, f.owner_id, f.parent_id, f.type, f.mime_type, f.size, f.created_at, f.updated_at, f.blob_path, COALESCE(f.visibility, 'private') as visibility, COALESCE(NULLIF(f.public_meta, ''), '{}') as public_meta, 
			       COALESCE(fs.secured_meta, f.secured_meta, x'') as secured_meta,
			       COALESCE(fs.status, 'owner') as share_status,
			       CASE
			           WHEN f.owner_id = ? THEN 'owner'
			           WHEN fs.status = 'accepted' AND fs.permission IS NOT NULL AND fs.permission != '' THEN fs.permission
			           ELSE 'view'
			       END as permission,
			       COALESCE(fs.can_reshare, 0) as can_reshare,
			       COALESCE(f.version, 1) as version,
			       COALESCE(NULLIF(f.metadata, ''), '{}') as metadata,
			       COALESCE(NULLIF(f.access_keys, ''), '{}') as access_keys
			FROM files f
			LEFT JOIN file_shares fs ON f.id = fs.file_id AND fs.user_id = ?
			WHERE f.parent_id = ? ` + typeFilter + ` AND (
				f.owner_id = ? 
				OR fs.user_id = ?
				OR COALESCE(f.visibility, 'private') = 'public'
				OR json_extract(COALESCE(NULLIF(f.access_keys, ''), '{}'), '$."' || ? || '"') IS NOT NULL
			) AND json_extract(COALESCE(NULLIF(f.metadata, ''), '{}'), '$.deleted_at') IS NULL
			ORDER BY (f.type = 'folder') DESC, f.updated_at DESC, f.created_at DESC, f.id ASC
		`
		args = append(args, viewerID, *parentID)
		if filterType != nil {
			args = append(args, *filterType)
		}
		args = append(args, viewerID, viewerID, viewerID)
		rows, err = s.readDB().QueryContext(ctx, query, args...)
	} else {
		// Root (Traditional)
		if filterType != nil && *filterType == "event" {
			// Special case for Calendar: Fetch global events if type=event
			query := `
			SELECT f.id, f.owner_id, f.parent_id, f.type, f.mime_type, f.size, f.created_at, f.updated_at, f.blob_path, COALESCE(f.visibility, 'private') as visibility, COALESCE(NULLIF(f.public_meta, ''), '{}') as public_meta,
			       COALESCE(fs.secured_meta, f.secured_meta, x'') as secured_meta,
			       COALESCE(fs.status, 'owner') as share_status,
			       CASE
			           WHEN f.owner_id = ? THEN 'owner'
			           WHEN fs.status = 'accepted' AND fs.permission IS NOT NULL AND fs.permission != '' THEN fs.permission
			           ELSE 'view'
			       END as permission,
			       COALESCE(fs.can_reshare, 0) as can_reshare,
			       COALESCE(f.version, 1) as version,
			       COALESCE(NULLIF(f.metadata, ''), '{}') as metadata,
			       COALESCE(NULLIF(f.access_keys, ''), '{}') as access_keys
			FROM files f
			LEFT JOIN file_shares fs ON f.id = fs.file_id AND fs.user_id = ?
			WHERE f.type = ? AND (f.owner_id = ? OR fs.user_id = ? OR json_extract(COALESCE(NULLIF(f.access_keys, ''), '{}'), '$."' || ? || '"') IS NOT NULL) AND json_extract(COALESCE(NULLIF(f.metadata, ''), '{}'), '$.deleted_at') IS NULL
			ORDER BY (f.type = 'folder') DESC, f.updated_at DESC, f.created_at DESC, f.id ASC
			`
			rows, err = s.readDB().QueryContext(ctx, query, viewerID, viewerID, *filterType, viewerID, viewerID, viewerID)
		} else {
			// Normal folder listing
			query := `
			SELECT f.id, f.owner_id, f.parent_id, f.type, f.mime_type, f.size, f.created_at, f.updated_at, f.blob_path, COALESCE(f.visibility, 'private') as visibility, COALESCE(NULLIF(f.public_meta, ''), '{}') as public_meta,
			       COALESCE(fs.secured_meta, f.secured_meta, x'') as secured_meta,
			       COALESCE(fs.status, 'owner') as share_status,
			       CASE
			           WHEN f.owner_id = ? THEN 'owner'
			           WHEN fs.status = 'accepted' AND fs.permission IS NOT NULL AND fs.permission != '' THEN fs.permission
			           ELSE 'view'
			       END as permission,
			       COALESCE(fs.can_reshare, 0) as can_reshare,
			       COALESCE(f.version, 1) as version,
			       COALESCE(NULLIF(f.metadata, ''), '{}') as metadata,
			       COALESCE(NULLIF(f.access_keys, ''), '{}') as access_keys
			FROM files f
			LEFT JOIN file_shares fs ON f.id = fs.file_id AND fs.user_id = ?
			WHERE ((f.owner_id = ? AND f.parent_id IS NULL)
			OR fs.user_id = ?
			OR json_extract(COALESCE(NULLIF(f.access_keys, ''), '{}'), '$."' || ? || '"') IS NOT NULL)
			AND json_extract(COALESCE(NULLIF(f.metadata, ''), '{}'), '$.deleted_at') IS NULL
			ORDER BY (f.type = 'folder') DESC, f.updated_at DESC, f.created_at DESC, f.id ASC
			`
			rows, err = s.readDB().QueryContext(ctx, query, viewerID, viewerID, viewerID, viewerID, viewerID)
		}
	}

	if err != nil {
		return nil, err
	}
	defer rows.Close()

	results := make([]*db.File, 0)
	var md, ak, publicMetaStr string
	for rows.Next() {
		var f db.File
		if err := rows.Scan(
			&f.ID,
			&f.OwnerID,
			&f.ParentID,
			&f.Type,
			&f.MIMEType,
			&f.Size,
			&f.CreatedAt,
			&f.UpdatedAt,
			&f.BlobPath,
			&f.Visibility,
			&publicMetaStr,
			&f.SecuredMeta,
			&f.ShareStatus,
			&f.Permission,
			&f.CanReshare,
			&f.Version,
			&md,
			&ak,
		); err != nil {
			return nil, err
		}
		f.PublicMeta = json.RawMessage(publicMetaStr)
		f.Metadata = json.RawMessage(md)
		f.AccessKeys = json.RawMessage(ak)
		if f.OwnerID == viewerID {
			f.CanReshare = true
		}
		results = append(results, &f)
	}
	return results, nil
}

// SetLoginCode ... (remaining code)
// SetLoginCode ... (remaining code)

// Legacy ListFiles (update or remove? Update to point to ListAccessibleFiles wrapper)
func (s *SQLiteStore) ListFiles(ctx context.Context, ownerID string, parentID *string) ([]*db.File, error) {
	// Re-route to AccessibleFiles assuming viewer is owner
	return s.ListAccessibleFiles(ctx, ownerID, parentID, nil, false)
}

// --- Personal Access Token (API Token) Operations ---

func (s *SQLiteStore) CreateAPIToken(ctx context.Context, token *db.APIToken) error {
	scopesJSON, err := json.Marshal(token.Scopes)
	if err != nil {
		scopesJSON = []byte("[]")
	}
	approvalJSON, err := json.Marshal(token.ApprovalMode)
	if err != nil || len(token.ApprovalMode) == 0 {
		approvalJSON = []byte("{}")
	}

	query := `
		INSERT INTO api_tokens (id, user_id, name, token_hash, token_prefix, scopes, approval_mode, created_at, expires_at, last_used_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`
	_, err = s.DB.ExecContext(ctx, query,
		token.ID,
		token.UserID,
		token.Name,
		token.TokenHash,
		token.TokenPrefix,
		string(scopesJSON),
		string(approvalJSON),
		token.CreatedAt,
		token.ExpiresAt,
		token.LastUsedAt,
	)
	return err
}

func (s *SQLiteStore) GetAPITokenByHash(ctx context.Context, tokenHash string) (*db.APIToken, error) {
	query := `
		SELECT id, user_id, name, token_hash, token_prefix, scopes, COALESCE(approval_mode, '{}'), created_at, expires_at, last_used_at
		FROM api_tokens
		WHERE token_hash = ?
	`
	row := s.readDB().QueryRowContext(ctx, query, tokenHash)

	var t db.APIToken
	var scopesStr, approvalStr string
	err := row.Scan(
		&t.ID,
		&t.UserID,
		&t.Name,
		&t.TokenHash,
		&t.TokenPrefix,
		&scopesStr,
		&approvalStr,
		&t.CreatedAt,
		&t.ExpiresAt,
		&t.LastUsedAt,
	)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	if err := json.Unmarshal([]byte(scopesStr), &t.Scopes); err != nil {
		t.Scopes = []string{}
	}
	if err := json.Unmarshal([]byte(approvalStr), &t.ApprovalMode); err != nil || t.ApprovalMode == nil {
		t.ApprovalMode = db.ApprovalModeMap{}
	}
	return &t, nil
}

func (s *SQLiteStore) ListAPITokensForUser(ctx context.Context, userID string) ([]*db.APIToken, error) {
	query := `
		SELECT id, user_id, name, token_prefix, scopes, COALESCE(approval_mode, '{}'), created_at, expires_at, last_used_at
		FROM api_tokens
		WHERE user_id = ?
		ORDER BY created_at DESC
	`
	rows, err := s.readDB().QueryContext(ctx, query, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var tokens []*db.APIToken
	for rows.Next() {
		var t db.APIToken
		var scopesStr, approvalStr string
		if err := rows.Scan(
			&t.ID,
			&t.UserID,
			&t.Name,
			&t.TokenPrefix,
			&scopesStr,
			&approvalStr,
			&t.CreatedAt,
			&t.ExpiresAt,
			&t.LastUsedAt,
		); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(scopesStr), &t.Scopes); err != nil {
			t.Scopes = []string{}
		}
		if err := json.Unmarshal([]byte(approvalStr), &t.ApprovalMode); err != nil || t.ApprovalMode == nil {
			t.ApprovalMode = db.ApprovalModeMap{}
		}
		tokens = append(tokens, &t)
	}
	if tokens == nil {
		tokens = []*db.APIToken{}
	}
	return tokens, nil
}

func (s *SQLiteStore) UpdateAPITokenConfig(ctx context.Context, tokenID, userID string, scopes []string, approvalMode db.ApprovalModeMap) error {
	scopesJSON, err := json.Marshal(scopes)
	if err != nil {
		return err
	}
	approvalJSON, err := json.Marshal(approvalMode)
	if err != nil || approvalMode == nil {
		approvalJSON = []byte("{}")
	}
	res, err := s.DB.ExecContext(ctx,
		`UPDATE api_tokens SET scopes = ?, approval_mode = ? WHERE id = ? AND user_id = ?`,
		string(scopesJSON), string(approvalJSON), tokenID, userID,
	)
	if err != nil {
		return err
	}
	rows, _ := res.RowsAffected()
	if rows == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *SQLiteStore) DeleteAPIToken(ctx context.Context, tokenID, userID string) error {
	query := `DELETE FROM api_tokens WHERE id = ? AND user_id = ?`
	res, err := s.DB.ExecContext(ctx, query, tokenID, userID)
	if err != nil {
		return err
	}
	rows, _ := res.RowsAffected()
	if rows == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *SQLiteStore) UpdateAPITokenLastUsed(ctx context.Context, tokenID string, t time.Time) error {
	query := `UPDATE api_tokens SET last_used_at = ? WHERE id = ?`
	_, err := s.DB.ExecContext(ctx, query, t, tokenID)
	return err
}

// --- External API Event Operations ---

type rawEventMeta struct {
	Title          string   `json:"title"`
	Start          string   `json:"start"`
	End            string   `json:"end"`
	AllDay         bool     `json:"allDay"`
	AllDayAlt      bool     `json:"all_day"`
	Color          string   `json:"color"`
	Description    string   `json:"description"`
	Location       string   `json:"location"`
	GCalID         string   `json:"gcal_id"`
	GroupIDs       []string `json:"groupIds"`
	Tags           []string `json:"tags"`
	RecurrenceRule string   `json:"recurrence_rule"`
	RecurrenceEnd  string   `json:"recurrence_end"`
	Exdates        []string `json:"exdates"`
	CompletedDates []string `json:"completed_dates"`
	IsTask         bool     `json:"is_task"`
	IsCompleted    bool     `json:"is_completed"`
	IsCancelled    bool     `json:"is_cancelled"`
	IsImportant    bool     `json:"is_important"`
	Effect         string   `json:"effect"`
	Safe           string   `json:"safe"`
}

func parseExternalEvent(id string, parentID *string, version int, createdAt, updatedAt time.Time, metadataStr, publicMetaStr string) *db.ExternalEvent {
	var meta rawEventMeta
	var pub rawEventMeta

	if metadataStr != "" && metadataStr != "{}" {
		_ = json.Unmarshal([]byte(metadataStr), &meta)
	}
	if publicMetaStr != "" && publicMetaStr != "{}" {
		_ = json.Unmarshal([]byte(publicMetaStr), &pub)
	}

	firstStr := func(a, b string) string {
		if a != "" {
			return a
		}
		return b
	}
	firstSlice := func(a, b []string) []string {
		if len(a) > 0 {
			return a
		}
		return b
	}

	title := firstStr(meta.Title, pub.Title)
	if title == "" {
		title = "Untitled Event"
	}

	source := "tide"
	if pub.GCalID != "" || meta.GCalID != "" {
		source = "gcal"
	}

	return &db.ExternalEvent{
		ID:             id,
		Title:          title,
		Start:          firstStr(meta.Start, pub.Start),
		End:            firstStr(meta.End, pub.End),
		AllDay:         meta.AllDay || meta.AllDayAlt || pub.AllDay || pub.AllDayAlt,
		Color:          firstStr(meta.Color, pub.Color),
		Description:    firstStr(meta.Description, pub.Description),
		Location:       firstStr(meta.Location, pub.Location),
		ParentID:       parentID,
		GroupIDs:       firstSlice(meta.GroupIDs, pub.GroupIDs),
		Tags:           firstSlice(meta.Tags, pub.Tags),
		RecurrenceRule: firstStr(meta.RecurrenceRule, pub.RecurrenceRule),
		RecurrenceEnd:  firstStr(meta.RecurrenceEnd, pub.RecurrenceEnd),
		Exdates:        firstSlice(meta.Exdates, pub.Exdates),
		CompletedDates: firstSlice(meta.CompletedDates, pub.CompletedDates),
		IsTask:         meta.IsTask || pub.IsTask,
		IsCompleted:    meta.IsCompleted || pub.IsCompleted,
		IsCancelled:    meta.IsCancelled || pub.IsCancelled,
		IsImportant:    meta.IsImportant || pub.IsImportant,
		Effect:         firstStr(meta.Effect, pub.Effect),
		Safe:           externalEventSafe(firstStr(meta.Safe, pub.Safe)),
		Version:        version,
		Source:         source,
		CreatedAt:      createdAt,
		UpdatedAt:      updatedAt,
	}
}

// externalEventSafe maps an empty or legacy workspace name to "main".
func externalEventSafe(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" || s == "Standard" {
		return "main"
	}
	return s
}

func parseDateFlexible(s string) (time.Time, bool) {
	if s == "" {
		return time.Time{}, false
	}
	formats := []string{
		time.RFC3339,
		time.RFC3339Nano,
		"2006-01-02T15:04:05",
		"2006-01-02 15:04:05",
		"2006-01-02 15:04",
		"2006-01-02",
	}
	for _, f := range formats {
		if t, err := time.Parse(f, s); err == nil {
			return t, true
		}
	}
	return time.Time{}, false
}

func (s *SQLiteStore) ListEventsForExternalAPI(ctx context.Context, userID string, startTime, endTime *time.Time, search string, limit int) ([]*db.ExternalEvent, error) {
	query := `
		SELECT f.id, f.parent_id, f.version, f.created_at, f.updated_at,
		       COALESCE(NULLIF(f.metadata, ''), '{}') as metadata,
		       COALESCE(NULLIF(f.public_meta, ''), '{}') as public_meta
		FROM files f
		LEFT JOIN file_shares fs ON f.id = fs.file_id AND fs.user_id = ?
		WHERE (f.owner_id = ? OR (fs.user_id = ? AND fs.status = 'accepted'))
		  AND f.type = 'event'
		  AND json_extract(COALESCE(NULLIF(f.metadata, ''), '{}'), '$.deleted_at') IS NULL
		ORDER BY f.created_at DESC
	`
	rows, err := s.readDB().QueryContext(ctx, query, userID, userID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	searchLower := strings.ToLower(strings.TrimSpace(search))

	var events []*db.ExternalEvent
	for rows.Next() {
		var id string
		var parentID *string
		var version int
		var createdAt, updatedAt time.Time
		var md, pm string

		if err := rows.Scan(&id, &parentID, &version, &createdAt, &updatedAt, &md, &pm); err != nil {
			return nil, err
		}

		ev := parseExternalEvent(id, parentID, version, createdAt, updatedAt, md, pm)

		// Search filter
		if searchLower != "" {
			matchTitle := strings.Contains(strings.ToLower(ev.Title), searchLower)
			matchDesc := strings.Contains(strings.ToLower(ev.Description), searchLower)
			matchLoc := strings.Contains(strings.ToLower(ev.Location), searchLower)
			if !matchTitle && !matchDesc && !matchLoc {
				continue
			}
		}

		// Date filter
		evStart, hasStart := parseDateFlexible(ev.Start)
		evEnd, hasEnd := parseDateFlexible(ev.End)
		if !hasEnd && hasStart {
			evEnd = evStart
		}

		if (startTime != nil || endTime != nil) && !hasStart {
			continue
		}

		if startTime != nil && hasStart {
			// Event must not have ended before the requested range
			effectiveEnd := evEnd
			if !hasEnd {
				effectiveEnd = evStart
			}
			if effectiveEnd.Before(*startTime) {
				continue
			}
		}

		if endTime != nil && hasStart {
			// Event must not start after the requested range
			if evStart.After(*endTime) {
				continue
			}
		}

		events = append(events, ev)
	}

	if err := rows.Err(); err != nil {
		return nil, err
	}

	if events == nil {
		events = []*db.ExternalEvent{}
	}

	// Sort by start date ascending
	sort.Slice(events, func(i, j int) bool {
		tI, okI := parseDateFlexible(events[i].Start)
		tJ, okJ := parseDateFlexible(events[j].Start)
		if okI && okJ {
			if !tI.Equal(tJ) {
				return tI.Before(tJ)
			}
		} else if okI != okJ {
			return okI
		}
		return events[i].CreatedAt.Before(events[j].CreatedAt)
	})

	if limit > 0 && len(events) > limit {
		events = events[:limit]
	}

	return events, nil
}

func (s *SQLiteStore) GetEventForExternalAPI(ctx context.Context, userID, eventID string) (*db.ExternalEvent, error) {
	query := `
		SELECT f.id, f.parent_id, f.version, f.created_at, f.updated_at,
		       COALESCE(NULLIF(f.metadata, ''), '{}') as metadata,
		       COALESCE(NULLIF(f.public_meta, ''), '{}') as public_meta
		FROM files f
		LEFT JOIN file_shares fs ON f.id = fs.file_id AND fs.user_id = ?
		WHERE f.id = ?
		  AND (f.owner_id = ? OR (fs.user_id = ? AND fs.status = 'accepted'))
		  AND f.type = 'event'
		  AND json_extract(COALESCE(NULLIF(f.metadata, ''), '{}'), '$.deleted_at') IS NULL
	`
	row := s.readDB().QueryRowContext(ctx, query, userID, eventID, userID, userID)

	var id string
	var parentID *string
	var version int
	var createdAt, updatedAt time.Time
	var md, pm string

	if err := row.Scan(&id, &parentID, &version, &createdAt, &updatedAt, &md, &pm); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	return parseExternalEvent(id, parentID, version, createdAt, updatedAt, md, pm), nil
}

// --- Link Operations ---

func (s *SQLiteStore) CreateLink(ctx context.Context, link db.Link) error {
	query := `INSERT INTO links (source_id, target_id, type, created_at) VALUES (?, ?, ?, ?)`
	_, err := s.DB.ExecContext(ctx, query, link.SourceID, link.TargetID, link.Type, link.CreatedAt)
	return err
}

func (s *SQLiteStore) DeleteLink(ctx context.Context, sourceID, targetID string) error {
	query := `DELETE FROM links WHERE source_id = ? AND target_id = ?`
	res, err := s.DB.ExecContext(ctx, query, sourceID, targetID)
	if err != nil {
		return err
	}
	rows, _ := res.RowsAffected()
	if rows == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *SQLiteStore) GetOutlinks(ctx context.Context, sourceID string) ([]db.Link, error) {
	query := `SELECT source_id, target_id, type, created_at FROM links WHERE source_id = ?`
	rows, err := s.readDB().QueryContext(ctx, query, sourceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []db.Link
	for rows.Next() {
		var l db.Link
		if err := rows.Scan(&l.SourceID, &l.TargetID, &l.Type, &l.CreatedAt); err != nil {
			return nil, err
		}
		results = append(results, l)
	}
	return results, nil
}

func (s *SQLiteStore) GetBacklinks(ctx context.Context, targetID string) ([]db.Link, error) {
	query := `SELECT source_id, target_id, type, created_at FROM links WHERE target_id = ?`
	rows, err := s.readDB().QueryContext(ctx, query, targetID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []db.Link
	for rows.Next() {
		var l db.Link
		if err := rows.Scan(&l.SourceID, &l.TargetID, &l.Type, &l.CreatedAt); err != nil {
			return nil, err
		}
		results = append(results, l)
	}
	return results, nil
}

// --- Message Operations ---

func (s *SQLiteStore) GetConversations(ctx context.Context, userID string) ([]*db.User, error) {
	query := `
		SELECT u.id, u.email_blind_index, u.username_blind_index, u.phone_blind_index, u.encrypted_vault, u.encrypted_pepper, u.public_key, COALESCE(u.enabled_extensions, '[]') as enabled_extensions, u.created_at, COALESCE(u.is_verified, 0) as is_verified
		FROM users u
		JOIN (
			SELECT 
				CASE WHEN sender_id = ? THEN recipient_id ELSE sender_id END AS partner_id,
				MAX(created_at) as last_activity
			FROM messages
			WHERE sender_id = ? OR recipient_id = ?
			GROUP BY partner_id
		) m ON u.id = m.partner_id
		ORDER BY m.last_activity DESC
	`
	rows, err := s.readDB().QueryContext(ctx, query, userID, userID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []*db.User
	for rows.Next() {
		var u db.User
		var ext string
		if err := rows.Scan(
			&u.ID,
			&u.EmailHash,
			&u.UsernameHash,
			&u.PhoneHash,
			&u.EncryptedVault,
			&u.EncryptedPepper,
			&u.PublicKey,
			&ext,
			&u.CreatedAt,
			&u.IsVerified,
		); err != nil {
			return nil, err
		}
		u.EnabledExtensions = []byte(ext)
		results = append(results, &u)
	}
	return results, nil
}

func (s *SQLiteStore) CreateMessage(ctx context.Context, msg *Message) error {
	query := `INSERT INTO messages (id, sender_id, recipient_id, content, status, created_at) VALUES (?, ?, ?, ?, ?, ?)`
	_, err := s.DB.ExecContext(ctx, query, msg.ID, msg.SenderID, msg.RecipientID, msg.Content, msg.Status, msg.CreatedAt)
	return err
}

func (s *SQLiteStore) UpdateMessageStatus(ctx context.Context, id string, status string) error {
	query := `UPDATE messages SET status = ? WHERE id = ?`
	_, err := s.DB.ExecContext(ctx, query, status, id)
	return err
}

func (s *SQLiteStore) GetMessage(ctx context.Context, id string) (*Message, error) {
	query := `SELECT id, sender_id, recipient_id, content, status, created_at FROM messages WHERE id = ?`
	row := s.readDB().QueryRowContext(ctx, query, id)
	var m Message
	if err := row.Scan(&m.ID, &m.SenderID, &m.RecipientID, &m.Content, &m.Status, &m.CreatedAt); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &m, nil
}

func (s *SQLiteStore) GetMessages(ctx context.Context, user1, user2 string) ([]*Message, error) {
	// Fetch conversation between user1 AND user2 (both directions)
	query := `
		SELECT id, sender_id, recipient_id, content, status, created_at 
		FROM messages 
		WHERE (sender_id = ? AND recipient_id = ?) 
		   OR (sender_id = ? AND recipient_id = ?)
		ORDER BY created_at ASC
	`
	rows, err := s.readDB().QueryContext(ctx, query, user1, user2, user2, user1)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []*Message
	for rows.Next() {
		var m Message
		if err := rows.Scan(&m.ID, &m.SenderID, &m.RecipientID, &m.Content, &m.Status, &m.CreatedAt); err != nil {
			return nil, err
		}
		results = append(results, &m)
	}
	return results, nil
}

func (s *SQLiteStore) DeleteConversation(ctx context.Context, user1, user2 string) error {
	query := `DELETE FROM messages WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)`
	_, err := s.DB.ExecContext(ctx, query, user1, user2, user2, user1)
	return err
}

// --- Contact Operations ---

func (s *SQLiteStore) CreateContact(ctx context.Context, c *Contact) error {
	query := `INSERT OR IGNORE INTO contacts (id, user_id, contact_id, status, created_at) VALUES (?, ?, ?, ?, ?)`
	_, err := s.DB.ExecContext(ctx, query, c.ID, c.UserID, c.ContactID, c.Status, c.CreatedAt)
	return err
}

func (s *SQLiteStore) GetContactRequests(ctx context.Context, userID string) ([]*Contact, error) {
	// Incoming pending requests (where I am the contact_id)
	query := `
		SELECT c.id, c.user_id, c.contact_id, c.status, c.created_at, COALESCE(p.avatar_seed, u.id), COALESCE(p.avatar_style, 'notionists'), COALESCE(u.username, '')
		FROM contacts c
		LEFT JOIN profiles p ON c.user_id = p.user_id
		LEFT JOIN users u ON c.user_id = u.id
		WHERE c.contact_id = ? AND c.status = 'pending'
	`
	rows, err := s.readDB().QueryContext(ctx, query, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []*Contact
	for rows.Next() {
		var c Contact
		if err := rows.Scan(&c.ID, &c.UserID, &c.ContactID, &c.Status, &c.CreatedAt, &c.AvatarSeed, &c.AvatarStyle, &c.Username); err != nil {
			log.Printf("Error scanning GetContactRequests: %v", err)
			return nil, err
		}
		results = append(results, &c)
	}
	return results, nil
}

// GetContactByID fetches a single contact row by its primary-key UUID.
// Used by handlers to verify ownership before accepting, declining or deleting a contact.
func (s *SQLiteStore) GetContactByID(ctx context.Context, id string) (*Contact, error) {
	query := `SELECT id, user_id, contact_id, status, created_at FROM contacts WHERE id = ?`
	row := s.readDB().QueryRowContext(ctx, query, id)
	var c Contact
	if err := row.Scan(&c.ID, &c.UserID, &c.ContactID, &c.Status, &c.CreatedAt); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &c, nil
}

func (s *SQLiteStore) AcceptContact(ctx context.Context, id string) error {
	query := `UPDATE contacts SET status = 'accepted' WHERE id = ?`
	_, err := s.DB.ExecContext(ctx, query, id)
	return err
}

func (s *SQLiteStore) DeleteContact(ctx context.Context, id string) error {
	query := `DELETE FROM contacts WHERE id = ?`
	_, err := s.DB.ExecContext(ctx, query, id)
	return err
}

func (s *SQLiteStore) GetContacts(ctx context.Context, userID string) ([]*Contact, error) {
	// Return accepted contacts where user is either initiator or receiver
	// We want to return the PARTNER's ID as ContactID in the result for easy frontend use
	query := `
		SELECT 
			c.id, 
			c.user_id, 
			CASE WHEN c.user_id = ? THEN c.contact_id ELSE c.user_id END as contact_partner_id,
			c.status, 
			c.created_at,
			COALESCE(p.avatar_seed, u.id),
			COALESCE(p.avatar_style, 'notionists'),
			COALESCE(u.username, '')
		FROM contacts c
		LEFT JOIN users u ON u.id = (CASE WHEN c.user_id = ? THEN c.contact_id ELSE c.user_id END)
		LEFT JOIN profiles p ON p.user_id = (CASE WHEN c.user_id = ? THEN c.contact_id ELSE c.user_id END)
		WHERE (c.user_id = ? OR c.contact_id = ?) AND c.status = 'accepted'
	`
	rows, err := s.readDB().QueryContext(ctx, query, userID, userID, userID, userID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []*Contact
	for rows.Next() {
		var c Contact
		if err := rows.Scan(&c.ID, &c.UserID, &c.ContactID, &c.Status, &c.CreatedAt, &c.AvatarSeed, &c.AvatarStyle, &c.Username); err != nil {
			log.Printf("Error scanning GetContacts: %v", err)
			return nil, err
		}
		results = append(results, &c)
	}
	return results, nil
}

func (s *SQLiteStore) GetContact(ctx context.Context, user1, user2 string) (*Contact, error) {
	query := `SELECT id, user_id, contact_id, status, created_at FROM contacts WHERE (user_id = ? AND contact_id = ?) OR (user_id = ? AND contact_id = ?)`
	row := s.readDB().QueryRowContext(ctx, query, user1, user2, user2, user1)
	var c Contact
	if err := row.Scan(&c.ID, &c.UserID, &c.ContactID, &c.Status, &c.CreatedAt); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &c, nil
}

// --- Profiles & Social ---

func (s *SQLiteStore) GetProfile(ctx context.Context, userID string) (*db.Profile, error) {
	query := `SELECT user_id, avatar_seed, COALESCE(avatar_style, 'notionists') as avatar_style, COALESCE(avatar_salt, '') as avatar_salt, bio, title, profile_status FROM profiles WHERE user_id = ?`
	row := s.readDB().QueryRowContext(ctx, query, userID)

	var p db.Profile
	if err := row.Scan(&p.UserID, &p.AvatarSeed, &p.AvatarStyle, &p.AvatarSalt, &p.Bio, &p.Title, &p.ProfileStatus); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			// Return a default profile instead of 404 so we can at least show name/verified status if they exist
			p.UserID = userID
			p.AvatarSeed = userID
			p.ProfileStatus = 1 // Default new users to PUBLIC so they can be found and banner doesn't show
		} else {
			return nil, err
		}
	}
	return &p, nil
}

func (s *SQLiteStore) UpsertProfile(ctx context.Context, profile *db.Profile) error {
	query := `
	INSERT INTO profiles (user_id, avatar_seed, avatar_style, avatar_salt, bio, title, profile_status)
		VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(user_id) DO UPDATE SET
			avatar_seed = excluded.avatar_seed,
			avatar_style = excluded.avatar_style,
			avatar_salt = excluded.avatar_salt,
			bio = excluded.bio,
			title = excluded.title,
			profile_status = excluded.profile_status
	`
	_, err := s.DB.ExecContext(ctx, query,
		profile.UserID, profile.AvatarSeed, profile.AvatarStyle, profile.AvatarSalt, profile.Bio, profile.Title, profile.ProfileStatus,
	)
	return err
}

func (s *SQLiteStore) GetRandomProfiles(ctx context.Context, limit int, skipUserID string) ([]*db.SearchResult, error) {
	query := `
		SELECT 'profile' as type, u.id, u.username, COALESCE(p.title, '') as title, u.id as owner_id, COALESCE(u.is_verified, 0) as owner_is_verified, COALESCE(p.bio, '') as bio, COALESCE(p.avatar_seed, u.id) as avatar_seed, COALESCE(p.avatar_style, 'notionists') as avatar_style, COALESCE(p.avatar_salt, '') as avatar_salt
		FROM users u
		LEFT JOIN profiles p ON p.user_id = u.id
		WHERE (COALESCE(p.profile_status, 0) > 0 OR COALESCE(u.is_verified, 0) = 1) AND u.id != ?
		ORDER BY RANDOM()
		LIMIT ?
	`
	rows, err := s.readDB().QueryContext(ctx, query, skipUserID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []*db.SearchResult
	for rows.Next() {
		var r db.SearchResult
		var isVerified int
		if err := rows.Scan(&r.Type, &r.ID, &r.Username, &r.Title, &r.OwnerID, &isVerified, &r.Bio, &r.AvatarSeed, &r.AvatarStyle, &r.AvatarSalt); err != nil {
			return nil, err
		}
		r.OwnerIsVerified = (isVerified == 1)
		results = append(results, &r)
	}
	return results, nil
}

// ListPublicFiles returns public and contact-shared files owned by specific user.
func (s *SQLiteStore) ListPublicFiles(ctx context.Context, ownerID string, viewerID string) ([]*db.File, error) {
	// Check if viewer is a contact of the owner
	isContact := false
	if viewerID != "" && viewerID != ownerID {
		c, err := s.GetContact(ctx, ownerID, viewerID)
		if err == nil && c != nil && c.Status == "accepted" {
			isContact = true
		}
	}

	query := `
		SELECT f.id, f.owner_id, f.parent_id, f.type, f.mime_type, f.size, f.created_at, f.updated_at, f.blob_path,
		       COALESCE(f.visibility, 'private') as visibility, f.public_meta,
		       COALESCE(fs.secured_meta, f.secured_meta, x'') as secured_meta,
		       COALESCE(f.version, 1) as version,
		       COALESCE(NULLIF(f.metadata, ''), '{}') as metadata,
		       COALESCE(NULLIF(f.access_keys, ''), '{}') as access_keys
		FROM files f
		LEFT JOIN file_shares fs ON f.id = fs.file_id AND fs.user_id = ?
		WHERE f.owner_id = ? AND (
			COALESCE(f.visibility, 'private') = 'public' 
			OR (? = 1 AND COALESCE(f.visibility, 'private') = 'contacts')
			OR f.owner_id = ?
		)
		AND json_extract(COALESCE(NULLIF(f.metadata, ''), '{}'), '$.deleted_at') IS NULL
	`
	isContactVal := 0
	if isContact {
		isContactVal = 1
	}

	rows, err := s.readDB().QueryContext(ctx, query, viewerID, ownerID, isContactVal, viewerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []*db.File
	for rows.Next() {
		var f db.File
		var md, ak string
		if err := rows.Scan(
			&f.ID,
			&f.OwnerID,
			&f.ParentID,
			&f.Type,
			&f.MIMEType,
			&f.Size,
			&f.CreatedAt,
			&f.UpdatedAt,
			&f.BlobPath,
			&f.Visibility,
			&f.PublicMeta,
			&f.SecuredMeta,
			&f.Version,
			&md,
			&ak,
		); err != nil {
			return nil, err
		}
		f.Metadata = json.RawMessage(md)
		f.AccessKeys = json.RawMessage(ak)
		results = append(results, &f)
	}
	return results, nil
}

func escapeLike(s string) string {
	s = strings.ReplaceAll(s, `\`, `\\`)
	s = strings.ReplaceAll(s, `%`, `\%`)
	s = strings.ReplaceAll(s, `_`, `\_`)
	return s
}

func (s *SQLiteStore) SearchPublicData(ctx context.Context, searchQuery string, skipUserID string) ([]*db.SearchResult, error) {
	likeQuery := "%" + escapeLike(searchQuery) + "%"

	// Create blind index hash for exact email search
	h := sha256.Sum256([]byte(searchQuery))
	emailHash := hex.EncodeToString(h[:])

	// Search Profiles and Notes
	query := `
		SELECT 'profile' as type, u.id, COALESCE(u.username, '') as username, COALESCE(p.title, '') as title, u.id as owner_id, COALESCE(u.is_verified, 0) as owner_is_verified, COALESCE(p.bio, '') as bio, COALESCE(p.avatar_seed, u.id) as avatar_seed, COALESCE(p.avatar_style, 'notionists') as avatar_style, COALESCE(p.avatar_salt, '') as avatar_salt
		FROM users u
		LEFT JOIN profiles p ON p.user_id = u.id
		WHERE (COALESCE(u.username, '') LIKE ? ESCAPE '\' OR u.email_blind_index = ? OR COALESCE(p.title, '') LIKE ? ESCAPE '\') AND u.id != ?
		
		UNION ALL
		
		SELECT 'note' as type, f.id, COALESCE(u.username, '') as username, json_extract(f.metadata, '$.title') as title, f.owner_id as owner_id, COALESCE(u.is_verified, 0) as owner_is_verified, '' as bio, '' as avatar_seed, 'notionists' as avatar_style, '' as avatar_salt
		FROM files f
		JOIN users u ON f.owner_id = u.id
		WHERE (json_extract(f.metadata, '$.is_public') = 1 OR json_extract(f.metadata, '$.is_public') = 'true' OR json_extract(f.metadata, '$.is_public') = true)
		AND json_extract(f.metadata, '$.title') LIKE ? ESCAPE '\'
		AND u.id != ?
	`

	rows, err := s.readDB().QueryContext(ctx, query, likeQuery, emailHash, likeQuery, skipUserID, likeQuery, skipUserID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []*db.SearchResult
	for rows.Next() {
		r := &db.SearchResult{}
		var isVerified int
		if err := rows.Scan(&r.Type, &r.ID, &r.Username, &r.Title, &r.OwnerID, &isVerified, &r.Bio, &r.AvatarSeed, &r.AvatarStyle, &r.AvatarSalt); err != nil {
			return nil, err
		}
		r.OwnerIsVerified = (isVerified == 1)
		results = append(results, r)
	}
	return results, nil
}

// FileBackup Methods

func (s *SQLiteStore) GetFileBackups(ctx context.Context, fileID string) ([]db.FileBackup, error) {
	query := `SELECT id, file_id, TRIM(slot_name) as slot_name, COALESCE(secured_meta, x'') as secured_meta, COALESCE(access_keys, '{}') as access_keys, COALESCE(version, 1) as version, updated_at FROM file_backups WHERE file_id = ? ORDER BY updated_at DESC`
	rows, err := s.readDB().QueryContext(ctx, query, fileID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var backups []db.FileBackup
	for rows.Next() {
		var b db.FileBackup
		if err := rows.Scan(&b.ID, &b.FileID, &b.SlotName, &b.SecuredMeta, &b.AccessKeys, &b.Version, &b.UpdatedAt); err != nil {
			return nil, err
		}
		backups = append(backups, b)
	}
	return backups, nil
}

func (s *SQLiteStore) GetFileBackup(ctx context.Context, fileID, slotName string) (*db.FileBackup, error) {
	trimmedSlot := strings.TrimSpace(slotName)
	query := `SELECT id, file_id, TRIM(slot_name) as slot_name, encrypted_blob, COALESCE(secured_meta, x'') as secured_meta, COALESCE(access_keys, '{}') as access_keys, COALESCE(version, 1) as version, updated_at FROM file_backups WHERE file_id = ? AND (slot_name = ? OR TRIM(slot_name) = ?)`
	row := s.readDB().QueryRowContext(ctx, query, fileID, slotName, trimmedSlot)
	var b db.FileBackup
	if err := row.Scan(&b.ID, &b.FileID, &b.SlotName, &b.EncryptedBlob, &b.SecuredMeta, &b.AccessKeys, &b.Version, &b.UpdatedAt); err != nil {
		if err == sql.ErrNoRows {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &b, nil
}

func (s *SQLiteStore) UpsertFileBackup(ctx context.Context, b *db.FileBackup) error {
	b.SlotName = strings.TrimSpace(b.SlotName)
	ak := b.AccessKeys
	if len(ak) == 0 {
		ak = json.RawMessage("{}")
	}
	query := `
		INSERT INTO file_backups (id, file_id, slot_name, encrypted_blob, secured_meta, access_keys, version, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(file_id, slot_name) DO UPDATE SET
			encrypted_blob = excluded.encrypted_blob,
			secured_meta   = excluded.secured_meta,
			access_keys    = excluded.access_keys,
			version        = excluded.version,
			updated_at     = excluded.updated_at
	`
	_, err := s.DB.ExecContext(ctx, query, b.ID, b.FileID, b.SlotName, b.EncryptedBlob, b.SecuredMeta, ak, b.Version, b.UpdatedAt)
	return err
}

func (s *SQLiteStore) SoftDeleteFile(ctx context.Context, id string) error {
	nowStr := time.Now().Format(time.RFC3339)
	query := `
		WITH RECURSIVE descendants(id, lvl) AS (
			SELECT id, 0 FROM files WHERE id = ?
			UNION ALL
			SELECT f.id, d.lvl + 1 FROM files f JOIN descendants d ON f.parent_id = d.id
			WHERE d.lvl < 100
		)
		UPDATE files 
		SET metadata = json_set(COALESCE(NULLIF(metadata, ''), '{}'), '$.deleted_at', ?), updated_at = ?
		WHERE id IN (SELECT id FROM descendants)
	`
	_, err := s.DB.ExecContext(ctx, query, id, nowStr, time.Now())
	return err
}

func (s *SQLiteStore) RestoreFile(ctx context.Context, id string) error {
	query := `
		WITH RECURSIVE descendants(id, lvl) AS (
			SELECT id, 0 FROM files WHERE id = ?
			UNION ALL
			SELECT f.id, d.lvl + 1 FROM files f JOIN descendants d ON f.parent_id = d.id
			WHERE d.lvl < 100
		)
		UPDATE files 
		SET metadata = json_remove(COALESCE(NULLIF(metadata, ''), '{}'), '$.deleted_at'), updated_at = ?
		WHERE id IN (SELECT id FROM descendants)
	`
	_, err := s.DB.ExecContext(ctx, query, id, time.Now())
	return err
}

func (s *SQLiteStore) ListTrashedFiles(ctx context.Context, viewerID string) ([]*db.File, error) {
	query := `
		SELECT id, owner_id, parent_id, type, mime_type, size, created_at, updated_at, blob_path, COALESCE(visibility, 'private') as visibility, public_meta, 
			   COALESCE(secured_meta, x'') as secured_meta,
			   'owner' as share_status,
			   'owner' as permission,
			   COALESCE(version, 1) as version,
			   COALESCE(NULLIF(metadata, ''), '{}') as metadata,
			   COALESCE(NULLIF(access_keys, ''), '{}') as access_keys
		FROM files
		WHERE owner_id = ? AND json_extract(metadata, '$.deleted_at') IS NOT NULL
		ORDER BY json_extract(metadata, '$.deleted_at') DESC
	`
	rows, err := s.readDB().QueryContext(ctx, query, viewerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []*db.File
	for rows.Next() {
		var f db.File
		var md, ak string
		err := rows.Scan(
			&f.ID,
			&f.OwnerID,
			&f.ParentID,
			&f.Type,
			&f.MIMEType,
			&f.Size,
			&f.CreatedAt,
			&f.UpdatedAt,
			&f.BlobPath,
			&f.Visibility,
			&f.PublicMeta,
			&f.SecuredMeta,
			&f.ShareStatus,
			&f.Permission,
			&f.Version,
			&md,
			&ak,
		)
		if err != nil {
			return nil, err
		}
		f.Metadata = json.RawMessage(md)
		f.AccessKeys = json.RawMessage(ak)
		out = append(out, &f)
	}
	return out, nil
}

func (s *SQLiteStore) PurgeOldTrashedFiles(ctx context.Context, blobStore BlobStore) error {
	query := `
		SELECT id FROM files 
		WHERE json_extract(metadata, '$.deleted_at') IS NOT NULL 
		  AND datetime(json_extract(metadata, '$.deleted_at')) < datetime('now', '-7 days')
	`
	rows, err := s.DB.QueryContext(ctx, query)
	if err != nil {
		return err
	}
	defer rows.Close()

	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return err
		}
		ids = append(ids, id)
	}

	for _, id := range ids {
		log.Printf("[GC] Permanently deleting old trashed file: %s", id)
		blobPaths, _ := s.GetFileBlobPaths(ctx, id)
		if err := s.DeleteFile(ctx, id); err != nil {
			log.Printf("[GC] Failed to permanently delete old trashed file %s: %v", id, err)
			continue
		}
		if blobStore != nil {
			for _, blobPath := range blobPaths {
				refs, err := s.CountBlobReferencesExcluding(ctx, blobPath, nil)
				if err == nil && refs == 0 {
					_ = blobStore.Delete(ctx, blobPath)
				}
			}
		}
	}
	return nil
}

// --- Yjs WAL & CRDT State Methods ---

// AppendYjsWAL appends an encrypted update to the WAL and returns its sequence ID.
func (s *SQLiteStore) AppendYjsWAL(ctx context.Context, fileID string, keyEpoch uint32, iv, ciphertext []byte) (int64, error) {
	query := `
		INSERT INTO yjs_wal (file_id, key_epoch, iv, ciphertext, created_at)
		VALUES (?, ?, ?, ?, ?)
	`
	res, err := s.DB.ExecContext(ctx, query, fileID, keyEpoch, iv, ciphertext, time.Now().UnixMilli())
	if err != nil {
		return 0, err
	}
	seqID, err := res.LastInsertId()
	if err != nil {
		return 0, err
	}
	return seqID, nil
}

// GetCRDTState retrieves the latest snapshot and subsequent WAL entries for a file.
func (s *SQLiteStore) GetCRDTState(ctx context.Context, fileID, userID string) (*CRDTStateResponse, error) {
	file, err := s.GetAccessibleFile(ctx, fileID, userID)
	if err != nil {
		return nil, err
	}
	if !CanRead(file.Permission) {
		return nil, ErrNotFound
	}

	var snapIVStr, snapCipherStr string
	if len(file.SnapshotIV) > 0 {
		snapIVStr = base64.StdEncoding.EncodeToString(file.SnapshotIV)
	}
	if len(file.Content) > 0 {
		snapCipherStr = base64.StdEncoding.EncodeToString(file.Content)
	}

	epoch := file.KeyEpoch
	if epoch == 0 {
		epoch = 1
	}

	query := `
		SELECT seq_id, key_epoch, iv, ciphertext
		FROM yjs_wal
		WHERE file_id = ? AND seq_id > ?
		ORDER BY seq_id ASC
	`
	rows, err := s.readDB().QueryContext(ctx, query, fileID, file.SnapshotSeqID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	wal := make([]WALEntry, 0)
	for rows.Next() {
		var seqID int64
		var keyEpoch uint32
		var ivBytes, cipherBytes []byte
		if err := rows.Scan(&seqID, &keyEpoch, &ivBytes, &cipherBytes); err != nil {
			return nil, err
		}
		wal = append(wal, WALEntry{
			SeqID:      seqID,
			KeyEpoch:   keyEpoch,
			IV:         base64.StdEncoding.EncodeToString(ivBytes),
			Ciphertext: base64.StdEncoding.EncodeToString(cipherBytes),
		})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	return &CRDTStateResponse{
		SnapshotSeqID:      file.SnapshotSeqID,
		KeyEpoch:           epoch,
		SnapshotIV:         snapIVStr,
		SnapshotCiphertext: snapCipherStr,
		WAL:                wal,
	}, nil
}

// CompactYjsWAL atomically updates the file snapshot and prunes WAL entries up to upToSeqID.
func (s *SQLiteStore) CompactYjsWAL(ctx context.Context, fileID string, upToSeqID int64, keyEpoch uint32, iv, ciphertext []byte) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	query := `
		UPDATE files
		SET snapshot_seq_id = ?, key_epoch = ?, snapshot_iv = ?, content = ?, updated_at = ?
		WHERE id = ?
	`
	res, err := tx.ExecContext(ctx, query, upToSeqID, keyEpoch, iv, ciphertext, time.Now(), fileID)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}

	if _, err := tx.ExecContext(ctx, "DELETE FROM yjs_wal WHERE file_id = ? AND seq_id <= ?", fileID, upToSeqID); err != nil {
		return err
	}

	return tx.Commit()
}

// ResetFileCRDTState atomically clears the WAL and resets the snapshot state for a file.
func (s *SQLiteStore) ResetFileCRDTState(ctx context.Context, fileID string, clearContent bool) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if _, err := tx.ExecContext(ctx, "DELETE FROM yjs_wal WHERE file_id = ?", fileID); err != nil {
		return err
	}

	var query string
	if clearContent {
		query = `UPDATE files SET snapshot_seq_id = 0, snapshot_iv = NULL, content = NULL, updated_at = ? WHERE id = ?`
	} else {
		query = `UPDATE files SET snapshot_seq_id = 0, snapshot_iv = NULL, updated_at = ? WHERE id = ?`
	}
	res, err := tx.ExecContext(ctx, query, time.Now(), fileID)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}

	return tx.Commit()
}

// RevokeShareAndRotateKey revokes access for targetUserID, rotates the key epoch, updates access_keys, secured_meta, snapshot, and purges previous WAL entries.
func (s *SQLiteStore) RevokeShareAndRotateKey(ctx context.Context, fileID, targetUserID string, newKeyEpoch uint32, newAccessKeysJSON, newSecuredMeta string, snapshotIV, snapshotCiphertext []byte) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if targetUserID != "" {
		if _, err := tx.ExecContext(ctx, "DELETE FROM file_shares WHERE file_id = ? AND user_id = ?", fileID, targetUserID); err != nil {
			return err
		}
	}

	ak := newAccessKeysJSON
	if ak == "" {
		ak = "{}"
	}

	query := `
		UPDATE files
		SET key_epoch = ?,
		    access_keys = ?,
		    secured_meta = CASE WHEN ? != '' THEN ? ELSE secured_meta END,
		    snapshot_iv = ?,
		    content = ?,
		    snapshot_seq_id = 0,
		    updated_at = ?
		WHERE id = ?
	`
	res, err := tx.ExecContext(ctx, query, newKeyEpoch, ak, newSecuredMeta, []byte(newSecuredMeta), snapshotIV, snapshotCiphertext, time.Now(), fileID)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}

	if _, err := tx.ExecContext(ctx, "DELETE FROM yjs_wal WHERE file_id = ?", fileID); err != nil {
		return err
	}

	return tx.Commit()
}

// --- Quicknote Models & Store Methods ---

type Quicknote struct {
	Slug               string    `json:"slug"`
	ParentSlug         *string   `json:"parent_slug,omitempty"`
	OwnerID            *string   `json:"owner_id,omitempty"`
	AccessMode         string    `json:"access_mode"`
	Title              string    `json:"title"`
	Content            string    `json:"content"`
	SnapshotIV         []byte    `json:"-"`
	SnapshotCiphertext []byte    `json:"-"`
	SnapshotSeqID      int64     `json:"snapshot_seq_id"`
	CreatedAt          time.Time `json:"created_at"`
	UpdatedAt          time.Time `json:"updated_at"`
}

type QuicknoteAccessRequest struct {
	Slug      string    `json:"slug"`
	UserID    string    `json:"user_id"`
	Username  string    `json:"username"`
	Status    string    `json:"status"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

type QuicknoteTreeNode struct {
	Slug       string  `json:"slug"`
	ParentSlug *string `json:"parent_slug,omitempty"`
	Title      string  `json:"title"`
	Depth      int     `json:"depth"`
}

type QuicknoteWALEntry struct {
	SeqID      int64  `json:"seq_id"`
	Slug       string `json:"slug"`
	KeyEpoch   uint32 `json:"key_epoch"`
	IV         []byte `json:"iv"`
	Ciphertext []byte `json:"ciphertext"`
	CreatedAt  int64  `json:"created_at"`
}

type QuicknoteFile struct {
	ID        string    `json:"id" db:"id"`
	Slug      string    `json:"slug" db:"slug"`
	Name      string    `json:"name" db:"name"`
	MIMEType  string    `json:"mime_type" db:"mime_type"`
	Size      int64     `json:"size" db:"size"`
	BlobPath  string    `json:"blob_path" db:"blob_path"`
	CreatedAt time.Time `json:"created_at" db:"created_at"`
}

const quicknoteSelectCols = `slug, parent_slug, owner_id, COALESCE(access_mode, 'open'), title, content, snapshot_iv, snapshot_ciphertext, COALESCE(snapshot_seq_id, 0), created_at, updated_at`

func scanQuicknote(row *sql.Row) (*Quicknote, error) {
	var qn Quicknote
	var ownerID sql.NullString
	err := row.Scan(
		&qn.Slug,
		&qn.ParentSlug,
		&ownerID,
		&qn.AccessMode,
		&qn.Title,
		&qn.Content,
		&qn.SnapshotIV,
		&qn.SnapshotCiphertext,
		&qn.SnapshotSeqID,
		&qn.CreatedAt,
		&qn.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	if ownerID.Valid && ownerID.String != "" {
		v := ownerID.String
		qn.OwnerID = &v
	}
	return &qn, nil
}

// GetOrCreateQuicknote returns an existing quicknote by slug, or creates one if it does not exist.
func (s *SQLiteStore) GetOrCreateQuicknote(ctx context.Context, slug string, defaultTitle string, parentSlug ...*string) (*Quicknote, error) {
	if defaultTitle == "" {
		defaultTitle = "Untitled Quicknote"
	}
	var pSlug *string
	if len(parentSlug) > 0 && parentSlug[0] != nil {
		pSlug = parentSlug[0]
	}
	now := time.Now()
	insertQuery := `
		INSERT INTO quicknotes (slug, parent_slug, title, content, snapshot_seq_id, created_at, updated_at)
		VALUES (?, ?, ?, '', 0, ?, ?)
		ON CONFLICT(slug) DO NOTHING
	`
	if _, err := s.DB.ExecContext(ctx, insertQuery, slug, pSlug, defaultTitle, now, now); err != nil {
		return nil, err
	}

	selectQuery := `SELECT ` + quicknoteSelectCols + ` FROM quicknotes WHERE slug = ?`
	return scanQuicknote(s.DB.QueryRowContext(ctx, selectQuery, slug))
}

// GetQuicknoteBySlug returns an existing quicknote by slug without auto-creating it.
func (s *SQLiteStore) GetQuicknoteBySlug(ctx context.Context, slug string) (*Quicknote, error) {
	selectQuery := `SELECT ` + quicknoteSelectCols + ` FROM quicknotes WHERE slug = ?`
	return scanQuicknote(s.readDB().QueryRowContext(ctx, selectQuery, slug))
}

// SetQuicknoteOwnerIfUnset assigns owner_id on a quicknote only if it is currently unset.
func (s *SQLiteStore) SetQuicknoteOwnerIfUnset(ctx context.Context, slug, ownerID string) error {
	query := `UPDATE quicknotes SET owner_id = ? WHERE slug = ? AND (owner_id IS NULL OR owner_id = '')`
	_, err := s.DB.ExecContext(ctx, query, ownerID, slug)
	return err
}

// SetQuicknoteAccessMode updates access_mode (and sets owner_id if unset) when called by the owner.
func (s *SQLiteStore) SetQuicknoteAccessMode(ctx context.Context, slug, callerUserID, accessMode string) (*Quicknote, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	selectQuery := `SELECT ` + quicknoteSelectCols + ` FROM quicknotes WHERE slug = ?`
	qn, err := scanQuicknote(tx.QueryRowContext(ctx, selectQuery, slug))
	if err != nil {
		return nil, err
	}

	if qn.OwnerID != nil && *qn.OwnerID != "" && *qn.OwnerID != callerUserID {
		return nil, ErrForbidden
	}

	now := time.Now()
	updateQuery := `
		UPDATE quicknotes
		SET owner_id = COALESCE(NULLIF(owner_id, ''), ?),
		    access_mode = ?,
		    updated_at = ?
		WHERE slug = ?
	`
	if _, err := tx.ExecContext(ctx, updateQuery, callerUserID, accessMode, now, slug); err != nil {
		return nil, err
	}

	updated, err := scanQuicknote(tx.QueryRowContext(ctx, selectQuery, slug))
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return updated, nil
}

// GetQuicknoteAccessRequest returns a user's access request for a quicknote, or ErrNotFound.
func (s *SQLiteStore) GetQuicknoteAccessRequest(ctx context.Context, slug, userID string) (*QuicknoteAccessRequest, error) {
	query := `
		SELECT r.slug, r.user_id, COALESCE(u.username, ''), r.status, r.created_at, r.updated_at
		FROM quicknote_access_requests r
		LEFT JOIN users u ON u.id = r.user_id
		WHERE r.slug = ? AND r.user_id = ?
	`
	var req QuicknoteAccessRequest
	err := s.readDB().QueryRowContext(ctx, query, slug, userID).Scan(
		&req.Slug,
		&req.UserID,
		&req.Username,
		&req.Status,
		&req.CreatedAt,
		&req.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &req, nil
}

// UpsertQuicknoteAccessRequest creates or updates an access request to 'pending' unless already 'approved'.
func (s *SQLiteStore) UpsertQuicknoteAccessRequest(ctx context.Context, slug, userID string) (*QuicknoteAccessRequest, error) {
	now := time.Now()
	upsertQuery := `
		INSERT INTO quicknote_access_requests (slug, user_id, status, created_at, updated_at)
		VALUES (?, ?, 'pending', ?, ?)
		ON CONFLICT(slug, user_id) DO UPDATE SET
			status = CASE WHEN quicknote_access_requests.status = 'approved' THEN 'approved' ELSE 'pending' END,
			updated_at = excluded.updated_at
	`
	if _, err := s.DB.ExecContext(ctx, upsertQuery, slug, userID, now, now); err != nil {
		return nil, err
	}

	selectQuery := `
		SELECT r.slug, r.user_id, COALESCE(u.username, ''), r.status, r.created_at, r.updated_at
		FROM quicknote_access_requests r
		LEFT JOIN users u ON u.id = r.user_id
		WHERE r.slug = ? AND r.user_id = ?
	`
	var req QuicknoteAccessRequest
	err := s.DB.QueryRowContext(ctx, selectQuery, slug, userID).Scan(
		&req.Slug,
		&req.UserID,
		&req.Username,
		&req.Status,
		&req.CreatedAt,
		&req.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	return &req, nil
}

// ListQuicknoteAccessRequests lists all access requests for a quicknote ordered by updated_at DESC.
func (s *SQLiteStore) ListQuicknoteAccessRequests(ctx context.Context, slug string) ([]*QuicknoteAccessRequest, error) {
	query := `
		SELECT r.slug, r.user_id, COALESCE(u.username, ''), r.status, r.created_at, r.updated_at
		FROM quicknote_access_requests r
		LEFT JOIN users u ON u.id = r.user_id
		WHERE r.slug = ?
		ORDER BY r.updated_at DESC
	`
	rows, err := s.readDB().QueryContext(ctx, query, slug)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	requests := make([]*QuicknoteAccessRequest, 0)
	for rows.Next() {
		var req QuicknoteAccessRequest
		if err := rows.Scan(
			&req.Slug,
			&req.UserID,
			&req.Username,
			&req.Status,
			&req.CreatedAt,
			&req.UpdatedAt,
		); err != nil {
			return nil, err
		}
		requests = append(requests, &req)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return requests, nil
}

// ResolveQuicknoteAccessRequest updates or inserts an access request with status "approved" or "denied".
func (s *SQLiteStore) ResolveQuicknoteAccessRequest(ctx context.Context, slug, targetUserID, status string) error {
	if status != "approved" && status != "denied" {
		return fmt.Errorf("invalid access request status: %q", status)
	}

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var exists int
	if err := tx.QueryRowContext(ctx, `SELECT 1 FROM quicknotes WHERE slug = ?`, slug).Scan(&exists); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}

	now := time.Now()
	query := `
		INSERT INTO quicknote_access_requests (slug, user_id, status, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(slug, user_id) DO UPDATE SET
			status = excluded.status,
			updated_at = excluded.updated_at
	`
	if _, err := tx.ExecContext(ctx, query, slug, targetUserID, status, now, now); err != nil {
		return err
	}

	return tx.Commit()
}

// SaveQuicknote creates or updates the title, content, and updated_at timestamp for a quicknote.
func (s *SQLiteStore) SaveQuicknote(ctx context.Context, slug, title, content string, parentSlug ...*string) error {
	var pSlug *string
	if len(parentSlug) > 0 && parentSlug[0] != nil {
		pSlug = parentSlug[0]
	}
	now := time.Now()
	query := `
		INSERT INTO quicknotes (slug, parent_slug, title, content, snapshot_seq_id, created_at, updated_at)
		VALUES (?, ?, ?, ?, 0, ?, ?)
		ON CONFLICT(slug) DO UPDATE SET
			title = excluded.title,
			content = CASE WHEN excluded.content != '' THEN excluded.content ELSE quicknotes.content END,
			parent_slug = COALESCE(excluded.parent_slug, quicknotes.parent_slug),
			updated_at = excluded.updated_at
	`
	_, err := s.DB.ExecContext(ctx, query, slug, pSlug, title, content, now, now)
	if err != nil {
		return fmt.Errorf("failed to save quicknote: %w", err)
	}
	return nil
}

// GetQuicknoteTree returns the hierarchical tree of quicknotes containing the given slug.
func (s *SQLiteStore) GetQuicknoteTree(ctx context.Context, slug string) ([]QuicknoteTreeNode, error) {
	query := `
		WITH RECURSIVE
		ancestors(slug, parent_slug, lvl) AS (
			SELECT slug, parent_slug, 0
			FROM quicknotes
			WHERE slug = ?
			UNION ALL
			SELECT q.slug, q.parent_slug, a.lvl + 1
			FROM quicknotes q
			JOIN ancestors a ON q.slug = a.parent_slug
			WHERE a.lvl < 100
		),
		root_node AS (
			SELECT slug
			FROM ancestors
			WHERE parent_slug IS NULL OR parent_slug = ''
			ORDER BY lvl DESC
			LIMIT 1
		),
		tree(slug, parent_slug, title, depth, created_at) AS (
			SELECT q.slug, q.parent_slug, q.title, 0, q.created_at
			FROM quicknotes q
			JOIN root_node r ON q.slug = r.slug
			UNION ALL
			SELECT c.slug, c.parent_slug, c.title, t.depth + 1, c.created_at
			FROM quicknotes c
			JOIN tree t ON c.parent_slug = t.slug
			WHERE t.depth < 100
		)
		SELECT slug, parent_slug, title, depth
		FROM tree
		ORDER BY depth ASC, created_at ASC, title ASC;
	`
	rows, err := s.readDB().QueryContext(ctx, query, slug)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var nodes []QuicknoteTreeNode
	for rows.Next() {
		var n QuicknoteTreeNode
		if err := rows.Scan(&n.Slug, &n.ParentSlug, &n.Title, &n.Depth); err != nil {
			return nil, err
		}
		nodes = append(nodes, n)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if len(nodes) == 0 {
		var n QuicknoteTreeNode
		err := s.readDB().QueryRowContext(ctx, "SELECT slug, parent_slug, title FROM quicknotes WHERE slug = ?", slug).Scan(
			&n.Slug,
			&n.ParentSlug,
			&n.Title,
		)
		if err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return nil, ErrNotFound
			}
			return nil, err
		}
		n.Depth = 0
		return []QuicknoteTreeNode{n}, nil
	}

	return nodes, nil
}

// GetQuicknoteCRDTState returns the quicknote snapshot information and all subsequent WAL entries.
func (s *SQLiteStore) GetQuicknoteCRDTState(ctx context.Context, slug string) (*Quicknote, []QuicknoteWALEntry, error) {
	selectQuery := `SELECT ` + quicknoteSelectCols + ` FROM quicknotes WHERE slug = ?`
	qn, err := scanQuicknote(s.readDB().QueryRowContext(ctx, selectQuery, slug))
	if err != nil {
		return nil, nil, err
	}

	walQuery := `
		SELECT seq_id, slug, key_epoch, iv, ciphertext, created_at
		FROM quicknote_wal
		WHERE slug = ? AND seq_id > ?
		ORDER BY seq_id ASC
	`
	rows, err := s.readDB().QueryContext(ctx, walQuery, slug, qn.SnapshotSeqID)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()

	entries := make([]QuicknoteWALEntry, 0)
	for rows.Next() {
		var entry QuicknoteWALEntry
		if err := rows.Scan(
			&entry.SeqID,
			&entry.Slug,
			&entry.KeyEpoch,
			&entry.IV,
			&entry.Ciphertext,
			&entry.CreatedAt,
		); err != nil {
			return nil, nil, err
		}
		entries = append(entries, entry)
	}
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}

	return qn, entries, nil
}

// AppendQuicknoteWAL inserts a new WAL entry and returns the generated seq_id.
func (s *SQLiteStore) AppendQuicknoteWAL(ctx context.Context, slug string, keyEpoch uint32, iv, ciphertext []byte) (int64, error) {
	if keyEpoch == 0 {
		keyEpoch = 1
	}
	query := `
		INSERT INTO quicknote_wal (slug, key_epoch, iv, ciphertext, created_at)
		VALUES (?, ?, ?, ?, ?)
	`
	res, err := s.DB.ExecContext(ctx, query, slug, keyEpoch, iv, ciphertext, time.Now().UnixMilli())
	if err != nil {
		return 0, err
	}
	seqID, err := res.LastInsertId()
	if err != nil {
		return 0, err
	}
	return seqID, nil
}

// CompactQuicknoteSnapshot updates the snapshot and prunes WAL entries up to upToSeqID.
func (s *SQLiteStore) CompactQuicknoteSnapshot(ctx context.Context, slug string, iv, ciphertext []byte, upToSeqID int64) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	query := `
		UPDATE quicknotes
		SET snapshot_iv = ?, snapshot_ciphertext = ?, snapshot_seq_id = ?, updated_at = ?
		WHERE slug = ?
	`
	res, err := tx.ExecContext(ctx, query, iv, ciphertext, upToSeqID, time.Now(), slug)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}

	if _, err := tx.ExecContext(ctx, "DELETE FROM quicknote_wal WHERE slug = ? AND seq_id <= ?", slug, upToSeqID); err != nil {
		return err
	}

	return tx.Commit()
}

// GetQuicknoteFiles returns all files associated with a quicknote, ordered by created_at ascending.
func (s *SQLiteStore) GetQuicknoteFiles(ctx context.Context, slug string) ([]QuicknoteFile, error) {
	query := `
		SELECT id, slug, name, mime_type, size, blob_path, created_at
		FROM quicknote_files
		WHERE slug = ?
		ORDER BY created_at ASC
	`
	rows, err := s.readDB().QueryContext(ctx, query, slug)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	files := make([]QuicknoteFile, 0)
	for rows.Next() {
		var f QuicknoteFile
		var mimeType sql.NullString
		if err := rows.Scan(
			&f.ID,
			&f.Slug,
			&f.Name,
			&mimeType,
			&f.Size,
			&f.BlobPath,
			&f.CreatedAt,
		); err != nil {
			return nil, err
		}
		f.MIMEType = mimeType.String
		files = append(files, f)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	return files, nil
}

// GetQuicknoteFile returns a specific file by quicknote slug and file ID.
func (s *SQLiteStore) GetQuicknoteFile(ctx context.Context, slug string, fileID string) (*QuicknoteFile, error) {
	query := `
		SELECT id, slug, name, mime_type, size, blob_path, created_at
		FROM quicknote_files
		WHERE slug = ? AND id = ?
	`
	var f QuicknoteFile
	var mimeType sql.NullString
	err := s.readDB().QueryRowContext(ctx, query, slug, fileID).Scan(
		&f.ID,
		&f.Slug,
		&f.Name,
		&mimeType,
		&f.Size,
		&f.BlobPath,
		&f.CreatedAt,
	)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, sql.ErrNoRows
		}
		return nil, err
	}
	f.MIMEType = mimeType.String
	return &f, nil
}

// CreateQuicknoteFile inserts a new quicknote file record.
func (s *SQLiteStore) CreateQuicknoteFile(ctx context.Context, file *QuicknoteFile) error {
	query := `
		INSERT INTO quicknote_files (id, slug, name, mime_type, size, blob_path, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`
	_, err := s.DB.ExecContext(ctx, query,
		file.ID,
		file.Slug,
		file.Name,
		file.MIMEType,
		file.Size,
		file.BlobPath,
		file.CreatedAt,
	)
	return err
}

// DeleteQuicknoteFile deletes a quicknote file record by slug and file ID.
func (s *SQLiteStore) DeleteQuicknoteFile(ctx context.Context, slug string, fileID string) error {
	query := `DELETE FROM quicknote_files WHERE slug = ? AND id = ?`
	res, err := s.DB.ExecContext(ctx, query, slug, fileID)
	if err != nil {
		return fmt.Errorf("failed to delete quicknote file: %w", err)
	}
	rows, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if rows == 0 {
		return sql.ErrNoRows
	}
	return nil
}

// GetQuicknoteTotalStorage returns the total storage in bytes used by all files in a quicknote.
func (s *SQLiteStore) GetQuicknoteTotalStorage(ctx context.Context, slug string) (int64, error) {
	query := `SELECT COALESCE(SUM(size), 0) FROM quicknote_files WHERE slug = ?`
	var total int64
	err := s.readDB().QueryRowContext(ctx, query, slug).Scan(&total)
	if err != nil {
		return 0, err
	}
	return total, nil
}

// GetTotalQuicknotesStorage returns the total storage in bytes used across all quicknote files.
func (s *SQLiteStore) GetTotalQuicknotesStorage(ctx context.Context) (int64, error) {
	query := `SELECT COALESCE(SUM(size), 0) FROM quicknote_files`
	var total int64
	err := s.readDB().QueryRowContext(ctx, query).Scan(&total)
	if err != nil {
		return 0, err
	}
	return total, nil
}

// QuicknoteFileExists returns true if a quicknote file with the given ID exists.
func (s *SQLiteStore) QuicknoteFileExists(ctx context.Context, id string) (bool, error) {
	query := `SELECT COUNT(1) FROM quicknote_files WHERE id = ?`
	var count int
	err := s.readDB().QueryRowContext(ctx, query, id).Scan(&count)
	if err != nil {
		return false, err
	}
	return count > 0, nil
}

// GetFileTotalStorage returns the total storage in bytes used by child files of a parent file.
func (s *SQLiteStore) GetFileTotalStorage(ctx context.Context, parentFileID string) (int64, error) {
	query := `SELECT COALESCE(SUM(size), 0) FROM files WHERE parent_file_id = ?`
	var total int64
	err := s.readDB().QueryRowContext(ctx, query, parentFileID).Scan(&total)
	if err != nil {
		return 0, err
	}
	return total, nil
}


