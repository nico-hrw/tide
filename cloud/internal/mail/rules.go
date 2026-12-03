package mail

import (
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/nicoh/tide/internal/store"
)

// A rule is "IF <expression> THEN <actions>". The expression is a tree: AND, OR, XOR and NOT combine
// conditions ("field matches value"), groups can be nested. The tree is stored as JSON (store.MailRule.Expression).
//
//	{"op":"or","children":[
//	   {"op":"and","children":[
//	      {"op":"match","field":"from","match":"contains","value":"schmidt"},
//	      {"op":"match","field":"subject","match":"regex","value":"(?i)klausur|prüfung"}]},
//	   {"op":"not","children":[{"op":"match","field":"body","match":"contains","value":"newsletter"}]}]}

// Limits keep user-supplied rules cheap to evaluate. Regular expressions use Go's RE2 engine (linear time).
const (
	maxExprDepth   = 6
	maxExprNodes   = 40
	maxValueLen    = 300
	maxRegexLen    = 200
	maxBodyForEval = 64 * 1024
)

// Expr is one node of a rule expression.
type Expr struct {
	// Op is "and", "or", "xor" (exactly one child is true), "not" (one child) or "match" (a leaf).
	Op       string `json:"op"`
	Children []Expr `json:"children,omitempty"`

	// Leaf fields (Op == "match").
	Field         string `json:"field,omitempty"`
	Match         string `json:"match,omitempty"`
	Value         string `json:"value,omitempty"`
	CaseSensitive bool   `json:"case_sensitive,omitempty"`
}

var (
	textFields = map[string]bool{"from": true, "from_name": true, "from_address": true, "to": true, "subject": true, "body": true, "any": true, "folder": true, "account": true}
	boolFields = map[string]bool{"has_attachment": true, "is_read": true, "is_starred": true}
	matchOps   = map[string]bool{"contains": true, "equals": true, "starts_with": true, "ends_with": true, "regex": true}
)

// ErrInvalidRule marks problems the user can fix.
var ErrInvalidRule = errors.New("invalid rule")

func invalid(format string, a ...any) error {
	return fmt.Errorf("%w: %s", ErrInvalidRule, fmt.Sprintf(format, a...))
}

// MessageView is what an expression is evaluated against.
type MessageView struct {
	FromName, FromAddress string
	To                    []string
	Subject, Body         string
	HasAttachment         bool
	IsRead, IsStarred     bool
	Folder, AccountID     string
	ReceivedAt            time.Time
}

// nowFunc is the clock of time-span conditions (replaced in tests).
var nowFunc = func() time.Time { return time.Now().UTC() }

// ViewOf builds the evaluation view of a stored message.
func ViewOf(m *store.MailMessage) *MessageView {
	body := m.BodyText
	if body == "" && m.BodyHTML != "" {
		body = multiSpaceRe.ReplaceAllString(htmlTagRe.ReplaceAllString(m.BodyHTML, " "), " ")
	}
	if len(body) > maxBodyForEval {
		body = body[:maxBodyForEval]
	}
	return &MessageView{
		FromName: m.FromName, FromAddress: m.FromAddress, To: m.ToAddresses, Subject: m.Subject, Body: body,
		HasAttachment: m.HasAttachments, IsRead: m.IsRead, IsStarred: m.IsStarred, Folder: m.Folder, AccountID: m.AccountID,
		ReceivedAt: m.ReceivedAt,
	}
}

// Compiled is a validated expression that can be evaluated many times.
type Compiled struct{ eval func(*MessageView) bool }

// Matches evaluates the expression for a message.
func (c *Compiled) Matches(v *MessageView) bool { return c.eval(v) }

// ParseExpr decodes and compiles an expression from JSON.
func ParseExpr(raw []byte) (*Compiled, error) {
	var e Expr
	if err := json.Unmarshal(raw, &e); err != nil {
		return nil, invalid("expression is not valid JSON")
	}
	return Compile(&e)
}

// Compile validates an expression and turns it into an evaluator.
func Compile(e *Expr) (*Compiled, error) {
	nodes := 0
	f, err := compileNode(e, 1, &nodes)
	if err != nil {
		return nil, err
	}
	return &Compiled{eval: f}, nil
}

func compileNode(e *Expr, depth int, nodes *int) (func(*MessageView) bool, error) {
	*nodes++
	if depth > maxExprDepth {
		return nil, invalid("groups are nested too deeply (max %d levels)", maxExprDepth)
	}
	if *nodes > maxExprNodes {
		return nil, invalid("the rule has too many conditions (max %d)", maxExprNodes)
	}
	switch e.Op {
	case "match":
		return compileLeaf(e)
	case "and", "or", "xor":
		if len(e.Children) == 0 || (e.Op == "xor" && len(e.Children) < 2) {
			return nil, invalid("%q needs %s", e.Op, map[bool]string{true: "at least two conditions", false: "at least one condition"}[e.Op == "xor"])
		}
		subs := make([]func(*MessageView) bool, 0, len(e.Children))
		for i := range e.Children {
			f, err := compileNode(&e.Children[i], depth+1, nodes)
			if err != nil {
				return nil, err
			}
			subs = append(subs, f)
		}
		switch e.Op {
		case "and":
			return func(v *MessageView) bool {
				for _, f := range subs {
					if !f(v) {
						return false
					}
				}
				return true
			}, nil
		case "or":
			return func(v *MessageView) bool {
				for _, f := range subs {
					if f(v) {
						return true
					}
				}
				return false
			}, nil
		default: // xor: exactly one child is true
			return func(v *MessageView) bool {
				n := 0
				for _, f := range subs {
					if f(v) {
						n++
					}
				}
				return n == 1
			}, nil
		}
	case "not":
		if len(e.Children) != 1 {
			return nil, invalid("\"not\" needs exactly one condition or group")
		}
		f, err := compileNode(&e.Children[0], depth+1, nodes)
		if err != nil {
			return nil, err
		}
		return func(v *MessageView) bool { return !f(v) }, nil
	default:
		return nil, invalid("unknown operator %q", e.Op)
	}
}

func fieldText(v *MessageView, field string) string {
	switch field {
	case "from":
		return strings.TrimSpace(v.FromName + " " + v.FromAddress)
	case "from_name":
		return v.FromName
	case "from_address":
		return v.FromAddress
	case "to":
		return strings.Join(v.To, " ")
	case "subject":
		return v.Subject
	case "body":
		return v.Body
	case "any":
		return strings.Join([]string{v.FromName, v.FromAddress, strings.Join(v.To, " "), v.Subject, v.Body}, "\n")
	case "folder":
		return v.Folder
	case "account":
		return v.AccountID
	}
	return ""
}

func fieldBool(v *MessageView, field string) bool {
	switch field {
	case "has_attachment":
		return v.HasAttachment
	case "is_read":
		return v.IsRead
	case "is_starred":
		return v.IsStarred
	}
	return false
}

// Time-span comparisons of the field "received" (when the mail arrived).
//
//	within_days      value "7"                       received in the last 7 days
//	older_than_days  value "30"                      received more than 30 days ago
//	after            value "2026-11-01"              received on or after that day (UTC)
//	before           value "2026-12-01"              received before that day (UTC)
//	between          value "2026-11-01..2026-11-30"  received from the first to the last day, both included
var timeMatchOps = map[string]bool{"within_days": true, "older_than_days": true, "after": true, "before": true, "between": true}

const maxTimeSpanDays = 3650

func parseDay(s string) (time.Time, error) {
	return time.ParseInLocation("2006-01-02", strings.TrimSpace(s), time.UTC)
}

func compileTimeLeaf(e *Expr) (func(*MessageView) bool, error) {
	if !timeMatchOps[e.Match] {
		return nil, invalid("\"received\" can be compared with within_days, older_than_days, after, before or between")
	}
	switch e.Match {
	case "within_days", "older_than_days":
		n, err := strconv.Atoi(strings.TrimSpace(e.Value))
		if err != nil || n < 1 || n > maxTimeSpanDays {
			return nil, invalid("the number of days must be between 1 and %d", maxTimeSpanDays)
		}
		days := time.Duration(n) * 24 * time.Hour
		if e.Match == "within_days" {
			return func(v *MessageView) bool { return !v.ReceivedAt.Before(nowFunc().Add(-days)) }, nil
		}
		return func(v *MessageView) bool { return v.ReceivedAt.Before(nowFunc().Add(-days)) }, nil
	case "after", "before":
		d, err := parseDay(e.Value)
		if err != nil {
			return nil, invalid("the date must look like 2026-11-01")
		}
		if e.Match == "after" {
			return func(v *MessageView) bool { return !v.ReceivedAt.Before(d) }, nil
		}
		return func(v *MessageView) bool { return v.ReceivedAt.Before(d) }, nil
	default: // between
		parts := strings.SplitN(e.Value, "..", 2)
		if len(parts) != 2 {
			return nil, invalid("a range must look like 2026-11-01..2026-11-30")
		}
		from, err1 := parseDay(parts[0])
		to, err2 := parseDay(parts[1])
		if err1 != nil || err2 != nil {
			return nil, invalid("the dates of a range must look like 2026-11-01")
		}
		if to.Before(from) {
			return nil, invalid("the end of the range lies before its start")
		}
		end := to.Add(24 * time.Hour)
		return func(v *MessageView) bool { return !v.ReceivedAt.Before(from) && v.ReceivedAt.Before(end) }, nil
	}
}

func compileLeaf(e *Expr) (func(*MessageView) bool, error) {
	if len(e.Value) > maxValueLen {
		return nil, invalid("a value is too long (max %d characters)", maxValueLen)
	}
	if e.Field == "received" {
		return compileTimeLeaf(e)
	}
	if boolFields[e.Field] {
		want := strings.EqualFold(strings.TrimSpace(e.Value), "true")
		if e.Match != "equals" && e.Match != "" {
			return nil, invalid("%q can only be compared with \"equals\"", e.Field)
		}
		if v := strings.ToLower(strings.TrimSpace(e.Value)); v != "true" && v != "false" {
			return nil, invalid("%q needs the value true or false", e.Field)
		}
		field := e.Field
		return func(v *MessageView) bool { return fieldBool(v, field) == want }, nil
	}
	if !textFields[e.Field] {
		return nil, invalid("unknown field %q", e.Field)
	}
	if !matchOps[e.Match] {
		return nil, invalid("unknown comparison %q", e.Match)
	}
	field, op, cs := e.Field, e.Match, e.CaseSensitive
	if op == "regex" {
		if len(e.Value) > maxRegexLen {
			return nil, invalid("a regular expression is too long (max %d characters)", maxRegexLen)
		}
		pattern := e.Value
		if !cs {
			pattern = "(?i)" + pattern
		}
		re, err := regexp.Compile(pattern)
		if err != nil {
			return nil, invalid("invalid regular expression: %v", err)
		}
		return func(v *MessageView) bool { return re.MatchString(fieldText(v, field)) }, nil
	}
	want := e.Value
	if !cs {
		want = strings.ToLower(want)
	}
	return func(v *MessageView) bool {
		got := fieldText(v, field)
		if !cs {
			got = strings.ToLower(got)
		}
		switch op {
		case "equals":
			return strings.TrimSpace(got) == strings.TrimSpace(want)
		case "starts_with":
			return strings.HasPrefix(strings.TrimSpace(got), want)
		case "ends_with":
			return strings.HasSuffix(strings.TrimSpace(got), want)
		default:
			return strings.Contains(got, want)
		}
	}, nil
}

// Highlight marks a mail in the list for a while (Hours) or until it is read.
type Highlight struct {
	Color     string `json:"color"`
	Hours     int    `json:"hours,omitempty"`
	UntilRead bool   `json:"until_read,omitempty"`
}

// Actions is what happens to a mail that matches a rule.
type Actions struct {
	// MoveToFolder is a folder name, or "@spam" for the server's junk folder.
	MoveToFolder string     `json:"move_to_folder,omitempty"`
	MarkRead     bool       `json:"mark_read,omitempty"`
	Star         bool       `json:"star,omitempty"`
	Highlight    *Highlight `json:"highlight,omitempty"`
	// Notify sends a push notification (Android app, browser) when the mail arrives.
	Notify bool `json:"notify,omitempty"`
	// ShowInFeed lists the mail in the activity feed on the Home page.
	ShowInFeed bool `json:"show_in_feed,omitempty"`
	// SaveToNotes files the mail as an entry (a note with a link back to the mail) in a notes folder. A mail that
	// was filed this way is not shown as a separate card in the activity feed.
	SaveToNotes *NoteTarget `json:"save_to_notes,omitempty"`
}

// NoteTarget is a notes folder: the workspace ("safe") it lives in and its id.
type NoteTarget struct {
	Safe     string `json:"safe"`
	FolderID string `json:"folder_id"`
}

var highlightColorRe = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

// SpamFolder is the alias for the server's junk folder.
const SpamFolder = "@spam"

// ValidateActions checks the actions of a rule.
func ValidateActions(a *Actions) error {
	if len(a.MoveToFolder) > 200 || strings.ContainsAny(a.MoveToFolder, "\x00\r\n*%") {
		return invalid("the target folder is not valid")
	}
	if h := a.Highlight; h != nil {
		if !highlightColorRe.MatchString(h.Color) {
			return invalid("the highlight color must look like #FACC15")
		}
		if !h.UntilRead && (h.Hours < 1 || h.Hours > 24*30) {
			return invalid("highlight hours must be between 1 and 720, or until read")
		}
	}
	if n := a.SaveToNotes; n != nil {
		if strings.TrimSpace(n.FolderID) == "" || len(n.FolderID) > 64 || len(n.Safe) > 64 {
			return invalid("choose a notes folder")
		}
	}
	if a.MoveToFolder == "" && !a.MarkRead && !a.Star && a.Highlight == nil && !a.Notify && !a.ShowInFeed && a.SaveToNotes == nil {
		return invalid("choose at least one action")
	}
	return nil
}
