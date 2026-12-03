package mail

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/nicoh/tide/internal/db"
	"github.com/nicoh/tide/internal/store"
)

// The mail plugin reports mails that match a saved filter with "show in feed" as activities of the Home feed
// (source "mail", see web/docs/extensions/ACTIVITY_FEED.md). It writes through the store, not over HTTP.

const (
	// ActivitySource is the plugin id used for every mail activity.
	ActivitySource = "mail"
	// activityWindow keeps the first sync of a mailbox from flooding the feed with old mail.
	activityWindow      = 14 * 24 * time.Hour
	activityGroupPrefix = "mail-account:"
)

// ActivityPublisher pushes feed changes to open clients (implemented by the activities API handler).
type ActivityPublisher interface {
	PublishActivity(userID string, a *db.Activity, created bool)
	PublishActivityDeleted(userID, activityID string)
}

var publisher ActivityPublisher

// SetActivityPublisher registers the publisher; without one activities are stored but not pushed live.
func SetActivityPublisher(p ActivityPublisher) { publisher = p }

func truncateRunes(s string, max int) string {
	if utf8.RuneCountInString(s) <= max {
		return s
	}
	r := []rune(s)
	return strings.TrimSpace(string(r[:max-1])) + "…"
}

// MessageActivity maps a mail that matched feed filters to an activity.
func MessageActivity(m *store.MailMessage, filters []store.MailFilterBadge) *db.Activity {
	sender := strings.TrimSpace(m.FromName)
	if sender == "" {
		sender = m.FromAddress
	}
	title := strings.TrimSpace(m.Subject)
	if title == "" {
		title = "(Kein Betreff)"
	}
	summary := "Von " + sender
	if m.AccountLabel != "" {
		summary += " · " + m.AccountLabel
	}
	importance := "normal"
	if m.IsStarred {
		importance = "high"
	}
	var tags []string
	for _, f := range filters {
		tags = append(tags, truncateRunes(f.Name, 40))
	}
	if m.HasAttachments {
		tags = append(tags, "anhang")
	}
	data, _ := json.Marshal(map[string]any{
		"message_id": m.ID, "account_id": m.AccountID, "folder": m.Folder, "uid": m.UID,
	})
	occurred := m.ReceivedAt.UTC()
	if occurred.After(time.Now().UTC().Add(time.Hour)) {
		occurred = time.Now().UTC()
	}
	return &db.Activity{
		Source:      ActivitySource,
		SourceLabel: "Mail",
		ExternalID:  m.ID,
		Type:        "mail.received",
		Category:    "message",
		Title:       truncateRunes(title, 200),
		Summary:     truncateRunes(summary, 500),
		Body:        truncateRunes(strings.TrimSpace(m.Snippet), 1000),
		BodyFormat:  "text",
		Actor:       &db.ActivityActor{Name: truncateRunes(sender, 120), Email: m.FromAddress, Kind: "person"},
		OccurredAt:  occurred,
		Importance:  importance,
		Read:        m.IsRead,
		Links: []db.ActivityLink{{
			Rel: "open", Label: "In Mail öffnen", Target: &db.ActivityTarget{Type: "plugin", ID: "mail"},
		}},
		Tags:     tags,
		GroupKey: activityGroupPrefix + m.AccountID,
		Data:     data,
	}
}

// ReportNewMail reports the freshly synced mails that match a saved filter with show_in_feed as activities.
// Only mails of the last 14 days are reported. It returns how many activities were created or updated.
func ReportNewMail(ctx context.Context, s *store.SQLiteStore, userID string, synced []*store.MailMessage) int {
	if len(synced) == 0 {
		return 0
	}
	isNew := make(map[string]bool, len(synced))
	for _, m := range synced {
		isNew[m.ID] = true
	}
	items, err := s.ListMailFeed(ctx, userID, store.MailFeedQuery{Limit: 100})
	if err != nil {
		log.Printf("[MailActivity] feed lookup failed: %v", err)
		return 0
	}
	cutoff := time.Now().UTC().Add(-activityWindow)
	reported := 0
	for _, item := range items {
		if !isNew[item.ID] || item.ReceivedAt.Before(cutoff) {
			continue
		}
		a := MessageActivity(&item.MailMessage, item.MatchedFilters)
		created, err := s.UpsertActivity(ctx, userID, a, true)
		if err != nil {
			log.Printf("[MailActivity] report %s failed: %v", item.ID, err)
			continue
		}
		reported++
		if publisher != nil {
			publisher.PublishActivity(userID, a, created)
		}
	}
	return reported
}

// SyncActivityReadState mirrors a changed read flag of a mail onto its activity (no-op when there is none).
func SyncActivityReadState(ctx context.Context, s *store.SQLiteStore, userID, messageID string, read bool) {
	a, err := s.SetActivityReadByExternalID(ctx, userID, ActivitySource, messageID, read)
	if err != nil {
		if !errors.Is(err, store.ErrNotFound) {
			log.Printf("[MailActivity] read state of %s failed: %v", messageID, err)
		}
		return
	}
	if publisher != nil {
		publisher.PublishActivity(userID, a, false)
	}
}

// RemoveAccountActivities drops the activities of a mailbox that is being removed.
func RemoveAccountActivities(ctx context.Context, s *store.SQLiteStore, userID, accountID string) {
	ids, err := s.DeleteActivitiesByGroup(ctx, userID, ActivitySource, activityGroupPrefix+accountID)
	if err != nil {
		log.Printf("[MailActivity] removing activities of account %s failed: %v", accountID, err)
		return
	}
	if publisher != nil {
		for _, id := range ids {
			publisher.PublishActivityDeleted(userID, id)
		}
	}
}
