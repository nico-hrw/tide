package db

import (
	"context"
	"encoding/json"
	"time"
)

// User represents the users table.
type User struct {
	ID string `json:"id" db:"id"` // UUID

	// Blind Indexes (Hashes) for Lookup
	EmailHash    *string `json:"-" db:"email_blind_index"`
	UsernameHash *string `json:"-" db:"username_blind_index"`
	PhoneHash    *string `json:"-" db:"phone_blind_index"`

	// Zero-Knowledge Encrypted Values
	EncryptedVault  []byte `json:"encrypted_vault" db:"encrypted_vault"`
	EncryptedPepper []byte `json:"encrypted_pepper" db:"encrypted_pepper"`

	// Legacy/Direct Access (May be mapped from API tokens rather than DB directly)
	Username string `json:"username,omitempty" db:"username"`
	Email    string `json:"email,omitempty" db:"-"`
	Phone    string `json:"phone,omitempty" db:"-"`

	PublicKey string `json:"public_key" db:"public_key"` // Public known

	// PIN fields
	PinHash   *string `json:"-" db:"pin_hash"`
	LoginCode *string `json:"-" db:"login_code"`

	EnabledExtensions json.RawMessage `json:"enabled_extensions" db:"enabled_extensions"`

	IsVerified bool `json:"is_verified" db:"is_verified"`

	CreatedAt time.Time `json:"created_at" db:"created_at"`
}

// FileType enum for File.Type
type FileType string

const (
	FileTypeFile   FileType = "file"
	FileTypeFolder FileType = "folder"
	FileTypeNote   FileType = "note"
	FileTypeEvent  FileType = "event"
)

// File represents the files table.
type File struct {
	ID          string          `json:"id" db:"id"`                         // UUID
	OwnerID     string          `json:"owner_id" db:"owner_id"`             // UUID
	ParentID    *string         `json:"parent_id,omitempty" db:"parent_id"` // UUID, nullable
	Type        FileType        `json:"type" db:"type"`
	MIMEType    *string         `json:"mime_type,omitempty" db:"mime_type"`
	Size        int64           `json:"size" db:"size"`
	CreatedAt   time.Time       `json:"created_at" db:"created_at"`
	UpdatedAt   time.Time       `json:"updated_at" db:"updated_at"`
	BlobPath    *string         `json:"blob_path,omitempty" db:"blob_path"`
	Visibility  string          `json:"visibility" db:"visibility"`     // 'private' or 'public'
	PublicMeta  json.RawMessage `json:"public_meta" db:"public_meta"`   // JSONB
	SecuredMeta []byte          `json:"secured_meta" db:"secured_meta"` // BYTEA
	ShareStatus string          `json:"share_status,omitempty" db:"share_status"`
	Permission  string          `json:"permission,omitempty" db:"permission"`
	CanReshare  bool            `json:"can_reshare,omitempty" db:"can_reshare"`
	Version     int             `json:"version" db:"version"`
	Metadata    json.RawMessage `json:"metadata" db:"metadata"`
	AccessKeys  json.RawMessage `json:"access_keys" db:"access_keys"`
	ParentFileID  *string `json:"parent_file_id,omitempty" db:"parent_file_id"`
	KeyEpoch      uint32  `json:"key_epoch" db:"key_epoch"`
	SnapshotSeqID int64   `json:"snapshot_seq_id" db:"snapshot_seq_id"`
	SnapshotIV    []byte  `json:"snapshot_iv,omitempty" db:"snapshot_iv"`
	Content       []byte  `json:"content,omitempty" db:"content"`
}

// Task represents the tasks table for E2EE tasks
type Task struct {
	ID             string    `json:"id" db:"id"`
	UserID         string    `json:"user_id" db:"user_id"`
	EncryptedVault []byte    `json:"encrypted_vault" db:"encrypted_vault"`
	CreatedAt      time.Time `json:"created_at" db:"created_at"`
	UpdatedAt      time.Time `json:"updated_at" db:"updated_at"`
}

// Todo represents a todo item for external and REST API access.
type Todo struct {
	ID             string     `json:"id" db:"id"`
	UserID         string     `json:"user_id" db:"user_id"`
	Title          string     `json:"title" db:"title"`
	Description    string     `json:"description" db:"description"`
	Status         string     `json:"status" db:"status"`
	Priority       string     `json:"priority" db:"priority"`
	DueDate        string     `json:"due_date" db:"due_date"`
	ScheduledDate  string     `json:"scheduled_date" db:"scheduled_date"`
	Tags           []string   `json:"tags" db:"tags"`
	Color          string     `json:"color" db:"color"`
	IsCompleted    bool       `json:"is_completed" db:"is_completed"`
	CompletedAt    *time.Time `json:"completed_at,omitempty" db:"completed_at"`
	IsOverdue      bool       `json:"is_overdue"`
	Folder         string     `json:"folder,omitempty"`
	LinkedNoteID   string     `json:"linked_note_id,omitempty"`
	Recurrence     string     `json:"recurrence,omitempty"`
	RecurrenceRule string     `json:"recurrence_rule,omitempty"`
	RecurrenceEnd  string     `json:"recurrence_end,omitempty"`
	CompletedDates []string   `json:"completed_dates"`
	ShowInCalendar bool       `json:"show_in_calendar"`
	IsArchived     bool       `json:"is_archived"`
	ParentID       string     `json:"parent_id,omitempty"`
	SortOrder      int        `json:"order"`
	// Safe is the workspace the todo belongs to ("" means main); LinkedSafes lists extra workspaces it is shown in.
	Safe           string     `json:"safe,omitempty"`
	LinkedSafes    []string   `json:"linked_safes,omitempty"`
	CreatedAt      time.Time  `json:"created_at" db:"created_at"`
	UpdatedAt      time.Time  `json:"updated_at" db:"updated_at"`
}

// DB defines the interface for database operations.
type DB interface {
	CreateUser(ctx context.Context, user *User) error
	GetUser(ctx context.Context, id string) (*User, error)
	// Add other methods as needed
}

// Profile represents the user's public profile data
type Profile struct {
	UserID        string `json:"user_id" db:"user_id"`
	AvatarSeed    string `json:"avatar_seed" db:"avatar_seed"`
	AvatarStyle   string `json:"avatar_style" db:"avatar_style"`
	AvatarSalt    string `json:"avatar_salt" db:"avatar_salt"`
	Bio           string `json:"bio" db:"bio"`
	Title         string `json:"title" db:"title"`
	ProfileStatus int    `json:"profile_status" db:"profile_status"`
}

// SearchResult represents an item found via global search.
type SearchResult struct {
	Type            string `json:"type"` // "profile" or "note"
	ID              string `json:"id"`
	Title           string `json:"title"`
	Username        string `json:"username"`
	OwnerID         string `json:"owner_id"`
	OwnerIsVerified bool   `json:"owner_is_verified"`
	Bio             string `json:"bio,omitempty"`
	AvatarSeed      string `json:"avatar_seed,omitempty"`
	AvatarSalt      string `json:"avatar_salt,omitempty"`
	AvatarStyle     string `json:"avatar_style,omitempty"`
}

// FileShare represents a row in file_shares: who has access to a file with what permission.
type FileShare struct {
	FileID      string    `json:"file_id" db:"file_id"`
	UserID      string    `json:"user_id" db:"user_id"`
	Status      string    `json:"status" db:"status"`         // 'pending' | 'accepted'
	Permission  string    `json:"permission" db:"permission"` // 'view' | 'edit' | 'share'
	CanReshare  bool      `json:"can_reshare" db:"can_reshare"`
	CreatedAt   time.Time `json:"created_at" db:"created_at"`
	Username    string    `json:"username,omitempty"`
	AvatarSeed  string    `json:"avatar_seed,omitempty"`
	AvatarSalt  string    `json:"avatar_salt,omitempty"`
	AvatarStyle string    `json:"avatar_style,omitempty"`
}

type FileBackup struct {
	ID            string `json:"id" db:"id"`
	FileID        string `json:"file_id" db:"file_id"`
	SlotName      string `json:"slot_name" db:"slot_name"`
	EncryptedBlob []byte `json:"encrypted_blob" db:"encrypted_blob"`
	SecuredMeta   []byte `json:"secured_meta" db:"secured_meta"`
	// [FIX MITTEL-6] V2 fields — required for envelope-encrypted backups to be restorable.
	// Without access_keys the recipient cannot unwrap the DEK and the backup is useless.
	AccessKeys json.RawMessage `json:"access_keys" db:"access_keys"`
	Version    int             `json:"version" db:"version"`
	UpdatedAt  time.Time       `json:"updated_at" db:"updated_at"`
}

// ApprovalModeMap stores per-resource approval policy ("auto" | "confirm") for an API token.
type ApprovalModeMap map[string]string

// APIToken represents a personal access token for external API access.
type APIToken struct {
	ID           string          `json:"id" db:"id"`
	UserID       string          `json:"user_id" db:"user_id"`
	Name         string          `json:"name" db:"name"`
	TokenHash    string          `json:"-" db:"token_hash"`
	TokenPrefix  string          `json:"token_prefix" db:"token_prefix"`
	Scopes       []string        `json:"scopes" db:"scopes"`
	ApprovalMode ApprovalModeMap `json:"approval_mode" db:"approval_mode"`
	CreatedAt    time.Time       `json:"created_at" db:"created_at"`
	ExpiresAt    *time.Time      `json:"expires_at" db:"expires_at"`
	LastUsedAt   *time.Time      `json:"last_used_at" db:"last_used_at"`
}

// ExternalEvent represents a calendar event returned to external API consumers.
type ExternalEvent struct {
	ID             string    `json:"id"`
	Title          string    `json:"title"`
	Start          string    `json:"start"`
	End            string    `json:"end"`
	AllDay         bool      `json:"all_day"`
	Color          string    `json:"color,omitempty"`
	Description    string    `json:"description,omitempty"`
	Location       string    `json:"location,omitempty"`
	ParentID       *string   `json:"parent_id,omitempty"`
	GroupIDs       []string  `json:"group_ids,omitempty"`
	Tags           []string  `json:"tags,omitempty"`
	RecurrenceRule string    `json:"recurrence_rule,omitempty"`
	RecurrenceEnd  string    `json:"recurrence_end,omitempty"`
	Exdates        []string  `json:"exdates,omitempty"`
	CompletedDates []string  `json:"completed_dates,omitempty"`
	IsTask         bool      `json:"is_task,omitempty"`
	IsCompleted    bool      `json:"is_completed,omitempty"`
	IsCancelled    bool      `json:"is_cancelled,omitempty"`
	IsImportant    bool      `json:"is_important,omitempty"`
	Effect         string    `json:"effect,omitempty"`
	// Safe is the workspace the event belongs to ("main" when none is stored).
	Safe           string    `json:"safe"`
	Version        int       `json:"version,omitempty"`
	Source         string    `json:"source"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}

// ExternalNoteListItem represents a note item returned in external list API.
type ExternalNoteListItem struct {
	ID          string    `json:"id"`
	Title       string    `json:"title"`
	ParentID    *string   `json:"parent_id"`
	Safe        string    `json:"safe,omitempty"`
	LinkedSafes []string  `json:"linked_safes,omitempty"`
	TagIDs      []string  `json:"tag_ids,omitempty"`
	Icon        string    `json:"icon,omitempty"`
	Color       string    `json:"color,omitempty"`
	Encrypted   bool      `json:"encrypted"`
	Version     int       `json:"version,omitempty"`
	UpdatedAt   time.Time `json:"updated_at"`
}

// ExternalNote represents a single note returned in external API with content.
type ExternalNote struct {
	ID          string    `json:"id"`
	Title       string    `json:"title"`
	Content     string    `json:"content"`
	ParentID    *string   `json:"parent_id"`
	Safe        string    `json:"safe,omitempty"`
	LinkedSafes []string  `json:"linked_safes,omitempty"`
	TagIDs      []string  `json:"tag_ids,omitempty"`
	Icon        string    `json:"icon,omitempty"`
	Color       string    `json:"color,omitempty"`
	Encrypted   bool      `json:"encrypted"`
	Version     int       `json:"version,omitempty"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

// ExternalFolder represents a folder returned to external API consumers.
type ExternalFolder struct {
	ID        string    `json:"id"`
	Title     string    `json:"title"`
	ParentID  *string   `json:"parent_id"`
	Color     string    `json:"color,omitempty"`
	Safe      string    `json:"safe,omitempty"`
	Icon      string    `json:"icon,omitempty"`
	Version   int       `json:"version,omitempty"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// ExternalTag represents a tag returned to external API consumers.
type ExternalTag struct {
	ID        string    `json:"id"`
	Title     string    `json:"title"`
	Color     string    `json:"color,omitempty"`
	Effect    string    `json:"effect,omitempty"`
	Version   int       `json:"version,omitempty"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// ExternalWorkspace represents a workspace/safe summary returned to external API consumers.
type ExternalWorkspace struct {
	Name      string `json:"name"`
	IsDefault bool   `json:"is_default"`
	IsActive  bool   `json:"is_active"`
	FileCount int    `json:"file_count"`
}

// UserSettingsRecord represents a user's workspace and preference settings.
type UserSettingsRecord struct {
	UserID           string                 `json:"user_id" db:"user_id"`
	Workspaces       []string               `json:"workspaces" db:"workspaces"`
	ActiveWorkspaces []string               `json:"active_workspaces" db:"active_workspaces"`
	Preferences      map[string]interface{} `json:"preferences" db:"preferences"`
	UpdatedAt        time.Time              `json:"updated_at" db:"updated_at"`
}

// AIProposal represents a staged AI write operation awaiting user approval.
type AIProposal struct {
	ID           string          `json:"id" db:"id"`
	UserID       string          `json:"user_id" db:"user_id"`
	TokenID      string          `json:"token_id" db:"token_id"`
	BatchID      string          `json:"batch_id" db:"batch_id"`
	BatchTitle   string          `json:"batch_title" db:"batch_title"`
	ResourceType string          `json:"resource_type" db:"resource_type"` // "note" | "event" | "todo"
	Action       string          `json:"action" db:"action"`               // "create" | "update" | "delete"
	TargetID     *string         `json:"target_id,omitempty" db:"target_id"`
	Title        string          `json:"title" db:"title"`
	Payload      json.RawMessage `json:"payload" db:"payload"`
	Status       string          `json:"status" db:"status"` // "pending" | "accepted" | "rejected"
	CreatedAt    time.Time       `json:"created_at" db:"created_at"`
	ResolvedAt   *time.Time      `json:"resolved_at,omitempty" db:"resolved_at"`
}

// AIWorkspaceKey stores a Workspace AI Key (WAK) wrapped with the user's RSA public key.
type AIWorkspaceKey struct {
	UserID     string    `json:"user_id" db:"user_id"`
	Workspace  string    `json:"workspace" db:"workspace"`
	WrappedWAK string    `json:"wrapped_wak" db:"wrapped_wak"`
	KeyVersion int       `json:"key_version" db:"key_version"`
	CreatedAt  time.Time `json:"created_at" db:"created_at"`
	UpdatedAt  time.Time `json:"updated_at" db:"updated_at"`
}

// AITokenWorkspaceKey stores a Workspace AI Key (WAK) wrapped for a specific API token.
type AITokenWorkspaceKey struct {
	TokenID    string    `json:"token_id" db:"token_id"`
	UserID     string    `json:"user_id" db:"user_id"`
	Workspace  string    `json:"workspace" db:"workspace"`
	WrappedWAK string    `json:"wrapped_wak" db:"wrapped_wak"`
	CreatedAt  time.Time `json:"created_at" db:"created_at"`
}

// AIReport stores a morning/periodic AI briefing report for the Home page.
type AIReport struct {
	ID         string          `json:"id" db:"id"`
	UserID     string          `json:"user_id" db:"user_id"`
	TokenID    string          `json:"token_id" db:"token_id"`
	ReportDate string          `json:"report_date" db:"report_date"`
	Title      string          `json:"title" db:"title"`
	Summary    string          `json:"summary" db:"summary"`
	Sections   json.RawMessage `json:"sections" db:"sections"`
	Metadata   json.RawMessage `json:"metadata" db:"metadata"`
	CreatedAt  time.Time       `json:"created_at" db:"created_at"`
}

