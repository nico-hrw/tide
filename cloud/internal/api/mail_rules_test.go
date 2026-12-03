package api_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/golang-jwt/jwt/v5"
	"github.com/nicoh/tide/internal/api"
	"github.com/nicoh/tide/internal/db"
	"github.com/nicoh/tide/internal/mail"
	"github.com/nicoh/tide/internal/store"
)

type mailEnv struct {
	t      *testing.T
	s      *store.SQLiteStore
	router http.Handler
	token  string
}

func newMailEnv(t *testing.T) *mailEnv {
	t.Helper()
	t.Setenv("JWT_SECRET", "mail-test-secret-mail-test-secret-1234")
	t.Setenv("MAIL_ALLOW_PRIVATE_HOSTS", "")
	s, _ := setupTestStore(t)
	if err := s.CreateUser(context.Background(), &db.User{ID: "user-m", EncryptedVault: []byte("v"), EncryptedPepper: []byte("p"), PublicKey: "k", CreatedAt: time.Now()}); err != nil {
		t.Fatal(err)
	}
	tok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": "user-m", "exp": time.Now().Add(time.Hour).Unix()}).
		SignedString([]byte("mail-test-secret-mail-test-secret-1234"))
	if err != nil {
		t.Fatal(err)
	}
	r := chi.NewRouter()
	r.Route("/api/v1/mail", api.NewMailHandler(s, []byte("01234567890123456789012345678901")).RegisterRoutes)
	return &mailEnv{t: t, s: s, router: r, token: tok}
}

func (e *mailEnv) do(method, path string, body any) *httptest.ResponseRecorder {
	e.t.Helper()
	var buf bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, "/api/v1/mail"+path, &buf)
	req.Header.Set("Authorization", "Bearer "+e.token)
	w := httptest.NewRecorder()
	e.router.ServeHTTP(w, req)
	return w
}

func (e *mailEnv) addAccount() string {
	enc, _ := mail.EncryptSecret([]byte("01234567890123456789012345678901"), "geheim")
	acc := &store.MailAccount{ID: "acc-x", UserID: "user-m", Label: "Uni", Email: "me@uni.edu", IMAPHost: "imap.uni.edu", IMAPPort: 993,
		IMAPTls: true, IMAPUsername: "me", EncryptedPassword: enc, SyncEnabled: false}
	if err := e.s.CreateMailAccount(context.Background(), acc); err != nil {
		e.t.Fatal(err)
	}
	return acc.ID
}

func TestMailAccount_ServerChangeNeedsPassword(t *testing.T) {
	e := newMailEnv(t)
	id := e.addAccount()

	for name, body := range map[string]map[string]any{
		"host":     {"imap_host": "evil.example"},
		"port":     {"imap_port": 143},
		"tls":      {"imap_tls": false},
		"username": {"imap_username": "other"},
	} {
		if w := e.do("PATCH", "/accounts/"+id, body); w.Code != http.StatusBadRequest {
			t.Errorf("%s change without password: want 400, got %d", name, w.Code)
		}
	}
	acc, _ := e.s.GetMailAccount(context.Background(), "user-m", id)
	if acc.IMAPHost != "imap.uni.edu" || acc.IMAPPort != 993 || !acc.IMAPTls || acc.IMAPUsername != "me" {
		t.Fatalf("refused changes must not be stored: %+v", acc)
	}
	// Harmless edits, and the same host written differently, need no password.
	if w := e.do("PATCH", "/accounts/"+id, map[string]any{"label": "Hochschule", "imap_host": "IMAP.uni.edu", "load_remote_images": true}); w.Code != http.StatusOK {
		t.Fatalf("label change: %d %s", w.Code, w.Body.String())
	}
	var got struct {
		Label            string `json:"label"`
		LoadRemoteImages bool   `json:"load_remote_images"`
	}
	_ = json.Unmarshal(e.do("GET", "/accounts", nil).Body.Bytes(), &struct{}{})
	var list struct {
		Accounts []struct {
			Label            string `json:"label"`
			LoadRemoteImages bool   `json:"load_remote_images"`
		} `json:"accounts"`
	}
	_ = json.Unmarshal(e.do("GET", "/accounts", nil).Body.Bytes(), &list)
	if len(list.Accounts) != 1 {
		t.Fatalf("accounts: %+v", list)
	}
	got.Label, got.LoadRemoteImages = list.Accounts[0].Label, list.Accounts[0].LoadRemoteImages
	if got.Label != "Hochschule" || !got.LoadRemoteImages {
		t.Errorf("label/images opt-in not stored: %+v", got)
	}
	// With the password a server change goes through.
	if w := e.do("PATCH", "/accounts/"+id, map[string]any{"imap_host": "imap.other.edu", "password": "neu"}); w.Code != http.StatusOK {
		t.Errorf("server change with password: %d", w.Code)
	}
}

func TestMailTestConnection_RefusesInternalTargets(t *testing.T) {
	e := newMailEnv(t)
	for _, c := range []struct {
		host string
		port int
		want string
	}{
		{"127.0.0.1", 993, mail.ErrBlockedHost.Error()},
		{"169.254.169.254", 143, mail.ErrBlockedHost.Error()},
		{"10.0.0.8", 993, mail.ErrBlockedHost.Error()},
		{"8.8.8.8", 6379, mail.ErrBadPort.Error()},
	} {
		w := e.do("POST", "/accounts/test", map[string]any{"imap_host": c.host, "imap_port": c.port, "imap_username": "u", "password": "p"})
		var res struct {
			OK    bool   `json:"ok"`
			Error string `json:"error"`
		}
		_ = json.Unmarshal(w.Body.Bytes(), &res)
		if w.Code != http.StatusBadRequest || res.OK || res.Error != c.want {
			t.Errorf("%s:%d -> %d %q (want %q)", c.host, c.port, w.Code, res.Error, c.want)
		}
	}
}

func TestMailRulesAPI(t *testing.T) {
	e := newMailEnv(t)
	accID := e.addAccount()
	expr := map[string]any{"op": "or", "children": []any{
		map[string]any{"op": "match", "field": "subject", "match": "regex", "value": "klausur|prüfung"},
		map[string]any{"op": "not", "children": []any{map[string]any{"op": "match", "field": "from", "match": "contains", "value": "news"}}},
	}}
	actions := map[string]any{"move_to_folder": "@spam", "show_in_feed": true, "highlight": map[string]any{"color": "#FACC15", "hours": 12}}

	bad := []map[string]any{
		{"name": "", "expression": expr, "actions": actions},
		{"name": "x", "expression": map[string]any{"op": "match", "field": "subject", "match": "regex", "value": "(["}, "actions": actions},
		{"name": "x", "expression": expr},
		{"name": "x", "expression": expr, "actions": map[string]any{}},
		{"name": "x", "expression": expr, "actions": actions, "account_ids": []string{"fremd"}},
	}
	for i, b := range bad {
		if w := e.do("POST", "/rules", b); w.Code != http.StatusBadRequest {
			t.Errorf("bad rule %d: want 400, got %d %s", i, w.Code, w.Body.String())
		}
	}

	w := e.do("POST", "/rules", map[string]any{"name": "Regel 1", "expression": expr, "actions": actions, "account_ids": []string{accID}})
	if w.Code != http.StatusCreated {
		t.Fatalf("create: %d %s", w.Code, w.Body.String())
	}
	var rule struct {
		ID      string `json:"id"`
		Enabled bool   `json:"enabled"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &rule)
	if rule.ID == "" || !rule.Enabled {
		t.Fatalf("rule: %+v", rule)
	}

	if w := e.do("PATCH", "/rules/"+rule.ID, map[string]any{"enabled": false, "name": "Umbenannt"}); w.Code != http.StatusOK {
		t.Fatalf("patch: %d", w.Code)
	}
	if w := e.do("PATCH", "/rules/"+rule.ID, map[string]any{"expression": map[string]any{"op": "xor", "children": []any{}}}); w.Code != http.StatusBadRequest {
		t.Errorf("invalid expression on patch: %d", w.Code)
	}
	var list struct {
		Rules []struct {
			Name    string `json:"name"`
			Enabled bool   `json:"enabled"`
		} `json:"rules"`
	}
	_ = json.Unmarshal(e.do("GET", "/rules", nil).Body.Bytes(), &list)
	if len(list.Rules) != 1 || list.Rules[0].Name != "Umbenannt" || list.Rules[0].Enabled {
		t.Fatalf("rules: %+v", list)
	}

	// Try the expression on cached mail.
	if err := e.s.UpsertMailMessages(context.Background(), []*store.MailMessage{
		{ID: "t1", UserID: "user-m", AccountID: accID, Folder: "INBOX", UID: 1, Subject: "Klausur", FromAddress: "prof@uni.edu", ReceivedAt: time.Now().UTC()},
		{ID: "t2", UserID: "user-m", AccountID: accID, Folder: "INBOX", UID: 2, Subject: "Hallo", FromAddress: "news@spam.example", ReceivedAt: time.Now().UTC().Add(-time.Minute)},
	}); err != nil {
		t.Fatal(err)
	}
	var res struct {
		Checked int `json:"checked"`
		Matched int `json:"matched"`
		Samples []struct {
			Subject string `json:"subject"`
		} `json:"samples"`
	}
	tw := e.do("POST", "/rules/test", map[string]any{"expression": expr})
	_ = json.Unmarshal(tw.Body.Bytes(), &res)
	if tw.Code != http.StatusOK || res.Checked != 2 || res.Matched != 1 || res.Samples[0].Subject != "Klausur" {
		t.Errorf("test endpoint: %d %+v", tw.Code, res)
	}
	if w := e.do("POST", "/rules/test", map[string]any{"expression": map[string]any{"op": "bogus"}}); w.Code != http.StatusBadRequest {
		t.Errorf("test with invalid expression: %d", w.Code)
	}

	if w := e.do("DELETE", "/rules/"+rule.ID, nil); w.Code != http.StatusOK {
		t.Fatalf("delete: %d", w.Code)
	}
	if w := e.do("DELETE", "/rules/"+rule.ID, nil); w.Code != http.StatusNotFound {
		t.Errorf("delete twice: %d", w.Code)
	}
}
