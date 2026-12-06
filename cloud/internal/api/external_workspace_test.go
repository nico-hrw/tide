package api_test

import (
	"net/http"
	"testing"
	"time"
)

// Workspace (safe) selection on the external API: create with an explicit workspace, list filtered by
// it, and unchanged behaviour when no workspace is given (default workspace "main").

// eventIDs returns the ids of the events in a list response.
func eventIDs(t *testing.T, body map[string]interface{}) map[string]string {
	t.Helper()
	out := map[string]string{}
	items, _ := body["events"].([]interface{})
	for _, it := range items {
		m, _ := it.(map[string]interface{})
		id, _ := m["id"].(string)
		safe, _ := m["safe"].(string)
		out[id] = safe
	}
	return out
}

func TestExternalEventsWorkspace(t *testing.T) {
	env := setupExtTestEnv(t)
	tok := env.newToken("events:read", "events:write")
	start := time.Now().UTC().Add(2 * time.Hour).Format(time.RFC3339)
	end := time.Now().UTC().Add(3 * time.Hour).Format(time.RFC3339)
	body := func(extra map[string]interface{}) map[string]interface{} {
		b := map[string]interface{}{"title": "T", "start": start, "end": end}
		for k, v := range extra {
			b[k] = v
		}
		return b
	}

	// No workspace given: stored in main, as before.
	defRec := env.do("POST", "/external/events", tok, body(nil))
	mustStatus(t, defRec, http.StatusCreated, "create event without workspace")
	defID := decodeJSON[struct {
		Event struct{ ID string `json:"id"` } `json:"event"`
	}](t, defRec).Event.ID

	// Explicit workspace via "safe" and via the alias "workspace".
	workRec := env.do("POST", "/external/events", tok, body(map[string]interface{}{"safe": "Work"}))
	mustStatus(t, workRec, http.StatusCreated, "create event in Work")
	workID := decodeJSON[struct {
		Event struct{ ID string `json:"id"` } `json:"event"`
	}](t, workRec).Event.ID
	aliasRec := env.do("POST", "/external/events", tok, body(map[string]interface{}{"workspace": "Work"}))
	mustStatus(t, aliasRec, http.StatusCreated, "create event via workspace alias")
	aliasID := decodeJSON[struct {
		Event struct{ ID string `json:"id"` } `json:"event"`
	}](t, aliasRec).Event.ID

	// Legacy name "Standard" maps to main.
	stdRec := env.do("POST", "/external/events", tok, body(map[string]interface{}{"safe": "Standard"}))
	mustStatus(t, stdRec, http.StatusCreated, "create event with Standard")
	stdID := decodeJSON[struct {
		Event struct{ ID string `json:"id"` } `json:"event"`
	}](t, stdRec).Event.ID

	// Unfiltered list returns all three, each with its workspace.
	all := decodeJSON[map[string]interface{}](t, env.do("GET", "/external/events", tok, nil))
	got := eventIDs(t, all)
	if got[defID] != "main" || got[workID] != "Work" || got[aliasID] != "Work" || got[stdID] != "main" {
		t.Fatalf("unfiltered list: unexpected workspaces %v", got)
	}

	// Filter by workspace, via both parameter names.
	for _, q := range []string{"?safe=Work", "?workspace=Work"} {
		rec := env.do("GET", "/external/events"+q, tok, nil)
		mustStatus(t, rec, http.StatusOK, "list "+q)
		ids := eventIDs(t, decodeJSON[map[string]interface{}](t, rec))
		if len(ids) != 2 || ids[workID] != "Work" || ids[aliasID] != "Work" {
			t.Fatalf("list %s: expected the two Work events, got %v", q, ids)
		}
	}
	mainIDs := eventIDs(t, decodeJSON[map[string]interface{}](t, env.do("GET", "/external/events?safe=Standard", tok, nil)))
	if len(mainIDs) != 2 || mainIDs[defID] != "main" || mainIDs[stdID] != "main" {
		t.Fatalf("list safe=Standard: expected the two main events, got %v", mainIDs)
	}

	// A scoped token may only create in its own workspace.
	scoped := env.newToken("events:write", "events:read", "safe:Uni")
	mustStatus(t, env.do("POST", "/external/events", scoped, body(map[string]interface{}{"safe": "Work"})), http.StatusForbidden, "scoped token, other workspace")
	mustStatus(t, env.do("POST", "/external/events", scoped, body(map[string]interface{}{"workspace": "Uni"})), http.StatusCreated, "scoped token, own workspace")
	mustStatus(t, env.do("POST", "/external/events", scoped, body(nil)), http.StatusCreated, "scoped token, no workspace stays as before")
}

func TestExternalTodosWorkspace(t *testing.T) {
	env := setupExtTestEnv(t)
	tok := env.newToken("todos:read", "todos:write")

	defRec := env.do("POST", "/external/todos", tok, map[string]interface{}{"title": "Default"})
	mustStatus(t, defRec, http.StatusCreated, "create todo without workspace")
	defTodo := decodeJSON[map[string]interface{}](t, defRec)
	if defTodo["safe"] != "main" {
		t.Fatalf("todo without workspace: expected safe main, got %v", defTodo["safe"])
	}

	workRec := env.do("POST", "/external/todos", tok, map[string]interface{}{"title": "Work", "safe": "Work"})
	mustStatus(t, workRec, http.StatusCreated, "create todo in Work")
	workTodo := decodeJSON[map[string]interface{}](t, workRec)
	aliasRec := env.do("POST", "/external/todos", tok, map[string]interface{}{"title": "Alias", "workspace": "Work"})
	mustStatus(t, aliasRec, http.StatusCreated, "create todo via workspace alias")
	aliasTodo := decodeJSON[map[string]interface{}](t, aliasRec)
	if workTodo["safe"] != "Work" || aliasTodo["safe"] != "Work" {
		t.Fatalf("expected Work workspace, got %v / %v", workTodo["safe"], aliasTodo["safe"])
	}

	listTitles := func(query string) map[string]bool {
		t.Helper()
		rec := env.do("GET", "/external/todos"+query, tok, nil)
		mustStatus(t, rec, http.StatusOK, "list todos"+query)
		items := decodeJSON[[]map[string]interface{}](t, rec)
		out := map[string]bool{}
		for _, it := range items {
			title, _ := it["title"].(string)
			out[title] = true
		}
		return out
	}

	if all := listTitles(""); !all["Default"] || !all["Work"] || !all["Alias"] {
		t.Fatalf("unfiltered todo list: %v", all)
	}
	if w := listTitles("?safe=Work"); len(w) != 2 || !w["Work"] || !w["Alias"] || w["Default"] {
		t.Fatalf("todo list safe=Work: %v", w)
	}
	if w := listTitles("?workspace=Work"); len(w) != 2 || !w["Work"] || !w["Alias"] {
		t.Fatalf("todo list workspace=Work: %v", w)
	}
	if m := listTitles("?safe=Standard"); len(m) != 1 || !m["Default"] {
		t.Fatalf("todo list safe=Standard: %v", m)
	}
}

func TestExternalNotesWorkspace(t *testing.T) {
	env := setupExtTestEnv(t)
	tok := env.newToken("notes:read", "notes:write")

	defRec := env.do("POST", "/external/notes", tok, map[string]interface{}{"title": "Default note"})
	mustStatus(t, defRec, http.StatusCreated, "create note without workspace")
	workRec := env.do("POST", "/external/notes", tok, map[string]interface{}{"title": "Work note", "workspace": "Work"})
	mustStatus(t, workRec, http.StatusCreated, "create note in Work")
	safeRec := env.do("POST", "/external/notes", tok, map[string]interface{}{"title": "Safe note", "safe": "Work"})
	mustStatus(t, safeRec, http.StatusCreated, "create note via safe")

	titles := func(query string) map[string]bool {
		t.Helper()
		rec := env.do("GET", "/external/notes"+query, tok, nil)
		mustStatus(t, rec, http.StatusOK, "list notes"+query)
		body := decodeJSON[map[string]interface{}](t, rec)
		out := map[string]bool{}
		items, _ := body["notes"].([]interface{})
		for _, it := range items {
			m, _ := it.(map[string]interface{})
			title, _ := m["title"].(string)
			out[title] = true
		}
		return out
	}

	if all := titles(""); !all["Default note"] || !all["Work note"] || !all["Safe note"] {
		t.Fatalf("unfiltered note list: %v", all)
	}
	if w := titles("?workspace=Work"); len(w) != 2 || !w["Work note"] || !w["Safe note"] || w["Default note"] {
		t.Fatalf("note list workspace=Work: %v", w)
	}
	if w := titles("?safe=Work"); len(w) != 2 || !w["Work note"] || !w["Safe note"] {
		t.Fatalf("note list safe=Work: %v", w)
	}
	if m := titles("?workspace=Standard"); len(m) != 1 || !m["Default note"] {
		t.Fatalf("note list workspace=Standard: %v", m)
	}
}
