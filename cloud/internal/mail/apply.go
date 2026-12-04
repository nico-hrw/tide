package mail

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/emersion/go-imap/v2/imapclient"
	"github.com/nicoh/tide/internal/store"
)

// Rules normally run on new mail. ApplyRule runs one rule by hand on mail that is already there: on a single
// open mail, or on the cached mails of a folder (the newest `limit`, default 500, at most MaxApplyMails).

// ApplyResult tells what a manual run did.
type ApplyResult struct {
	Checked int `json:"checked"`
	Matched int `json:"matched"`
	Applied int `json:"applied"`
	// Warning is set when older mail could not be fetched from the server; the cached mails were still checked.
	Warning string `json:"warning,omitempty"`
}

// ErrRuleNotForAccount is returned when a rule is limited to other mailboxes.
var ErrRuleNotForAccount = fmt.Errorf("%w: the rule does not apply to this mailbox", ErrInvalidRule)

// offlineActions is used when a rule needs no server access (highlight, notes, feed).
type offlineActions struct{}

func (offlineActions) Move(uint32, string) error            { return fmt.Errorf("offline") }
func (offlineActions) SetFlags(uint32, *bool, *bool) error  { return nil }
func (offlineActions) ResolveFolder(string) (string, error) { return "", fmt.Errorf("offline") }

func needsServer(a Actions) bool { return a.MoveToFolder != "" || a.MarkRead || a.Star }

// ApplyRule applies one rule to a message (onlyMessageID) or to a folder of a mailbox.
// Bounds for how many cached mails one manual run looks at.
const (
	DefaultApplyMails = 500
	MaxApplyMails     = 1000
)

func ApplyRule(ctx context.Context, s *store.SQLiteStore, masterKey []byte, acc *store.MailAccount, rule *store.MailRule, folder, onlyMessageID string, limit int) (*ApplyResult, error) {
	if limit <= 0 {
		limit = DefaultApplyMails
	}
	if limit > MaxApplyMails {
		limit = MaxApplyMails // keeps the cache small; more needs a real client app
	}
	if !appliesTo(rule, acc.ID) {
		return nil, ErrRuleNotForAccount
	}
	matcher, err := ParseExpr(rule.Expression)
	if err != nil {
		return nil, err
	}
	var actions Actions
	if err := json.Unmarshal(rule.Actions, &actions); err != nil {
		return nil, invalid("the rule's actions are not readable")
	}
	cr := compiledRule{rule: rule, matcher: matcher, actions: actions}

	if folder == "" {
		folder = "INBOX"
	}
	var msgs []*store.MailMessage
	var backfillWarning string
	if onlyMessageID != "" {
		m, err := s.GetMailMessage(ctx, acc.UserID, onlyMessageID)
		if err != nil || m.AccountID != acc.ID {
			return nil, fmt.Errorf("message not found")
		}
		m.AccountLabel = acc.Label
		msgs = []*store.MailMessage{m}
		folder = m.Folder
	} else {
		var warning string
		if masterKey != nil {
			if _, berr := BackfillFolder(ctx, s, masterKey, acc, folder, limit); berr != nil {
				warning = "Ältere Mails konnten nicht vom Server geholt werden: " + PublicError(berr)
			}
		}
		backfillWarning = warning
		msgs, err = s.MailMessagesInFolder(ctx, acc.UserID, acc.ID, folder, limit)
		if err != nil {
			return nil, err
		}
	}

	res := &ApplyResult{Checked: len(msgs), Warning: backfillWarning}
	var matched []*store.MailMessage
	for _, m := range msgs {
		if matcher.Matches(ViewOf(m)) {
			matched = append(matched, m)
		}
	}
	res.Matched = len(matched)
	if len(matched) == 0 {
		return res, nil
	}

	outcomes := map[string]*outcome{}
	run := func(acts ImapActions) {
		for _, m := range matched {
			if o := applyRules(ctx, s, acts, acc, m, []compiledRule{cr}); o != nil {
				outcomes[m.ID] = o
				res.Applied++
			}
		}
	}
	if needsServer(actions) {
		err = withClient(ctx, masterKey, acc, func(c *imapclient.Client) error {
			if _, err := c.Select(folder, nil).Wait(); err != nil {
				return fmt.Errorf("select %s failed: %w", folder, err)
			}
			run(&clientActions{client: c})
			return nil
		})
		if err != nil {
			return res, err
		}
	} else {
		run(offlineActions{})
	}
	// A manual run reports to the feed but never sends notifications for old mail.
	reportMailActivities(ctx, s, acc, matched, outcomes, false)
	return res, nil
}
