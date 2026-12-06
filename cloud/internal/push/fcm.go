// Package push sends Firebase Cloud Messaging (FCM) messages to the Android app through the HTTP v1 API.
//
// The service-account key is read from a file on the server (FCM_SERVICE_ACCOUNT_FILE). Its content is never
// logged and never written into the repository. Messages are data-only, so the Android app builds the
// notification itself (own channel and icon) and shows it even when the app is closed.
package push

import (
	"bytes"
	"context"
	"crypto/rsa"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const (
	messagingScope = "https://www.googleapis.com/auth/firebase.messaging"
	defaultTokenURI = "https://oauth2.googleapis.com/token"
	defaultFCMBase  = "https://fcm.googleapis.com"
	sendTimeout     = 10 * time.Second
	maxResponseRead = 4096
)

// TokenStore is the part of the store the sender needs to find and clean up device tokens.
type TokenStore interface {
	ListPushTokens(ctx context.Context, userID string) ([]string, error)
	DeletePushTokens(ctx context.Context, tokens []string) error
}

// Sender delivers data messages to all devices of a user.
type Sender struct {
	projectID   string
	clientEmail string
	key         *rsa.PrivateKey
	tokenURI    string
	fcmBase     string
	httpClient  *http.Client
	store       TokenStore

	mu          sync.Mutex
	accessToken string
	expiresAt   time.Time
}

type serviceAccount struct {
	Type        string `json:"type"`
	ProjectID   string `json:"project_id"`
	PrivateKey  string `json:"private_key"`
	ClientEmail string `json:"client_email"`
	TokenURI    string `json:"token_uri"`
}

// LoadSenderFromFile creates a sender from the service-account JSON at path.
// It returns (nil, nil) when path is empty: push is then disabled.
func LoadSenderFromFile(path string, store TokenStore) (*Sender, error) {
	path = strings.TrimSpace(path)
	if path == "" {
		return nil, nil
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read FCM service account file: %w", err)
	}
	return NewSender(raw, store)
}

// NewSender parses service-account JSON and returns a sender.
func NewSender(raw []byte, store TokenStore) (*Sender, error) {
	var sa serviceAccount
	if err := json.Unmarshal(raw, &sa); err != nil {
		return nil, errors.New("FCM service account JSON is invalid")
	}
	if sa.ProjectID == "" || sa.ClientEmail == "" || sa.PrivateKey == "" {
		return nil, errors.New("FCM service account JSON lacks project_id, client_email or private_key")
	}
	key, err := parseRSAKey(sa.PrivateKey)
	if err != nil {
		return nil, err
	}
	tokenURI := sa.TokenURI
	if tokenURI == "" {
		tokenURI = defaultTokenURI
	}
	return &Sender{
		projectID:   sa.ProjectID,
		clientEmail: sa.ClientEmail,
		key:         key,
		tokenURI:    tokenURI,
		fcmBase:     defaultFCMBase,
		httpClient:  &http.Client{Timeout: sendTimeout},
		store:       store,
	}, nil
}

func parseRSAKey(pemText string) (*rsa.PrivateKey, error) {
	block, _ := pem.Decode([]byte(pemText))
	if block == nil {
		return nil, errors.New("FCM private key is not PEM encoded")
	}
	if k, err := x509.ParsePKCS8PrivateKey(block.Bytes); err == nil {
		if rk, ok := k.(*rsa.PrivateKey); ok {
			return rk, nil
		}
		return nil, errors.New("FCM private key is not an RSA key")
	}
	rk, err := x509.ParsePKCS1PrivateKey(block.Bytes)
	if err != nil {
		return nil, errors.New("FCM private key cannot be parsed")
	}
	return rk, nil
}

// Notify sends data to all devices of userID in the background. It never blocks the caller and never
// returns an error; failures are logged without tokens or key material.
func (s *Sender) Notify(userID string, data map[string]string) {
	if s == nil || userID == "" {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*sendTimeout)
		defer cancel()
		if err := s.SendToUser(ctx, userID, data); err != nil {
			log.Printf("push: send failed: %v", err)
		}
	}()
}

// SendToUser delivers data to every registered device of userID. Tokens FCM reports as unregistered are removed.
func (s *Sender) SendToUser(ctx context.Context, userID string, data map[string]string) error {
	tokens, err := s.store.ListPushTokens(ctx, userID)
	if err != nil {
		return fmt.Errorf("list push tokens: %w", err)
	}
	if len(tokens) == 0 {
		return nil
	}
	access, err := s.getAccessToken(ctx)
	if err != nil {
		return err
	}

	var invalid []string
	var failed int
	for _, t := range tokens {
		status, body, err := s.sendOne(ctx, access, t, data)
		switch {
		case err != nil:
			failed++
		case status == http.StatusOK:
		case status == http.StatusNotFound || strings.Contains(body, "UNREGISTERED") ||
			strings.Contains(body, "not a valid FCM registration token"):
			invalid = append(invalid, t)
		default:
			failed++
			if status == http.StatusUnauthorized {
				s.resetAccessToken()
			}
			log.Printf("push: FCM answered HTTP %d", status)
		}
	}
	if len(invalid) > 0 {
		if err := s.store.DeletePushTokens(ctx, invalid); err != nil {
			log.Printf("push: removing %d invalid tokens failed: %v", len(invalid), err)
		} else {
			log.Printf("push: removed %d invalid device token(s)", len(invalid))
		}
	}
	if failed > 0 {
		return fmt.Errorf("%d of %d deliveries failed", failed, len(tokens))
	}
	return nil
}

func (s *Sender) sendOne(ctx context.Context, access, token string, data map[string]string) (int, string, error) {
	payload, err := json.Marshal(map[string]interface{}{
		"message": map[string]interface{}{
			"token": token,
			"data":  data,
			"android": map[string]interface{}{
				"priority": "high",
				"ttl":      "86400s",
			},
		},
	})
	if err != nil {
		return 0, "", err
	}
	endpoint := fmt.Sprintf("%s/v1/projects/%s/messages:send", s.fcmBase, url.PathEscape(s.projectID))
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return 0, "", err
	}
	req.Header.Set("Authorization", "Bearer "+access)
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return 0, "", errors.New("FCM request failed")
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(resp.Body, maxResponseRead))
	return resp.StatusCode, string(b), nil
}

func (s *Sender) getAccessToken(ctx context.Context) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.accessToken != "" && time.Now().Before(s.expiresAt) {
		return s.accessToken, nil
	}
	now := time.Now()
	claims := jwt.MapClaims{
		"iss":   s.clientEmail,
		"scope": messagingScope,
		"aud":   s.tokenURI,
		"iat":   now.Unix(),
		"exp":   now.Add(time.Hour).Unix(),
	}
	assertion, err := jwt.NewWithClaims(jwt.SigningMethodRS256, claims).SignedString(s.key)
	if err != nil {
		return "", errors.New("sign FCM assertion failed")
	}
	form := url.Values{
		"grant_type": {"urn:ietf:params:oauth:grant-type:jwt-bearer"},
		"assertion":  {assertion},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.tokenURI, strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", errors.New("FCM token request failed")
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("FCM token request answered HTTP %d", resp.StatusCode)
	}
	var tr struct {
		AccessToken string `json:"access_token"`
		ExpiresIn   int64  `json:"expires_in"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxResponseRead)).Decode(&tr); err != nil || tr.AccessToken == "" {
		return "", errors.New("FCM token response is invalid")
	}
	s.accessToken = tr.AccessToken
	s.expiresAt = now.Add(time.Duration(tr.ExpiresIn)*time.Second - 5*time.Minute)
	return s.accessToken, nil
}

func (s *Sender) resetAccessToken() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.accessToken = ""
	s.expiresAt = time.Time{}
}
