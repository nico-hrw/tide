package push

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/golang-jwt/jwt/v5"
)

type fakeTokenStore struct {
	mu      sync.Mutex
	tokens  map[string][]string
	deleted []string
}

func (f *fakeTokenStore) ListPushTokens(_ context.Context, userID string) ([]string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.tokens[userID]...), nil
}

func (f *fakeTokenStore) DeletePushTokens(_ context.Context, tokens []string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.deleted = append(f.deleted, tokens...)
	return nil
}

func newTestKeyPEM(t *testing.T) (*rsa.PrivateKey, string) {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	der, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		t.Fatal(err)
	}
	return key, string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
}

// newTestSender wires a sender to fake Google token and FCM endpoints. fcmHandler decides per token.
func newTestSender(t *testing.T, store TokenStore, fcmHandler func(token string, w http.ResponseWriter), gotAssertion *string) (*Sender, *rsa.PrivateKey) {
	t.Helper()
	key, keyPEM := newTestKeyPEM(t)
	tokenSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseForm(); err != nil {
			t.Errorf("parse form: %v", err)
		}
		if r.PostForm.Get("grant_type") != "urn:ietf:params:oauth:grant-type:jwt-bearer" {
			t.Errorf("unexpected grant_type %q", r.PostForm.Get("grant_type"))
		}
		*gotAssertion = r.PostForm.Get("assertion")
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"access_token":"test-access","expires_in":3600}`))
	}))
	t.Cleanup(tokenSrv.Close)

	fcmSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer test-access" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if !strings.HasSuffix(r.URL.Path, "/v1/projects/tide-test/messages:send") {
			t.Errorf("unexpected FCM path %q", r.URL.Path)
		}
		var body struct {
			Message struct {
				Token string            `json:"token"`
				Data  map[string]string `json:"data"`
			} `json:"message"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("decode body: %v", err)
		}
		if body.Message.Data["title"] == "" {
			t.Errorf("data message without title")
		}
		fcmHandler(body.Message.Token, w)
	}))
	t.Cleanup(fcmSrv.Close)

	sa, _ := json.Marshal(map[string]string{
		"type":         "service_account",
		"project_id":   "tide-test",
		"private_key":  keyPEM,
		"client_email": "push@tide-test.iam.gserviceaccount.com",
		"token_uri":    tokenSrv.URL,
	})
	s, err := NewSender(sa, store)
	if err != nil {
		t.Fatal(err)
	}
	s.fcmBase = fcmSrv.URL
	return s, key
}

func TestSendToUserDeliversAndRemovesUnregisteredTokens(t *testing.T) {
	store := &fakeTokenStore{tokens: map[string][]string{"u1": {"tok-ok-long-1", "tok-gone-long-2"}}}
	var assertion string
	sender, key := newTestSender(t, store, func(token string, w http.ResponseWriter) {
		if token == "tok-gone-long-2" {
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"error":{"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}`))
			return
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"name":"projects/tide-test/messages/1"}`))
	}, &assertion)

	err := sender.SendToUser(context.Background(), "u1", map[string]string{"title": "Hallo", "body": "x"})
	if err != nil {
		t.Fatalf("SendToUser: %v", err)
	}
	if len(store.deleted) != 1 || store.deleted[0] != "tok-gone-long-2" {
		t.Fatalf("expected only the unregistered token to be removed, got %v", store.deleted)
	}

	// The assertion must be a valid RS256 JWT for the service account.
	parsed, err := jwt.Parse(assertion, func(tok *jwt.Token) (interface{}, error) {
		if tok.Method != jwt.SigningMethodRS256 {
			t.Errorf("unexpected signing method %v", tok.Header["alg"])
		}
		return &key.PublicKey, nil
	})
	if err != nil || !parsed.Valid {
		t.Fatalf("assertion invalid: %v", err)
	}
	claims := parsed.Claims.(jwt.MapClaims)
	if claims["iss"] != "push@tide-test.iam.gserviceaccount.com" || claims["scope"] != messagingScope {
		t.Errorf("unexpected claims: %v", claims)
	}
}

func TestSendToUserWithoutTokensDoesNothing(t *testing.T) {
	store := &fakeTokenStore{tokens: map[string][]string{}}
	var assertion string
	sender, _ := newTestSender(t, store, func(string, http.ResponseWriter) {
		t.Error("FCM must not be called without tokens")
	}, &assertion)
	if err := sender.SendToUser(context.Background(), "nobody", map[string]string{"title": "x"}); err != nil {
		t.Fatal(err)
	}
	if assertion != "" {
		t.Error("no access token should be requested without tokens")
	}
}

func TestNewSenderRejectsIncompleteKey(t *testing.T) {
	if _, err := NewSender([]byte(`{"project_id":"p"}`), &fakeTokenStore{}); err == nil {
		t.Fatal("expected error for incomplete service account")
	}
}

func TestLoadSenderFromFileEmptyPathDisablesPush(t *testing.T) {
	s, err := LoadSenderFromFile("  ", &fakeTokenStore{})
	if err != nil || s != nil {
		t.Fatalf("expected disabled sender without error, got %v, %v", s, err)
	}
}

func TestNilSenderNotifyIsSafe(t *testing.T) {
	var s *Sender
	s.Notify("u1", map[string]string{"title": "x"})
}
