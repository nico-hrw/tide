package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/nicoh/tide/internal/db"
	"github.com/nicoh/tide/internal/store"
)

func TestValidateOAuthRedirectURI(t *testing.T) {
	valid := []string{
		"http://127.0.0.1:54321/callback",
		"http://localhost:8888/callback",
		"http://[::1]:9000/cb",
		"https://widgets.example.com/oauth/cb",
	}
	for _, u := range valid {
		if err := validateOAuthRedirectURI(u); err != nil {
			t.Errorf("expected valid redirect_uri %q, got error: %v", u, err)
		}
	}

	invalid := []string{
		"",
		"http://example.com/callback",
		"javascript:alert(1)",
		"file:///etc/passwd",
		"https://example.com/cb#frag",
		"tide://callback",
	}
	for _, u := range invalid {
		if err := validateOAuthRedirectURI(u); err == nil {
			t.Errorf("expected invalid redirect_uri %q to fail", u)
		}
	}
}

func TestOAuthAuthorizeAndExchangeToken(t *testing.T) {
	sqliteStore, err := store.NewSQLiteStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewSQLiteStore: %v", err)
	}
	defer sqliteStore.Close()

	if err := sqliteStore.CreateUser(context.Background(), &db.User{
		ID:              "user-123",
		EncryptedVault:  []byte("vault"),
		EncryptedPepper: []byte("pepper"),
		PublicKey:       "pubkey",
		CreatedAt:       time.Now(),
	}); err != nil {
		t.Fatalf("CreateUser: %v", err)
	}

	h := NewOAuthHandler(sqliteStore)

	authBody := `{"client_name":"ModernWidgets","redirect_uri":"http://127.0.0.1:51234/callback","scopes":["events:read"]}`
	req := httptest.NewRequest(http.MethodPost, "/api/v1/oauth/authorize", strings.NewReader(authBody))
	req = req.WithContext(context.WithValue(req.Context(), "user_id", "user-123"))
	rr := httptest.NewRecorder()
	h.Authorize(rr, req)

	if rr.Code != http.StatusOK {
		t.Fatalf("Authorize status = %d, body = %s", rr.Code, rr.Body.String())
	}

	var authResp struct {
		Code      string `json:"code"`
		ExpiresIn int    `json:"expires_in"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &authResp); err != nil {
		t.Fatalf("unmarshal authorize resp: %v", err)
	}
	if !strings.HasPrefix(authResp.Code, "tide_code_") {
		t.Fatalf("unexpected code format: %q", authResp.Code)
	}

	// Mismatched redirect_uri consumes or rejects? Wait: mismatch rejects; let's test wrong redirect_uri on a fresh code first.
	// Here let's test valid exchange first, then replay rejection.
	exBody, _ := json.Marshal(map[string]string{
		"code":         authResp.Code,
		"redirect_uri": "http://127.0.0.1:51234/callback",
	})
	exReq := httptest.NewRequest(http.MethodPost, "/api/v1/oauth/token", bytes.NewReader(exBody))
	exReq.Host = "hrw.rocks"
	exRR := httptest.NewRecorder()
	h.ExchangeToken(exRR, exReq)

	if exRR.Code != http.StatusOK {
		t.Fatalf("ExchangeToken status = %d, body = %s", exRR.Code, exRR.Body.String())
	}

	var exResp struct {
		AccessToken string   `json:"access_token"`
		TokenType   string   `json:"token_type"`
		Scopes      []string `json:"scopes"`
		APIBaseURL  string   `json:"api_base_url"`
	}
	if err := json.Unmarshal(exRR.Body.Bytes(), &exResp); err != nil {
		t.Fatalf("unmarshal token resp: %v", err)
	}
	if !strings.HasPrefix(exResp.AccessToken, "tide_pat_") {
		t.Fatalf("expected tide_pat_ token, got %q", exResp.AccessToken)
	}
	if exResp.TokenType != "Bearer" || len(exResp.Scopes) != 1 || exResp.Scopes[0] != "events:read" {
		t.Fatalf("unexpected token metadata: %+v", exResp)
	}

	// Replay must fail (single-use code)
	replayReq := httptest.NewRequest(http.MethodPost, "/api/v1/oauth/token", bytes.NewReader(exBody))
	replayRR := httptest.NewRecorder()
	h.ExchangeToken(replayRR, replayReq)
	if replayRR.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on code replay, got %d", replayRR.Code)
	}
}
