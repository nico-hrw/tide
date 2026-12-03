package api

import (
	"encoding/json"
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/nicoh/tide/internal/db"
)

// Limits of the activity interface. They are part of the documented contract (web/docs/extensions/ACTIVITY_FEED.md).
const (
	maxActivityTitle        = 200
	maxActivitySummary      = 500
	maxActivityBody         = 20000
	maxActivityExternalID   = 200
	maxActivityGroupKey     = 200
	maxActivitySourceLabel  = 60
	maxActivityTags         = 20
	maxActivityTagLen       = 40
	maxActivityLinks        = 10
	maxActivityAttachments  = 20
	maxActivityParticipants = 20
	maxActivityDataBytes    = 16 * 1024
	maxActivityURL          = 2000
	maxActivityFuture       = 24 * time.Hour
)

var (
	activitySourceRe = regexp.MustCompile(`^[a-z0-9][a-z0-9_.-]{0,39}$`)
	activityTypeRe   = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,30}(\.[a-z0-9][a-z0-9_-]{0,30}){1,3}$`)
	activityRelRe    = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,23}$`)
)

var (
	activityCategories  = map[string]bool{"message": true, "event": true, "note": true, "task": true, "file": true, "system": true, "other": true}
	activityImportance  = map[string]bool{"low": true, "normal": true, "high": true}
	activityBodyFormats = map[string]bool{"text": true, "markdown": true}
	activityActorKinds  = map[string]bool{"person": true, "system": true, "bot": true}
	activityTargetTypes = map[string]bool{"note": true, "event": true, "todo": true, "file": true, "view": true, "plugin": true}
	activityAttKinds    = map[string]bool{"file": true, "image": true, "audio": true, "video": true, "document": true}
)

// activityInput is the JSON body of POST /activities (and every item of POST /activities/batch).
type activityInput struct {
	Source       string                  `json:"source"`
	SourceLabel  string                  `json:"source_label"`
	ExternalID   string                  `json:"external_id"`
	Type         string                  `json:"type"`
	Category     string                  `json:"category"`
	Title        string                  `json:"title"`
	Summary      string                  `json:"summary"`
	Body         string                  `json:"body"`
	BodyFormat   string                  `json:"body_format"`
	Actor        *db.ActivityActor       `json:"actor"`
	Participants []db.ActivityActor      `json:"participants"`
	OccurredAt   string                  `json:"occurred_at"`
	Importance   string                  `json:"importance"`
	Read         *bool                   `json:"read"`
	Archived     *bool                   `json:"archived"`
	ExpiresAt    string                  `json:"expires_at"`
	Links        []db.ActivityLink       `json:"links"`
	Attachments  []db.ActivityAttachment `json:"attachments"`
	Tags         []string                `json:"tags"`
	GroupKey     string                  `json:"group_key"`
	Safe         string                  `json:"safe"`
	Data         json.RawMessage         `json:"data"`
}

// cleanText trims s and drops control characters except newline and tab.
func cleanText(s string) string {
	s = strings.ToValidUTF8(s, "")
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		if r == '\n' || r == '\t' || !unicode.IsControl(r) {
			b.WriteRune(r)
		}
	}
	return strings.TrimSpace(b.String())
}

func tooLong(field, s string, max int) error {
	if utf8.RuneCountInString(s) > max {
		return fmt.Errorf("%s is too long (max %d characters)", field, max)
	}
	return nil
}

// safeActivityURL accepts only schemes that cannot run code. allowMail also permits mailto: and tel:.
func safeActivityURL(raw string, allowMail bool) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", nil
	}
	if len(raw) > maxActivityURL {
		return "", fmt.Errorf("url is too long (max %d characters)", maxActivityURL)
	}
	u, err := url.Parse(raw)
	if err != nil {
		return "", fmt.Errorf("invalid url %q", raw)
	}
	switch strings.ToLower(u.Scheme) {
	case "http", "https":
		if u.Host == "" {
			return "", fmt.Errorf("url %q has no host", raw)
		}
	case "mailto", "tel":
		if !allowMail {
			return "", fmt.Errorf("url scheme %q is not allowed here", u.Scheme)
		}
	default:
		return "", fmt.Errorf("url scheme %q is not allowed (use http, https, mailto or tel)", u.Scheme)
	}
	return raw, nil
}

func parseActivityTime(field, raw string) (*time.Time, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, nil
	}
	t, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		return nil, fmt.Errorf("%s must be an RFC 3339 timestamp, e.g. 2026-12-03T08:12:00Z", field)
	}
	t = t.UTC()
	return &t, nil
}

func validateActivityActor(a *db.ActivityActor) (*db.ActivityActor, error) {
	if a == nil {
		return nil, nil
	}
	out := &db.ActivityActor{
		ID:    cleanText(a.ID),
		Name:  cleanText(a.Name),
		Email: cleanText(a.Email),
		Kind:  strings.ToLower(strings.TrimSpace(a.Kind)),
	}
	if err := tooLong("actor.id", out.ID, 200); err != nil {
		return nil, err
	}
	if err := tooLong("actor.name", out.Name, 120); err != nil {
		return nil, err
	}
	if out.Email != "" && (len(out.Email) > 254 || !strings.Contains(out.Email, "@")) {
		return nil, fmt.Errorf("actor.email is not a valid address")
	}
	avatar, err := safeActivityURL(a.AvatarURL, false)
	if err != nil {
		return nil, fmt.Errorf("actor.avatar_url: %w", err)
	}
	out.AvatarURL = avatar
	if out.Kind == "" {
		out.Kind = "person"
	}
	if !activityActorKinds[out.Kind] {
		return nil, fmt.Errorf("actor.kind must be person, system or bot")
	}
	if out.ID == "" && out.Name == "" && out.Email == "" {
		return nil, nil
	}
	return out, nil
}

func validateActivityLinks(in []db.ActivityLink) ([]db.ActivityLink, error) {
	if len(in) > maxActivityLinks {
		return nil, fmt.Errorf("too many links (max %d)", maxActivityLinks)
	}
	out := make([]db.ActivityLink, 0, len(in))
	for i, l := range in {
		link := db.ActivityLink{Rel: strings.ToLower(strings.TrimSpace(l.Rel)), Label: cleanText(l.Label)}
		if link.Rel == "" {
			link.Rel = "open"
		}
		if !activityRelRe.MatchString(link.Rel) {
			return nil, fmt.Errorf("links[%d].rel must match %s", i, activityRelRe.String())
		}
		if err := tooLong(fmt.Sprintf("links[%d].label", i), link.Label, 80); err != nil {
			return nil, err
		}
		u, err := safeActivityURL(l.URL, true)
		if err != nil {
			return nil, fmt.Errorf("links[%d]: %w", i, err)
		}
		link.URL = u
		if l.Target != nil {
			tt := strings.ToLower(strings.TrimSpace(l.Target.Type))
			tid := cleanText(l.Target.ID)
			if !activityTargetTypes[tt] {
				return nil, fmt.Errorf("links[%d].target.type must be note, event, todo, file, view or plugin", i)
			}
			if tid == "" {
				return nil, fmt.Errorf("links[%d].target.id is required", i)
			}
			// "ghost-" ids make the client create a new note when followed; plugins must not trigger that.
			if strings.HasPrefix(tid, "ghost-") {
				return nil, fmt.Errorf("links[%d].target.id must not start with \"ghost-\"", i)
			}
			if err := tooLong(fmt.Sprintf("links[%d].target.id", i), tid, 200); err != nil {
				return nil, err
			}
			link.Target = &db.ActivityTarget{Type: tt, ID: tid}
		}
		if link.URL == "" && link.Target == nil {
			return nil, fmt.Errorf("links[%d] needs a url or a target", i)
		}
		if link.URL != "" && link.Target != nil {
			return nil, fmt.Errorf("links[%d] must have either url or target, not both", i)
		}
		out = append(out, link)
	}
	return out, nil
}

func guessAttachmentKind(mime string) string {
	switch {
	case strings.HasPrefix(mime, "image/"):
		return "image"
	case strings.HasPrefix(mime, "audio/"):
		return "audio"
	case strings.HasPrefix(mime, "video/"):
		return "video"
	case mime == "application/pdf" || strings.HasPrefix(mime, "text/") || strings.Contains(mime, "officedocument") || strings.Contains(mime, "msword"):
		return "document"
	default:
		return "file"
	}
}

func validateActivityAttachments(in []db.ActivityAttachment) ([]db.ActivityAttachment, error) {
	if len(in) > maxActivityAttachments {
		return nil, fmt.Errorf("too many attachments (max %d)", maxActivityAttachments)
	}
	out := make([]db.ActivityAttachment, 0, len(in))
	for i, a := range in {
		att := db.ActivityAttachment{
			ID:       cleanText(a.ID),
			Name:     cleanText(a.Name),
			MimeType: strings.ToLower(strings.TrimSpace(a.MimeType)),
			Size:     a.Size,
			Kind:     strings.ToLower(strings.TrimSpace(a.Kind)),
		}
		if att.Name == "" {
			return nil, fmt.Errorf("attachments[%d].name is required", i)
		}
		if err := tooLong(fmt.Sprintf("attachments[%d].name", i), att.Name, 255); err != nil {
			return nil, err
		}
		if err := tooLong(fmt.Sprintf("attachments[%d].id", i), att.ID, 200); err != nil {
			return nil, err
		}
		if len(att.MimeType) > 100 {
			return nil, fmt.Errorf("attachments[%d].mime_type is too long", i)
		}
		if att.Size < 0 {
			return nil, fmt.Errorf("attachments[%d].size must not be negative", i)
		}
		if att.Kind == "" {
			att.Kind = guessAttachmentKind(att.MimeType)
		}
		if !activityAttKinds[att.Kind] {
			return nil, fmt.Errorf("attachments[%d].kind must be file, image, audio, video or document", i)
		}
		u, err := safeActivityURL(a.URL, false)
		if err != nil {
			return nil, fmt.Errorf("attachments[%d].url: %w", i, err)
		}
		att.URL = u
		th, err := safeActivityURL(a.ThumbnailURL, false)
		if err != nil {
			return nil, fmt.Errorf("attachments[%d].thumbnail_url: %w", i, err)
		}
		att.ThumbnailURL = th
		out = append(out, att)
	}
	return out, nil
}

func normalizeActivityTags(in []string) ([]string, error) {
	if len(in) > maxActivityTags {
		return nil, fmt.Errorf("too many tags (max %d)", maxActivityTags)
	}
	seen := map[string]bool{}
	out := make([]string, 0, len(in))
	for _, t := range in {
		t = strings.ToLower(cleanText(t))
		if t == "" || seen[t] {
			continue
		}
		if utf8.RuneCountInString(t) > maxActivityTagLen {
			return nil, fmt.Errorf("tag %q is too long (max %d characters)", t, maxActivityTagLen)
		}
		seen[t] = true
		out = append(out, t)
	}
	return out, nil
}

// buildActivity validates an input and turns it into a db.Activity. applyRead tells the store whether the
// request set the read state explicitly (otherwise an update keeps the stored state).
func buildActivity(in *activityInput, now time.Time) (a *db.Activity, applyRead bool, err error) {
	a = &db.Activity{
		Source:      strings.ToLower(strings.TrimSpace(in.Source)),
		SourceLabel: cleanText(in.SourceLabel),
		ExternalID:  cleanText(in.ExternalID),
		Type:        strings.ToLower(strings.TrimSpace(in.Type)),
		Category:    strings.ToLower(strings.TrimSpace(in.Category)),
		Title:       cleanText(in.Title),
		Summary:     cleanText(in.Summary),
		Body:        cleanText(in.Body),
		BodyFormat:  strings.ToLower(strings.TrimSpace(in.BodyFormat)),
		Importance:  strings.ToLower(strings.TrimSpace(in.Importance)),
		GroupKey:    cleanText(in.GroupKey),
		Safe:        cleanText(in.Safe),
	}

	if !activitySourceRe.MatchString(a.Source) {
		return nil, false, fmt.Errorf("source is required and must match %s", activitySourceRe.String())
	}
	if !activityTypeRe.MatchString(a.Type) {
		return nil, false, fmt.Errorf("type is required and must look like \"mail.received\" (lowercase, 2-4 dot-separated parts)")
	}
	if a.Category == "" {
		a.Category = "other"
	}
	if !activityCategories[a.Category] {
		return nil, false, fmt.Errorf("category must be message, event, note, task, file, system or other")
	}
	if a.Title == "" {
		return nil, false, fmt.Errorf("title is required")
	}
	if a.Importance == "" {
		a.Importance = "normal"
	}
	if !activityImportance[a.Importance] {
		return nil, false, fmt.Errorf("importance must be low, normal or high")
	}
	if a.BodyFormat == "" {
		a.BodyFormat = "text"
	}
	if !activityBodyFormats[a.BodyFormat] {
		return nil, false, fmt.Errorf("body_format must be text or markdown")
	}
	for field, check := range map[string]struct {
		v   string
		max int
	}{
		"title": {a.Title, maxActivityTitle}, "summary": {a.Summary, maxActivitySummary}, "body": {a.Body, maxActivityBody},
		"external_id": {a.ExternalID, maxActivityExternalID}, "group_key": {a.GroupKey, maxActivityGroupKey},
		"source_label": {a.SourceLabel, maxActivitySourceLabel}, "safe": {a.Safe, 64},
	} {
		if err := tooLong(field, check.v, check.max); err != nil {
			return nil, false, err
		}
	}

	if a.Actor, err = validateActivityActor(in.Actor); err != nil {
		return nil, false, err
	}
	if len(in.Participants) > maxActivityParticipants {
		return nil, false, fmt.Errorf("too many participants (max %d)", maxActivityParticipants)
	}
	for i := range in.Participants {
		p, perr := validateActivityActor(&in.Participants[i])
		if perr != nil {
			return nil, false, fmt.Errorf("participants[%d]: %w", i, perr)
		}
		if p != nil {
			a.Participants = append(a.Participants, *p)
		}
	}

	occurred, err := parseActivityTime("occurred_at", in.OccurredAt)
	if err != nil {
		return nil, false, err
	}
	if occurred != nil {
		if occurred.After(now.Add(maxActivityFuture)) {
			return nil, false, fmt.Errorf("occurred_at lies too far in the future")
		}
		a.OccurredAt = *occurred
	} else {
		a.OccurredAt = now
	}
	expires, err := parseActivityTime("expires_at", in.ExpiresAt)
	if err != nil {
		return nil, false, err
	}
	if expires != nil {
		if !expires.After(now) {
			return nil, false, fmt.Errorf("expires_at must be in the future")
		}
		a.ExpiresAt = expires
	}

	if a.Links, err = validateActivityLinks(in.Links); err != nil {
		return nil, false, err
	}
	if a.Attachments, err = validateActivityAttachments(in.Attachments); err != nil {
		return nil, false, err
	}
	if a.Tags, err = normalizeActivityTags(in.Tags); err != nil {
		return nil, false, err
	}

	if len(in.Data) > 0 && string(in.Data) != "null" {
		if len(in.Data) > maxActivityDataBytes {
			return nil, false, fmt.Errorf("data is too large (max %d bytes)", maxActivityDataBytes)
		}
		if !json.Valid(in.Data) {
			return nil, false, fmt.Errorf("data must be valid JSON")
		}
		a.Data = in.Data
	}

	if in.Read != nil {
		applyRead = true
		a.Read = *in.Read
	}
	if in.Archived != nil {
		a.Archived = *in.Archived
	}
	return a, applyRead, nil
}
