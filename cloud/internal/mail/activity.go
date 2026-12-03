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

// Notification is a push notification for the user's devices (Android app, browser).
type Notification struct {
	Title  string `json:"title"`
	Body   string `json:"body"`
	Source string `json:"source"`
	// Link is the Tide view that opens when the notification is tapped (e.g. "mail").
	Link string `json:"link,omitempty"`
	// Tag lets a device replace an earlier notification about the same thing.
	Tag string `json:"tag,omitempty"`
}

// ActivityPublisher pushes feed changes and notifications to open clients (implemented by the activities API handler).
type ActivityPublisher interface {
	PublishActivity(userID string, a *db.Activity, created bool)
	PublishActivityDeleted(userID, activityID string)
	PublishNotification(userID string, n Notification)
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

// ReportNewMail reports the freshly synced mails that match a saved filter with show_in_feed as activities
// (the older, simple filters). Rules with the action "show in feed" go through ProcessNewMail.
func ReportNewMail(ctx context.Context, s *store.SQLiteStore, userID string, synced []*store.MailMessage) int {
	return reportMailActivities(ctx, s, &store.MailAccount{UserID: userID}, synced, nil, false)
}

type feedCandidate struct {
	msg     *store.MailMessage
	filters []store.MailFilterBadge
}

// reportMailActivities reports mails that either match a saved filter with show_in_feed or whose rule says
// "show in feed". Mails moved to the junk folder are skipped. Only mails of the last 14 days are reported.
// It also sends the notifications that rules asked for.
func reportMailActivities(ctx context.Context, s *store.SQLiteStore, acc *store.MailAccount, synced []*store.MailMessage, outcomes map[string]*outcome, notify bool) int {
	if len(synced) == 0 {
		return 0
	}
	userID := acc.UserID
	isNew := make(map[string]*store.MailMessage, len(synced))
	for _, m := range synced {
		isNew[m.ID] = m
	}
	cutoff := time.Now().UTC().Add(-activityWindow)

	cands := map[string]*feedCandidate{}
	order := []string{}
	add := func(m *store.MailMessage, badges []store.MailFilterBadge) {
		if c, ok := cands[m.ID]; ok {
			c.filters = append(c.filters, badges...)
			return
		}
		cands[m.ID] = &feedCandidate{msg: m, filters: badges}
		order = append(order, m.ID)
	}

	// Saved filters with show_in_feed (these read the cached messages, so moved mails are gone already).
	if items, err := s.ListMailFeed(ctx, userID, store.MailFeedQuery{Limit: 100}); err != nil {
		log.Printf("[MailActivity] feed lookup failed: %v", err)
	} else {
		for _, item := range items {
			if isNew[item.ID] == nil {
				continue
			}
			if o := outcomes[item.ID]; o != nil && o.filed {
				continue // lives in a notes folder now
			}
			add(&item.MailMessage, item.MatchedFilters)
		}
	}
	// Rules with show_in_feed.
	for id, o := range outcomes {
		if o == nil || !o.feed || o.spam || o.filed {
			continue
		}
		var badges []store.MailFilterBadge
		for _, name := range o.rules {
			badges = append(badges, store.MailFilterBadge{Name: name})
		}
		if m := isNew[id]; m != nil {
			add(m, badges)
		}
	}

	reported := 0
	for _, id := range order {
		c := cands[id]
		if c.msg.ReceivedAt.Before(cutoff) {
			continue
		}
		if c.msg.AccountLabel == "" {
			c.msg.AccountLabel = acc.Label
		}
		a := MessageActivity(c.msg, c.filters)
		created, err := s.UpsertActivity(ctx, userID, a, true)
		if err != nil {
			log.Printf("[MailActivity] report %s failed: %v", id, err)
			continue
		}
		reported++
		if publisher != nil {
			publisher.PublishActivity(userID, a, created)
		}
	}

	for id, o := range outcomes {
		if notify && o != nil && o.notify && !o.spam {
			if m := isNew[id]; m != nil && !m.IsRead {
				reportNotification(userID, acc, m)
			}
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

// RemoveMessageActivity retracts the activity card of a mail that was deleted or moved away.
func RemoveMessageActivity(ctx context.Context, s *store.SQLiteStore, userID, messageID string) {
	id, err := s.DeleteActivityByExternalID(ctx, userID, ActivitySource, messageID)
	if err != nil {
		return
	}
	if publisher != nil {
		publisher.PublishActivityDeleted(userID, id)
	}
}
