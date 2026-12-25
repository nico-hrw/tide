package api

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/nicoh/tide/internal/db"
	"github.com/nicoh/tide/internal/store"
)

const oauthCodeTTL = 2 * time.Minute

type pendingAuthCode struct {
	Token       string
	TokenPrefix string
	Scopes      []string
	UserID      string
	Username    string
	RedirectURI string
	ExpiresAt   time.Time
}

// OAuthHandler implements a lightweight OAuth2-style authorization code flow
// that mints a scoped Personal Access Token (tide_pat_) for external apps.
type OAuthHandler struct {
	Store *store.SQLiteStore
	mu    sync.Mutex
	codes map[string]pendingAuthCode
}

func NewOAuthHandler(s *store.SQLiteStore) *OAuthHandler {
	return &OAuthHandler{
		Store: s,
		codes: make(map[string]pendingAuthCode),
	}
}

type oauthAuthorizeRequest struct {
	ClientName    string   `json:"client_name"`
	RedirectURI   string   `json:"redirect_uri"`
	Scopes        []string `json:"scopes"`
	ExpiresInDays int      `json:"expires_in_days"`
}

type oauthTokenRequest struct {
	Code        string `json:"code"`
	RedirectURI string `json:"redirect_uri"`
}

// validateOAuthRedirectURI allows https URLs with a host, or http URLs strictly on loopback hosts.
func validateOAuthRedirectURI(raw string) error {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return errInvalidRedirectURI("redirect_uri is required")
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return errInvalidRedirectURI("invalid redirect_uri")
	}
	if u.Fragment != "" {
		return errInvalidRedirectURI("redirect_uri must not contain a fragment")
	}
	host := strings.ToLower(u.Hostname())
	switch strings.ToLower(u.Scheme) {
	case "https":
		if host == "" {
			return errInvalidRedirectURI("https redirect_uri requires a host")
		}
		return nil
	case "http":
		if host == "127.0.0.1" || host == "localhost" || host == "::1" {
			return nil
		}
		return errInvalidRedirectURI("http redirect_uri is only allowed for loopback addresses")
	default:
		return errInvalidRedirectURI("unsupported redirect_uri scheme")
	}
}

type errInvalidRedirectURI string

func (e errInvalidRedirectURI) Error() string { return string(e) }

func (h *OAuthHandler) purgeExpiredLocked(now time.Time) {
	for k, v := range h.codes {
		if now.After(v.ExpiresAt) {
			delete(h.codes, k)
		}
	}
}

// Authorize mints a scoped tide_pat_ token and returns a single-use short-lived authorization code.
func (h *OAuthHandler) Authorize(w http.ResponseWriter, r *http.Request) {
	userID, ok := r.Context().Value("user_id").(string)
	if !ok || userID == "" {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	var req oauthAuthorizeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}

	if err := validateOAuthRedirectURI(req.RedirectURI); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if req.ExpiresInDays < 0 || req.ExpiresInDays > 3650 {
		http.Error(w, "expires_in_days must be between 0 and 3650", http.StatusBadRequest)
		return
	}

	clientName := strings.TrimSpace(req.ClientName)
	if clientName == "" {
		clientName = "Externe App"
	}
	if len(clientName) > 80 {
		clientName = clientName[:80]
	}

	rawScopes := req.Scopes
	if len(rawScopes) == 0 {
		rawScopes = []string{"events:read"}
	}
	validScopes := make([]string, 0, len(rawScopes))
	seen := make(map[string]bool)
	for _, sc := range rawScopes {
		sc = strings.TrimSpace(sc)
		if sc == "" || seen[sc] {
			continue
		}
		if _, exists := SupportedScopes[sc]; !exists {
			http.Error(w, "Unsupported scope: "+sc, http.StatusBadRequest)
			return
		}
		seen[sc] = true
		validScopes = append(validScopes, sc)
	}
	if len(validScopes) == 0 {
		http.Error(w, "At least one valid scope is required", http.StatusBadRequest)
		return
	}

	randomBytes := make([]byte, 32)
	if _, err := rand.Read(randomBytes); err != nil {
		http.Error(w, "Failed to generate token", http.StatusInternalServerError)
		return
	}
	rawHex := hex.EncodeToString(randomBytes)
	fullToken := "tide_pat_" + rawHex
	tokenPrefix := "tide_pat_" + rawHex[:8] + "..."

	hashBytes := sha256.Sum256([]byte(fullToken))
	tokenHash := hex.EncodeToString(hashBytes[:])

	var expiresAt *time.Time
	if req.ExpiresInDays > 0 {
		exp := time.Now().AddDate(0, 0, req.ExpiresInDays)
		expiresAt = &exp
	}

	tokenName := clientName + " (Web-Login)"
	if len(tokenName) > 100 {
		tokenName = tokenName[:100]
	}

	tokenModel := &db.APIToken{
		ID:           uuid.New().String(),
		UserID:       userID,
		Name:         tokenName,
		TokenHash:    tokenHash,
		TokenPrefix:  tokenPrefix,
		Scopes:       validScopes,
		ApprovalMode: normalizeApprovalMode(nil),
		CreatedAt:    time.Now(),
		ExpiresAt:    expiresAt,
	}
	if err := h.Store.CreateAPIToken(r.Context(), tokenModel); err != nil {
		http.Error(w, "Failed to save API token", http.StatusInternalServerError)
		return
	}

	codeBytes := make([]byte, 24)
	if _, err := rand.Read(codeBytes); err != nil {
		http.Error(w, "Failed to generate authorization code", http.StatusInternalServerError)
		return
	}
	code := "tide_code_" + hex.EncodeToString(codeBytes)

	username := ""
	if user, err := h.Store.GetUser(r.Context(), userID); err == nil && user != nil {
		username = user.Username
	}

	now := time.Now()
	h.mu.Lock()
	h.purgeExpiredLocked(now)
	h.codes[code] = pendingAuthCode{
		Token:       fullToken,
		TokenPrefix: tokenPrefix,
		Scopes:      validScopes,
		UserID:      userID,
		Username:    username,
		RedirectURI: strings.TrimSpace(req.RedirectURI),
		ExpiresAt:   now.Add(oauthCodeTTL),
	}
	h.mu.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"code":       code,
		"expires_in": int(oauthCodeTTL.Seconds()),
	})
}

// ExchangeToken exchanges a single-use authorization code for the minted tide_pat_ token.
func (h *OAuthHandler) ExchangeToken(w http.ResponseWriter, r *http.Request) {
	var req oauthTokenRequest
	contentType := strings.ToLower(r.Header.Get("Content-Type"))
	if strings.Contains(contentType, "application/x-www-form-urlencoded") {
		if err := r.ParseForm(); err != nil {
			http.Error(w, "Invalid form body", http.StatusBadRequest)
			return
		}
		req.Code = r.FormValue("code")
		req.RedirectURI = r.FormValue("redirect_uri")
	} else {
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "Invalid request body", http.StatusBadRequest)
			return
		}
	}

	code := strings.TrimSpace(req.Code)
	redirectURI := strings.TrimSpace(req.RedirectURI)
	if code == "" || redirectURI == "" {
		http.Error(w, "code and redirect_uri are required", http.StatusBadRequest)
		return
	}

	now := time.Now()
	h.mu.Lock()
	h.purgeExpiredLocked(now)
	entry, ok := h.codes[code]
	if ok {
		delete(h.codes, code)
	}
	h.mu.Unlock()

	if !ok || now.After(entry.ExpiresAt) {
		http.Error(w, "Invalid or expired authorization code", http.StatusBadRequest)
		return
	}
	if entry.RedirectURI != redirectURI {
		http.Error(w, "redirect_uri mismatch", http.StatusBadRequest)
		return
	}

	apiBaseURL := resolveAPIBaseURL(r)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"access_token": entry.Token,
		"token_type":   "Bearer",
		"scopes":       entry.Scopes,
		"api_base_url": apiBaseURL,
		"user": map[string]string{
			"id":       entry.UserID,
			"username": entry.Username,
		},
	})
}

func resolveAPIBaseURL(r *http.Request) string {
	if appURL := strings.TrimRight(strings.TrimSpace(os.Getenv("APP_URL")), "/"); appURL != "" {
		return appURL + "/api/v1"
	}
	scheme := "https"
	if proto := strings.TrimSpace(r.Header.Get("X-Forwarded-Proto")); proto != "" {
		scheme = proto
	} else if r.TLS == nil && (strings.HasPrefix(r.Host, "localhost") || strings.HasPrefix(r.Host, "127.0.0.1")) {
		scheme = "http"
	}
	host := strings.TrimSpace(r.Header.Get("X-Forwarded-Host"))
	if host == "" {
		host = r.Host
	}
	if host == "" {
		return "https://hrw.rocks/api/v1"
	}
	return scheme + "://" + host + "/api/v1"
}
