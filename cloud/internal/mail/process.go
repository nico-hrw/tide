package mail

import (
	"context"
	"encoding/json"
	"log"
	"strings"
	"time"

	"github.com/nicoh/tide/internal/store"
)

// outcome is what the rules decided for one new message.
type outcome struct {
	rules   []string // names of the matching rules (become tags of the activity)
	feed    bool
	notify  bool
	unread  bool // unread when it arrived (before the rules' own mark_read): only unread mail is notified
	moved   bool
	spam    bool // moved to the junk folder: never shown in the feed or notified
	filed   bool // filed into a notes folder: the note stands for the mail, so no separate feed card
	removed bool // no longer in INBOX locally
}

type compiledRule struct {
	rule    *store.MailRule
	matcher *Compiled
	actions Actions
}

func loadRules(ctx context.Context, s *store.SQLiteStore, userID string) []compiledRule {
	rules, err := s.ListMailRules(ctx, userID)
	if err != nil {
		log.Printf("[MailRules] loading rules failed: %v", err)
		return nil
	}
	var out []compiledRule
	for _, r := range rules {
		if !r.Enabled {
			continue
		}
		m, err := ParseExpr(r.Expression)
		if err != nil {
			log.Printf("[MailRules] rule %q has an invalid expression: %v", r.Name, err)
			continue
		}
		var a Actions
		if err := json.Unmarshal(r.Actions, &a); err != nil {
			log.Printf("[MailRules] rule %q has invalid actions: %v", r.Name, err)
			continue
		}
		out = append(out, compiledRule{rule: r, matcher: m, actions: a})
	}
	return out
}

func appliesTo(r *store.MailRule, accountID string) bool {
	if len(r.AccountIDs) == 0 {
		return true
	}
	for _, id := range r.AccountIDs {
		if id == accountID {
			return true
		}
	}
	return false
}

// ProcessNewMail runs the user's rules over freshly synced INBOX messages and reports what belongs in the
// activity feed. Failures of single actions are logged and never stop the sync.
func ProcessNewMail(ctx context.Context, s *store.SQLiteStore, acts ImapActions, acc *store.MailAccount, msgs []*store.MailMessage) {
	if len(msgs) == 0 {
		return
	}
	outcomes := map[string]*outcome{}
	rules := loadRules(ctx, s, acc.UserID)
	for _, m := range msgs {
		if o := applyRules(ctx, s, acts, acc, m, rules); o != nil {
			outcomes[m.ID] = o
		}
	}
	reportMailActivities(ctx, s, acc, msgs, outcomes, true)
}

func applyRules(ctx context.Context, s *store.SQLiteStore, acts ImapActions, acc *store.MailAccount, m *store.MailMessage, rules []compiledRule) *outcome {
	view := ViewOf(m)
	// Read before the rules run: a mark_read action below would otherwise hide the mail from the notification.
	o := outcome{unread: !m.IsRead}
	var (
		matched  bool
		merged   Actions
		hasMerge bool
		// the rule that asked for the notes entry (links are kept per rule)
		saveRuleID string
	)
	for _, cr := range rules {
		if !appliesTo(cr.rule, m.AccountID) || !cr.matcher.Matches(view) {
			continue
		}
		matched = true
		o.rules = append(o.rules, cr.rule.Name)
		a := cr.actions
		merged.MarkRead = merged.MarkRead || a.MarkRead
		merged.Star = merged.Star || a.Star
		merged.Notify = merged.Notify || a.Notify
		merged.ShowInFeed = merged.ShowInFeed || a.ShowInFeed
		if merged.MoveToFolder == "" {
			merged.MoveToFolder = a.MoveToFolder // the first rule decides where the mail goes
		}
		if merged.Highlight == nil {
			merged.Highlight = a.Highlight
		}
		if merged.SaveToNotes == nil && a.SaveToNotes != nil {
			merged.SaveToNotes = a.SaveToNotes
			saveRuleID = cr.rule.ID
		}
		hasMerge = true
		if cr.rule.StopProcessing {
			break
		}
	}
	if !matched || !hasMerge {
		return nil
	}
	o.feed, o.notify = merged.ShowInFeed, merged.Notify

	if h := merged.Highlight; h != nil {
		var until *time.Time
		if !h.UntilRead {
			t := time.Now().UTC().Add(time.Duration(h.Hours) * time.Hour)
			until = &t
		}
		if err := s.SetMailMark(ctx, m.ID, h.Color, until, h.UntilRead); err != nil {
			log.Printf("[MailRules] highlight failed: %v", err)
		}
	}
	if merged.MarkRead || merged.Star {
		var read, star *bool
		t := true
		if merged.MarkRead {
			read = &t
			m.IsRead = true
		}
		if merged.Star {
			star = &t
			m.IsStarred = true
		}
		if err := s.UpdateMailMessageFlags(ctx, m.UserID, m.ID, read, star); err != nil {
			log.Printf("[MailRules] flags failed: %v", err)
		}
		if err := acts.SetFlags(m.UID, read, star); err != nil {
			log.Printf("[MailRules] remote flags failed: %v", err)
		}
	}
	if merged.SaveToNotes != nil {
		if id := fileToNotes(ctx, s, saveRuleID, merged.SaveToNotes, m); id != "" {
			o.filed = true
		}
	}
	if dest := merged.MoveToFolder; dest != "" {
		target := dest
		isSpam := dest == SpamFolder
		if isSpam {
			name, err := acts.ResolveFolder("junk")
			if err != nil {
				log.Printf("[MailRules] no junk folder: %v", err)
				target = ""
			} else {
				target = name
			}
		}
		if target != "" {
			if err := acts.Move(m.UID, target); err != nil {
				log.Printf("[MailRules] move to %q failed: %v", target, err)
			} else {
				o.moved, o.spam = true, isSpam
				// The copy in the target folder gets a new UID and is cached when that folder is synced.
				if err := s.DeleteMailMessage(ctx, m.UserID, m.ID); err == nil {
					o.removed = true
				}
			}
		}
	}
	return &o
}

// reportNotification tells open clients (and the Android app) about a new mail.
func reportNotification(userID string, acc *store.MailAccount, m *store.MailMessage) {
	if publisher == nil {
		return
	}
	sender := strings.TrimSpace(m.FromName)
	if sender == "" {
		sender = m.FromAddress
	}
	subject := strings.TrimSpace(m.Subject)
	if subject == "" {
		subject = "(Kein Betreff)"
	}
	publisher.PublishNotification(userID, Notification{
		Title:  truncateRunes("Neue Mail von "+sender, 80),
		Body:   truncateRunes(subject, 200),
		Source: ActivitySource,
		Link:   "mail",
		Tag:    "mail:" + m.ID,
	})
}
