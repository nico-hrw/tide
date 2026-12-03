package db

import (
	"encoding/json"
	"time"
)

// Activity is one entry of the activity feed shown on the Home page.
//
// Plugins and integrations report activities through the REST interface (see web/docs/extensions/ACTIVITY_FEED.md).
// The server stores them in plain text (like todos), so everything a plugin sends must be fit for the server to read.
type Activity struct {
	ID     string `json:"id"`
	UserID string `json:"-"`

	// Identity. Source is the plugin id ("mail"); ExternalID is the plugin's own id for the thing the activity is about.
	// A second report with the same (Source, ExternalID) updates the existing entry instead of creating a duplicate.
	Source      string `json:"source"`
	SourceLabel string `json:"source_label,omitempty"`
	ExternalID  string `json:"external_id,omitempty"`
	// Type is "<domain>.<verb>", e.g. "mail.received". Category groups types for the filter bar.
	Type     string `json:"type"`
	Category string `json:"category"`

	// Content.
	Title      string `json:"title"`
	Summary    string `json:"summary,omitempty"`
	Body       string `json:"body,omitempty"`
	BodyFormat string `json:"body_format,omitempty"`

	// People. Actor is who caused the activity (a sender, a collaborator); system activities have none.
	Actor        *ActivityActor  `json:"actor,omitempty"`
	Participants []ActivityActor `json:"participants,omitempty"`

	// State.
	OccurredAt time.Time  `json:"occurred_at"`
	CreatedAt  time.Time  `json:"created_at"`
	UpdatedAt  time.Time  `json:"updated_at"`
	Importance string     `json:"importance"`
	Read       bool       `json:"read"`
	ReadAt     *time.Time `json:"read_at,omitempty"`
	Archived   bool       `json:"archived"`
	ExpiresAt  *time.Time `json:"expires_at,omitempty"`

	// Navigation and attachments.
	Links       []ActivityLink       `json:"links,omitempty"`
	Attachments []ActivityAttachment `json:"attachments,omitempty"`

	// Filtering helpers.
	Tags     []string `json:"tags,omitempty"`
	GroupKey string   `json:"group_key,omitempty"`
	Safe     string   `json:"safe,omitempty"`

	// Data is free-form, plugin-specific JSON (max 16 KiB). The server never interprets it.
	Data json.RawMessage `json:"data,omitempty"`
}

// ActivityActor describes a person or system. Kind is "person", "system" or "bot".
type ActivityActor struct {
	ID        string `json:"id,omitempty"`
	Name      string `json:"name,omitempty"`
	Email     string `json:"email,omitempty"`
	AvatarURL string `json:"avatar_url,omitempty"`
	Kind      string `json:"kind,omitempty"`
}

// ActivityLink is something the user can follow. Either URL (external, http/https/mailto/tel only) or
// Target (an object inside Tide) is set. Rel tells the UI what the link is for ("open", "reply", "source", ...).
type ActivityLink struct {
	Rel    string          `json:"rel,omitempty"`
	Label  string          `json:"label,omitempty"`
	URL    string          `json:"url,omitempty"`
	Target *ActivityTarget `json:"target,omitempty"`
}

// ActivityTarget points at an object inside Tide: note, event, todo, file, view or plugin.
type ActivityTarget struct {
	Type string `json:"type"`
	ID   string `json:"id,omitempty"`
}

// ActivityAttachment describes a file that belongs to an activity. Tide does not store the bytes:
// URL (optional) is where the user can open or download the file.
type ActivityAttachment struct {
	ID           string `json:"id,omitempty"`
	Name         string `json:"name"`
	MimeType     string `json:"mime_type,omitempty"`
	Size         int64  `json:"size,omitempty"`
	Kind         string `json:"kind,omitempty"`
	URL          string `json:"url,omitempty"`
	ThumbnailURL string `json:"thumbnail_url,omitempty"`
}

// ActivitySourceSummary is one row of the source list used by the filter bar.
type ActivitySourceSummary struct {
	Source         string    `json:"source"`
	SourceLabel    string    `json:"source_label,omitempty"`
	Count          int       `json:"count"`
	UnreadCount    int       `json:"unread_count"`
	LastOccurredAt time.Time `json:"last_occurred_at"`
}
