package api_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/nicoh/tide/internal/api"
	"github.com/nicoh/tide/internal/db"
	"github.com/nicoh/tide/internal/store"
)

type activityEnv struct {
	t      *testing.T
	s      *store.SQLiteStore
	router http.Handler
	read   string
	write  string
}

func newActivityEnv(t *testing.T) *activityEnv {
	t.Helper()
	s, _ := setupTestStore(t)
	for _, id := range []string{"user-a", "user-b"} {
		if err := s.CreateUser(context.Background(), &db.User{
			ID: id, EncryptedVault: []byte("v"), EncryptedPepper: []byte("p"), PublicKey: "k", CreatedAt: time.Now(),
		}); err != nil {
			t.Fatalf("create user: %v", err)
		}
	}
	r := chi.NewRouter()
	r.Route("/api/v1/activities", api.NewActivitiesHandler(s).RegisterRoutes)
	return &activityEnv{
		t: t, s: s, router: r,
		read:  createTestToken(t, s, "user-a", []string{"activities:read"}),
		write: createTestToken(t, s, "user-a", []string{"activities:write"}),
	}
}

func (e *activityEnv) do(method, path, token string, body interface{}) *httptest.ResponseRecorder {
	e.t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			e.t.Fatal(err)
		}
	}
	req := httptest.NewRequest(method, "/api/v1/activities"+path, &buf)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	e.router.ServeHTTP(w, req)
	return w
}

func decodeActivityJSON(t *testing.T, w *httptest.ResponseRecorder, dst interface{}) {
	t.Helper()
	if err := json.Unmarshal(w.Body.Bytes(), dst); err != nil {
		t.Fatalf("decode %q: %v", w.Body.String(), err)
	}
}

func mailActivity(externalID, title string) map[string]interface{} {
	return map[string]interface{}{
		"source": "mail", "source_label": "Mail", "external_id": externalID,
		"type": "mail.received", "category": "message", "title": title,
		"summary": "Kurztext", "body": "Langer Inhalt der Mail",
		"actor": map[string]interface{}{"name": "Prof. Schmidt", "email": "schmidt@uni.example"},
		"links": []map[string]interface{}{
			{"rel": "open", "label": "In Mail öffnen", "url": "https://mail.example/m/" + externalID},
			{"rel": "related", "target": map[string]string{"type": "note", "id": "note-1"}},
		},
		"attachments": []map[string]interface{}{
			{"name": "klausur.pdf", "mime_type": "application/pdf", "size": 1234, "url": "https://mail.example/a/1"},
		},
		"tags": []string{"Uni", "wichtig"},
	}
}

func TestActivitiesAPI_AuthAndScopes(t *testing.T) {
	e := newActivityEnv(t)

	if w := e.do("GET", "/", "", nil); w.Code != http.StatusUnauthorized {
		t.Fatalf("no token: want 401, got %d", w.Code)
	}
	if w := e.do("POST", "/", e.read, mailActivity("m1", "x")); w.Code != http.StatusForbidden {
		t.Fatalf("read token must not report: want 403, got %d", w.Code)
	}
	if w := e.do("GET", "/", e.read, nil); w.Code != http.StatusOK {
		t.Fatalf("read token may list: got %d %s", w.Code, w.Body.String())
	}
	if w := e.do("POST", "/", e.write, mailActivity("m1", "x")); w.Code != http.StatusCreated {
		t.Fatalf("write token may report: got %d %s", w.Code, w.Body.String())
	}
	// write implies read
	if w := e.do("GET", "/", e.write, nil); w.Code != http.StatusOK {
		t.Fatalf("write token may list: got %d", w.Code)
	}
}

func TestActivitiesAPI_ReportAndUpsert(t *testing.T) {
	e := newActivityEnv(t)

	w := e.do("POST", "/", e.write, mailActivity("m1", "Klausurtermin"))
	if w.Code != http.StatusCreated {
		t.Fatalf("create: %d %s", w.Code, w.Body.String())
	}
	var first db.Activity
	decodeActivityJSON(t, w, &first)
	if first.ID == "" || first.Read || first.Importance != "normal" || first.BodyFormat != "text" {
		t.Fatalf("defaults wrong: %+v", first)
	}
	if len(first.Tags) != 2 || first.Tags[0] != "uni" {
		t.Fatalf("tags must be lowercased: %v", first.Tags)
	}
	if len(first.Links) != 2 || first.Links[1].Target == nil || first.Links[1].Target.ID != "note-1" {
		t.Fatalf("links not stored: %+v", first.Links)
	}
	if len(first.Attachments) != 1 || first.Attachments[0].Kind != "document" {
		t.Fatalf("attachment kind should be guessed: %+v", first.Attachments)
	}

	// Mark read, then the plugin reports the same mail again: id and read state stay, content changes.
	if w := e.do("PATCH", "/"+first.ID, e.write, map[string]bool{"read": true}); w.Code != http.StatusOK {
		t.Fatalf("patch: %d %s", w.Code, w.Body.String())
	}
	upd := mailActivity("m1", "Klausurtermin (verschoben)")
	w = e.do("POST", "/", e.write, upd)
	if w.Code != http.StatusOK {
		t.Fatalf("upsert: want 200, got %d %s", w.Code, w.Body.String())
	}
	var second db.Activity
	decodeActivityJSON(t, w, &second)
	if second.ID != first.ID || second.Title != "Klausurtermin (verschoben)" || !second.Read {
		t.Fatalf("upsert must keep id and read state: %+v", second)
	}

	// Explicit read:false resets it.
	upd["read"] = false
	w = e.do("POST", "/", e.write, upd)
	var third db.Activity
	decodeActivityJSON(t, w, &third)
	if third.Read {
		t.Fatalf("explicit read=false must reset the state")
	}

	var list struct {
		Items       []db.Activity `json:"items"`
		UnreadCount int           `json:"unread_count"`
	}
	decodeActivityJSON(t, e.do("GET", "/", e.read, nil), &list)
	if len(list.Items) != 1 || list.UnreadCount != 1 {
		t.Fatalf("upsert must not duplicate: %+v", list)
	}
}

func TestActivitiesAPI_Validation(t *testing.T) {
	e := newActivityEnv(t)
	cases := map[string]func(m map[string]interface{}){
		"missing title":       func(m map[string]interface{}) { delete(m, "title") },
		"bad source":          func(m map[string]interface{}) { m["source"] = "Mail Plugin!" },
		"bad type":            func(m map[string]interface{}) { m["type"] = "received" },
		"bad category":        func(m map[string]interface{}) { m["category"] = "spam" },
		"bad importance":      func(m map[string]interface{}) { m["importance"] = "urgent" },
		"unknown field":       func(m map[string]interface{}) { m["colour"] = "red" },
		"future occurred_at":  func(m map[string]interface{}) { m["occurred_at"] = time.Now().Add(72 * time.Hour).Format(time.RFC3339) },
		"bad occurred_at":     func(m map[string]interface{}) { m["occurred_at"] = "gestern" },
		"past expires_at":     func(m map[string]interface{}) { m["expires_at"] = time.Now().Add(-time.Hour).Format(time.RFC3339) },
		"javascript link":     func(m map[string]interface{}) { m["links"] = []map[string]string{{"url": "javascript:alert(1)"}} },
		"data link":           func(m map[string]interface{}) { m["links"] = []map[string]string{{"url": "data:text/html,<b>x</b>"}} },
		"link without target": func(m map[string]interface{}) { m["links"] = []map[string]string{{"label": "nichts"}} },
		"link with both": func(m map[string]interface{}) {
			m["links"] = []map[string]interface{}{{"url": "https://a.example", "target": map[string]string{"type": "note", "id": "1"}}}
		},
		"ghost target": func(m map[string]interface{}) {
			m["links"] = []map[string]interface{}{{"target": map[string]string{"type": "note", "id": "ghost-evil"}}}
		},
		"bad target type": func(m map[string]interface{}) {
			m["links"] = []map[string]interface{}{{"target": map[string]string{"type": "database", "id": "1"}}}
		},
		"mailto attachment": func(m map[string]interface{}) {
			m["attachments"] = []map[string]interface{}{{"name": "a", "url": "mailto:x@y.z"}}
		},
		"attachment no name": func(m map[string]interface{}) { m["attachments"] = []map[string]interface{}{{"size": 1}} },
		"negative size":      func(m map[string]interface{}) { m["attachments"] = []map[string]interface{}{{"name": "a", "size": -1}} },
		"huge title":         func(m map[string]interface{}) { m["title"] = strings.Repeat("x", 201) },
		"bad actor email":    func(m map[string]interface{}) { m["actor"] = map[string]string{"name": "A", "email": "nope"} },
		"actor javascript img": func(m map[string]interface{}) {
			m["actor"] = map[string]string{"name": "A", "avatar_url": "javascript:x"}
		},
		"too many tags": func(m map[string]interface{}) {
			tags := make([]string, 21)
			for i := range tags {
				tags[i] = "t" + strings.Repeat("x", i)
			}
			m["tags"] = tags
		},
		"data too large": func(m map[string]interface{}) { m["data"] = map[string]string{"blob": strings.Repeat("x", 17*1024)} },
	}
	for name, mutate := range cases {
		m := mailActivity("v1", "Titel")
		mutate(m)
		if w := e.do("POST", "/", e.write, m); w.Code != http.StatusBadRequest {
			t.Errorf("%s: want 400, got %d %s", name, w.Code, w.Body.String())
		}
	}
	// Plain-text hygiene: control characters are removed, not rejected.
	m := mailActivity("v2", "Mit\x00Steuerzeichen\x07")
	w := e.do("POST", "/", e.write, m)
	if w.Code != http.StatusCreated {
		t.Fatalf("control characters should be stripped, got %d %s", w.Code, w.Body.String())
	}
	var got db.Activity
	decodeActivityJSON(t, w, &got)
	if got.Title != "MitSteuerzeichen" {
		t.Fatalf("title = %q", got.Title)
	}
}

func TestActivitiesAPI_FiltersAndPaging(t *testing.T) {
	e := newActivityEnv(t)
	now := time.Now().UTC()

	report := func(m map[string]interface{}) {
		t.Helper()
		if w := e.do("POST", "/", e.write, m); w.Code != http.StatusCreated {
			t.Fatalf("report: %d %s", w.Code, w.Body.String())
		}
	}
	m1 := mailActivity("m1", "Klausurtermin verschoben")
	m1["occurred_at"] = now.Add(-3 * time.Hour).Format(time.RFC3339)
	report(m1)
	m2 := mailActivity("m2", "Newsletter")
	m2["occurred_at"] = now.Add(-2 * time.Hour).Format(time.RFC3339)
	m2["importance"] = "low"
	m2["tags"] = []string{"newsletter"}
	m2["attachments"] = []map[string]interface{}{}
	m2["actor"] = map[string]string{"name": "Newsletter Bot", "kind": "bot"}
	report(m2)
	report(map[string]interface{}{
		"source": "calendar", "type": "event.created", "category": "event", "title": "Praktikum: Gespräch",
		"occurred_at": now.Add(-time.Hour).Format(time.RFC3339), "group_key": "praktikum", "safe": "Work",
	})
	report(map[string]interface{}{
		"source": "mail", "type": "mail.sent", "category": "message", "title": "Antwort gesendet",
		"external_id": "m3", "occurred_at": now.Format(time.RFC3339),
	})

	list := func(query string) (items []db.Activity, unread int, next string) {
		t.Helper()
		w := e.do("GET", "/?"+query, e.read, nil)
		if w.Code != http.StatusOK {
			t.Fatalf("GET %s: %d %s", query, w.Code, w.Body.String())
		}
		var out struct {
			Items       []db.Activity `json:"items"`
			NextCursor  *string       `json:"next_cursor"`
			UnreadCount int           `json:"unread_count"`
		}
		decodeActivityJSON(t, w, &out)
		if out.NextCursor != nil {
			next = *out.NextCursor
		}
		return out.Items, out.UnreadCount, next
	}
	titles := func(items []db.Activity) string {
		var s []string
		for _, i := range items {
			s = append(s, i.Title)
		}
		return strings.Join(s, "|")
	}

	if items, unread, _ := list(""); titles(items) != "Antwort gesendet|Praktikum: Gespräch|Newsletter|Klausurtermin verschoben" || unread != 4 {
		t.Fatalf("order/unread wrong: %s unread=%d", titles(items), unread)
	}
	checks := map[string]string{
		"source=calendar":             "Praktikum: Gespräch",
		"source=mail&type=mail.sent":  "Antwort gesendet",
		"type=mail.*":                 "Antwort gesendet|Newsletter|Klausurtermin verschoben",
		"category=event":              "Praktikum: Gespräch",
		"importance=low":              "Newsletter",
		"tag=newsletter":              "Newsletter",
		"actor=schmidt":               "Klausurtermin verschoben",
		"actor=bot":                   "Newsletter",
		"group_key=praktikum":         "Praktikum: Gespräch",
		"safe=Work":                   "Praktikum: Gespräch",
		"has_attachments=true":        "Klausurtermin verschoben",
		"q=verschoben":                "Klausurtermin verschoben",
		"q=langer+inhalt&source=mail": "Newsletter|Klausurtermin verschoben",
	}
	for query, want := range checks {
		if items, _, _ := list(query); titles(items) != want {
			t.Errorf("%s: got %q, want %q", query, titles(items), want)
		}
	}
	if items, _, _ := list("from=" + now.Add(-150*time.Minute).Format(time.RFC3339) + "&to=" + now.Add(-30*time.Minute).Format(time.RFC3339)); titles(items) != "Praktikum: Gespräch|Newsletter" {
		t.Errorf("time range: %q", titles(items))
	}

	// paging
	p1, _, next := list("limit=3")
	if len(p1) != 3 || next == "" {
		t.Fatalf("page 1: %d items, cursor %q", len(p1), next)
	}
	p2, _, next2 := list("limit=3&before=" + next)
	if titles(p2) != "Klausurtermin verschoben" || next2 != "" {
		t.Fatalf("page 2: %q cursor %q", titles(p2), next2)
	}
	if w := e.do("GET", "/?before=not-a-cursor", e.read, nil); w.Code != http.StatusBadRequest {
		t.Errorf("bad cursor: want 400, got %d", w.Code)
	}
	if w := e.do("GET", "/?category=spam", e.read, nil); w.Code != http.StatusBadRequest {
		t.Errorf("bad category filter: want 400, got %d", w.Code)
	}

	// sources
	var src struct {
		Sources []db.ActivitySourceSummary `json:"sources"`
	}
	decodeActivityJSON(t, e.do("GET", "/sources", e.read, nil), &src)
	if len(src.Sources) != 2 || src.Sources[0].Source != "mail" || src.Sources[0].Count != 3 || src.Sources[1].Source != "calendar" {
		t.Fatalf("sources: %+v", src.Sources)
	}
}

func TestActivitiesAPI_ReadStateAndDelete(t *testing.T) {
	e := newActivityEnv(t)
	var ids []string
	for _, ext := range []string{"a", "b", "c"} {
		w := e.do("POST", "/", e.write, mailActivity(ext, "Mail "+ext))
		var a db.Activity
		decodeActivityJSON(t, w, &a)
		ids = append(ids, a.ID)
	}

	var res map[string]int
	decodeActivityJSON(t, e.do("POST", "/mark-read", e.write, map[string]interface{}{"ids": []string{ids[0]}}), &res)
	if res["updated"] != 1 {
		t.Fatalf("mark ids: %v", res)
	}
	decodeActivityJSON(t, e.do("POST", "/mark-read", e.write, nil), &res)
	if res["updated"] != 2 {
		t.Fatalf("mark all: %v", res)
	}

	if w := e.do("PATCH", "/"+ids[1], e.write, map[string]bool{"archived": true}); w.Code != http.StatusOK {
		t.Fatalf("archive: %d", w.Code)
	}
	var list struct {
		Items []db.Activity `json:"items"`
	}
	decodeActivityJSON(t, e.do("GET", "/", e.read, nil), &list)
	if len(list.Items) != 2 {
		t.Fatalf("archived entries are hidden by default, got %d", len(list.Items))
	}
	decodeActivityJSON(t, e.do("GET", "/?archived=true", e.read, nil), &list)
	if len(list.Items) != 3 {
		t.Fatalf("archived=true includes them, got %d", len(list.Items))
	}

	if w := e.do("PATCH", "/"+ids[0], e.write, map[string]string{"title": "x"}); w.Code != http.StatusBadRequest {
		t.Errorf("patch with unknown field: want 400, got %d", w.Code)
	}
	if w := e.do("DELETE", "/?source=mail&external_id=a", e.write, nil); w.Code != http.StatusNoContent {
		t.Fatalf("delete by external id: %d", w.Code)
	}
	if w := e.do("DELETE", "/"+ids[2], e.write, nil); w.Code != http.StatusNoContent {
		t.Fatalf("delete: %d", w.Code)
	}
	if w := e.do("DELETE", "/"+ids[2], e.write, nil); w.Code != http.StatusNotFound {
		t.Fatalf("delete twice: want 404, got %d", w.Code)
	}
	if w := e.do("GET", "/"+ids[0], e.read, nil); w.Code != http.StatusNotFound {
		t.Fatalf("deleted entry: want 404, got %d", w.Code)
	}
}

func TestActivitiesAPI_BatchAndIsolation(t *testing.T) {
	e := newActivityEnv(t)
	good := mailActivity("b1", "Eins")
	bad := mailActivity("b2", "Zwei")
	delete(bad, "title")
	w := e.do("POST", "/batch", e.write, map[string]interface{}{"items": []interface{}{good, bad, good}})
	if w.Code != http.StatusOK {
		t.Fatalf("batch: %d %s", w.Code, w.Body.String())
	}
	var out struct {
		Results []struct {
			Status string `json:"status"`
			Error  string `json:"error"`
		} `json:"results"`
		Created, Updated, Failed int
	}
	decodeActivityJSON(t, w, &out)
	if out.Created != 1 || out.Updated != 1 || out.Failed != 1 || out.Results[1].Status != "error" || out.Results[1].Error == "" {
		t.Fatalf("batch result: %+v", out)
	}
	if w := e.do("POST", "/batch", e.write, map[string]interface{}{"items": []interface{}{}}); w.Code != http.StatusBadRequest {
		t.Errorf("empty batch: want 400, got %d", w.Code)
	}

	// Another user's token never sees user-a's entries.
	var list struct {
		Items []db.Activity `json:"items"`
	}
	decodeActivityJSON(t, e.do("GET", "/", e.read, nil), &list)
	if len(list.Items) != 1 {
		t.Fatalf("batch stored %d entries", len(list.Items))
	}
	id := list.Items[0].ID
	other := createTestToken(t, e.s, "user-b", []string{"activities:write"})
	if w := e.do("GET", "/"+id, other, nil); w.Code != http.StatusNotFound {
		t.Fatalf("foreign activity must be invisible: got %d", w.Code)
	}
	if w := e.do("DELETE", "/"+id, other, nil); w.Code != http.StatusNotFound {
		t.Fatalf("foreign activity must not be deletable: got %d", w.Code)
	}
}
