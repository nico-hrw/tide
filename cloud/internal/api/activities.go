package api

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/nicoh/tide/internal/db"
	"github.com/nicoh/tide/internal/mail"
	"github.com/nicoh/tide/internal/store"
)

// maxActivityBatch is the number of items one POST /activities/batch call may carry.
const maxActivityBatch = 100

// ActivitiesHandler serves the activity feed interface: plugins and integrations report activities,
// the Home page lists and filters them. Authentication works like the todos: session JWT or a
// Personal Access Token with the scope activities:read (read) or activities:write (report, change, delete).
type ActivitiesHandler struct {
	Store  *store.SQLiteStore
	Broker *Broker
	// Push sends notifications to the devices of the user (FCM); nil disables it.
	Push PushNotifier
}

// NewActivitiesHandler creates a handler.
func NewActivitiesHandler(s *store.SQLiteStore) *ActivitiesHandler {
	return &ActivitiesHandler{Store: s}
}

// WithBroker attaches the SSE broker used to push new entries to open Home pages.
func (h *ActivitiesHandler) WithBroker(b *Broker) *ActivitiesHandler {
	h.Broker = b
	return h
}

func (h *ActivitiesHandler) broadcast(userID string, payload map[string]interface{}) {
	if h.Broker == nil || userID == "" {
		return
	}
	if b, err := json.Marshal(payload); err == nil {
		h.Broker.Broadcast(userID, string(b))
	}
}

// WithPush attaches the FCM sender used for notifications while the app is closed.
func (h *ActivitiesHandler) WithPush(p PushNotifier) *ActivitiesHandler {
	h.Push = p
	return h
}

// PublishActivity pushes a stored or changed activity to the user's open clients. Used by plugins that write
// through the store (the mail plugin) instead of calling the HTTP interface.
func (h *ActivitiesHandler) PublishActivity(userID string, a *db.Activity, created bool) {
	eventType := "activity_updated"
	if created {
		eventType = "activity_created"
	}
	h.broadcast(userID, map[string]interface{}{"type": eventType, "activity_id": a.ID, "activity": a})
}

// PublishNotification sends a notification to the user's open clients (SSE) and, if the user has registered
// Android devices, also as an FCM data message so it arrives while the app is closed.
func (h *ActivitiesHandler) PublishNotification(userID string, n mail.Notification) {
	h.broadcast(userID, map[string]interface{}{"type": "notification", "notification": n})
	if h.Push != nil && userID != "" {
		h.Push.Notify(userID, pushNotificationData(n))
	}
}

// pushNotificationData maps a notification to FCM data fields (all values must be strings).
func pushNotificationData(n mail.Notification) map[string]string {
	return map[string]string{
		"type":   "notification",
		"title":  n.Title,
		"body":   n.Body,
		"source": n.Source,
		"link":   n.Link,
		"tag":    n.Tag,
	}
}

// PublishActivityDeleted tells open clients that an activity is gone.
func (h *ActivitiesHandler) PublishActivityDeleted(userID, activityID string) {
	h.broadcast(userID, map[string]interface{}{"type": "activity_deleted", "activity_id": activityID})
}

// RegisterRoutes mounts the routes on the router (expected at /api/v1/activities).
func (h *ActivitiesHandler) RegisterRoutes(r chi.Router) {
	read := h.requireScopes("activities:read", "activities:write")
	write := h.requireScopes("activities:write")
	r.Get("/", read(h.List))
	r.Post("/", write(h.Report))
	r.Delete("/", write(h.DeleteByExternalID))
	r.Post("/batch", write(h.ReportBatch))
	r.Post("/mark-read", write(h.MarkRead))
	r.Get("/sources", read(h.Sources))
	r.Get("/{id}", read(h.Get))
	r.Patch("/{id}", write(h.Update))
	r.Delete("/{id}", write(h.Delete))
}

func (h *ActivitiesHandler) requireScopes(scopes ...string) func(http.HandlerFunc) http.HandlerFunc {
	return func(next http.HandlerFunc) http.HandlerFunc {
		return DualAuthMiddleware(h.Store, scopes...)(next).ServeHTTP
	}
}

func writeActivityJSON(w http.ResponseWriter, status int, payload interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeActivityError(w http.ResponseWriter, status int, title, message string) {
	writeActivityJSON(w, status, map[string]string{"error": title, "message": message})
}

func splitCSV(raw string) []string {
	var out []string
	for _, p := range strings.Split(raw, ",") {
		if p = strings.ToLower(strings.TrimSpace(p)); p != "" {
			out = append(out, p)
		}
	}
	return out
}

// List handles GET /api/v1/activities.
//
// Filters (all optional, combined with AND): source, type (exact or "mail.*"), category, importance, unread,
// archived, tag, actor, group_key, safe, has_attachments, q, from, to. Paging: limit (default 50, max 200) and
// before (the next_cursor of the previous page).
func (h *ActivitiesHandler) List(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireUserID(w, r)
	if !ok {
		return
	}
	q := r.URL.Query()

	f := store.ActivityFilter{
		Sources:        splitCSV(q.Get("source")),
		Types:          splitCSV(q.Get("type")),
		Categories:     splitCSV(q.Get("category")),
		Importance:     strings.ToLower(strings.TrimSpace(q.Get("importance"))),
		Unread:         parseBoolParam(q.Get("unread")),
		Archived:       parseBoolParam(q.Get("archived")),
		Tag:            strings.ToLower(strings.TrimSpace(q.Get("tag"))),
		Actor:          q.Get("actor"),
		GroupKey:       strings.TrimSpace(q.Get("group_key")),
		Safe:           strings.TrimSpace(q.Get("safe")),
		HasAttachments: parseBoolParam(q.Get("has_attachments")),
		Search:         firstNonEmpty(q.Get("q"), q.Get("search")),
		Before:         strings.TrimSpace(q.Get("before")),
	}
	if f.Importance != "" && !activityImportance[f.Importance] {
		writeActivityError(w, http.StatusBadRequest, "Bad Request", "importance must be low, normal or high")
		return
	}
	for _, c := range f.Categories {
		if !activityCategories[c] {
			writeActivityError(w, http.StatusBadRequest, "Bad Request", "unknown category \""+c+"\"")
			return
		}
	}
	if v := q.Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n <= 0 {
			writeActivityError(w, http.StatusBadRequest, "Bad Request", "limit must be a positive number")
			return
		}
		f.Limit = n
	}
	for name, dst := range map[string]*time.Time{"from": &f.From, "to": &f.To} {
		if v := strings.TrimSpace(q.Get(name)); v != "" {
			t, err := time.Parse(time.RFC3339, v)
			if err != nil {
				writeActivityError(w, http.StatusBadRequest, "Bad Request", name+" must be an RFC 3339 timestamp")
				return
			}
			*dst = t
		}
	}

	page, err := h.Store.ListActivities(r.Context(), userID, f)
	if err != nil {
		if err.Error() == "invalid cursor" {
			writeActivityError(w, http.StatusBadRequest, "Bad Request", "before is not a valid cursor")
			return
		}
		writeActivityError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to list activities")
		return
	}
	var next interface{}
	if page.NextCursor != "" {
		next = page.NextCursor
	}
	writeActivityJSON(w, http.StatusOK, map[string]interface{}{
		"items":        page.Items,
		"next_cursor":  next,
		"unread_count": page.UnreadCount,
	})
}

// Sources handles GET /api/v1/activities/sources: one row per plugin that reported activities.
func (h *ActivitiesHandler) Sources(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireUserID(w, r)
	if !ok {
		return
	}
	rows, err := h.Store.ListActivitySources(r.Context(), userID)
	if err != nil {
		writeActivityError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to list sources")
		return
	}
	writeActivityJSON(w, http.StatusOK, map[string]interface{}{"sources": rows})
}

// Get handles GET /api/v1/activities/{id}.
func (h *ActivitiesHandler) Get(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireUserID(w, r)
	if !ok {
		return
	}
	a, err := h.Store.GetActivity(r.Context(), userID, chi.URLParam(r, "id"))
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeActivityError(w, http.StatusNotFound, "Not Found", "Activity not found")
			return
		}
		writeActivityError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to load activity")
		return
	}
	writeActivityJSON(w, http.StatusOK, a)
}

// report stores one validated input and broadcasts it. It returns the activity, whether it was created and an error message.
func (h *ActivitiesHandler) report(r *http.Request, userID string, in *activityInput) (*db.Activity, bool, string) {
	a, applyRead, err := buildActivity(in, time.Now().UTC())
	if err != nil {
		return nil, false, err.Error()
	}
	created, err := h.Store.UpsertActivity(r.Context(), userID, a, applyRead)
	if err != nil {
		return nil, false, "internal"
	}
	eventType := "activity_updated"
	if created {
		eventType = "activity_created"
	}
	h.broadcast(userID, map[string]interface{}{"type": eventType, "activity_id": a.ID, "activity": a})
	return a, created, ""
}

func decodeActivityBody(r *http.Request, dst interface{}) error {
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	return dec.Decode(dst)
}

// Report handles POST /api/v1/activities: create an activity, or update the one with the same source and external_id.
// 201 when created, 200 when an existing entry was updated.
func (h *ActivitiesHandler) Report(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireUserID(w, r)
	if !ok {
		return
	}
	var in activityInput
	if err := decodeActivityBody(r, &in); err != nil {
		writeActivityError(w, http.StatusBadRequest, "Bad Request", "Invalid JSON request body: "+err.Error())
		return
	}
	a, created, msg := h.report(r, userID, &in)
	if msg == "internal" {
		writeActivityError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to store activity")
		return
	}
	if msg != "" {
		writeActivityError(w, http.StatusBadRequest, "Bad Request", msg)
		return
	}
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	writeActivityJSON(w, status, a)
}

// ReportBatch handles POST /api/v1/activities/batch with {"items": [...]} (max 100). Items are handled independently:
// the response lists the outcome per item, in order.
func (h *ActivitiesHandler) ReportBatch(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireUserID(w, r)
	if !ok {
		return
	}
	var body struct {
		Items []activityInput `json:"items"`
	}
	if err := decodeActivityBody(r, &body); err != nil {
		writeActivityError(w, http.StatusBadRequest, "Bad Request", "Invalid JSON request body: "+err.Error())
		return
	}
	if len(body.Items) == 0 {
		writeActivityError(w, http.StatusBadRequest, "Bad Request", "items must contain at least one activity")
		return
	}
	if len(body.Items) > maxActivityBatch {
		writeActivityError(w, http.StatusBadRequest, "Bad Request", "too many items (max "+strconv.Itoa(maxActivityBatch)+")")
		return
	}

	type result struct {
		Index  int    `json:"index"`
		Status string `json:"status"` // created, updated or error
		ID     string `json:"id,omitempty"`
		Error  string `json:"error,omitempty"`
	}
	results := make([]result, 0, len(body.Items))
	created, updated, failed := 0, 0, 0
	for i := range body.Items {
		a, wasCreated, msg := h.report(r, userID, &body.Items[i])
		switch {
		case msg == "internal":
			results = append(results, result{Index: i, Status: "error", Error: "Failed to store activity"})
			failed++
		case msg != "":
			results = append(results, result{Index: i, Status: "error", Error: msg})
			failed++
		case wasCreated:
			results = append(results, result{Index: i, Status: "created", ID: a.ID})
			created++
		default:
			results = append(results, result{Index: i, Status: "updated", ID: a.ID})
			updated++
		}
	}
	writeActivityJSON(w, http.StatusOK, map[string]interface{}{
		"results": results, "created": created, "updated": updated, "failed": failed,
	})
}

// Update handles PATCH /api/v1/activities/{id}: {"read": bool, "archived": bool}. Content changes go through Report.
func (h *ActivitiesHandler) Update(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireUserID(w, r)
	if !ok {
		return
	}
	var body struct {
		Read     *bool `json:"read"`
		Archived *bool `json:"archived"`
	}
	if err := decodeActivityBody(r, &body); err != nil {
		writeActivityError(w, http.StatusBadRequest, "Bad Request", "Invalid JSON request body: "+err.Error())
		return
	}
	if body.Read == nil && body.Archived == nil {
		writeActivityError(w, http.StatusBadRequest, "Bad Request", "Send read and/or archived")
		return
	}
	a, err := h.Store.SetActivityState(r.Context(), userID, chi.URLParam(r, "id"), body.Read, body.Archived)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeActivityError(w, http.StatusNotFound, "Not Found", "Activity not found")
			return
		}
		writeActivityError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to update activity")
		return
	}
	h.broadcast(userID, map[string]interface{}{"type": "activity_updated", "activity_id": a.ID, "activity": a})
	writeActivityJSON(w, http.StatusOK, a)
}

// MarkRead handles POST /api/v1/activities/mark-read: {"ids": [...]} or {"source": "mail", "before": "<RFC 3339>"}.
// Without any field it marks every unread activity as read.
func (h *ActivitiesHandler) MarkRead(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireUserID(w, r)
	if !ok {
		return
	}
	var body struct {
		IDs    []string `json:"ids"`
		Source string   `json:"source"`
		Before string   `json:"before"`
	}
	if err := decodeActivityBody(r, &body); err != nil && !errors.Is(err, io.EOF) {
		writeActivityError(w, http.StatusBadRequest, "Bad Request", "Invalid JSON request body: "+err.Error())
		return
	}
	if len(body.IDs) > 500 {
		writeActivityError(w, http.StatusBadRequest, "Bad Request", "too many ids (max 500)")
		return
	}
	before, err := parseActivityTime("before", body.Before)
	if err != nil {
		writeActivityError(w, http.StatusBadRequest, "Bad Request", err.Error())
		return
	}
	var beforeT time.Time
	if before != nil {
		beforeT = *before
	}
	n, err := h.Store.MarkActivitiesRead(r.Context(), userID, body.IDs, strings.ToLower(strings.TrimSpace(body.Source)), beforeT)
	if err != nil {
		writeActivityError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to mark activities as read")
		return
	}
	if n > 0 {
		h.broadcast(userID, map[string]interface{}{"type": "activity_updated", "bulk": true})
	}
	writeActivityJSON(w, http.StatusOK, map[string]int64{"updated": n})
}

// Delete handles DELETE /api/v1/activities/{id}.
func (h *ActivitiesHandler) Delete(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireUserID(w, r)
	if !ok {
		return
	}
	id := chi.URLParam(r, "id")
	if err := h.Store.DeleteActivity(r.Context(), userID, id); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeActivityError(w, http.StatusNotFound, "Not Found", "Activity not found")
			return
		}
		writeActivityError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to delete activity")
		return
	}
	h.broadcast(userID, map[string]interface{}{"type": "activity_deleted", "activity_id": id})
	w.WriteHeader(http.StatusNoContent)
}

// DeleteByExternalID handles DELETE /api/v1/activities?source=mail&external_id=...: lets a plugin retract
// an activity (for example when the mail was deleted) without knowing Tide's id.
func (h *ActivitiesHandler) DeleteByExternalID(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireUserID(w, r)
	if !ok {
		return
	}
	source := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("source")))
	externalID := strings.TrimSpace(r.URL.Query().Get("external_id"))
	if source == "" || externalID == "" {
		writeActivityError(w, http.StatusBadRequest, "Bad Request", "source and external_id are required")
		return
	}
	id, err := h.Store.DeleteActivityByExternalID(r.Context(), userID, source, externalID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeActivityError(w, http.StatusNotFound, "Not Found", "Activity not found")
			return
		}
		writeActivityError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to delete activity")
		return
	}
	h.broadcast(userID, map[string]interface{}{"type": "activity_deleted", "activity_id": id})
	w.WriteHeader(http.StatusNoContent)
}
