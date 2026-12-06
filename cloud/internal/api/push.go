package api

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/nicoh/tide/internal/push"
	"github.com/nicoh/tide/internal/store"
)

// PushNotifier delivers a notification to a user's devices in the background (implemented by push.Sender).
type PushNotifier interface {
	Notify(userID string, data map[string]string)
}

// maxPushTokenLen bounds a device token; FCM tokens are about 150-200 characters.
const maxPushTokenLen = 4096

// PushHandler manages the device tokens of the Android app and sends test pushes.
// Routes (mounted under /api/v1/push, session auth, user scope):
//   - POST /devices            {token, platform}  register or move a device token to the current user
//   - POST /devices/unregister {token}            remove a device token of the current user
//   - POST /test                                  send a test push to all devices of the current user
type PushHandler struct {
	Store  *store.SQLiteStore
	Sender *push.Sender
}

// NewPushHandler creates the handler. sender may be nil; test pushes then answer 503.
func NewPushHandler(s *store.SQLiteStore, sender *push.Sender) *PushHandler {
	return &PushHandler{Store: s, Sender: sender}
}

// RegisterRoutes mounts the routes; the caller applies AuthMiddleware.
func (h *PushHandler) RegisterRoutes(r chi.Router) {
	r.Post("/devices", h.Register)
	r.Post("/devices/unregister", h.Unregister)
	r.Post("/test", h.Test)
}

type pushDeviceRequest struct {
	Token    string `json:"token"`
	Platform string `json:"platform"`
}

func validPushToken(t string) bool {
	if len(t) < 10 || len(t) > maxPushTokenLen {
		return false
	}
	return !strings.ContainsAny(t, " \t\r\n\x00")
}

// Register handles POST /api/v1/push/devices.
func (h *PushHandler) Register(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireUserID(w, r)
	if !ok {
		return
	}
	var req pushDeviceRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10)).Decode(&req); err != nil {
		writeActivityError(w, http.StatusBadRequest, "Bad Request", "invalid JSON body")
		return
	}
	req.Token = strings.TrimSpace(req.Token)
	if !validPushToken(req.Token) {
		writeActivityError(w, http.StatusBadRequest, "Bad Request", "token is missing or invalid")
		return
	}
	platform := strings.ToLower(strings.TrimSpace(req.Platform))
	if platform == "" {
		platform = "android"
	}
	if platform != "android" {
		writeActivityError(w, http.StatusBadRequest, "Bad Request", "platform must be android")
		return
	}
	if err := h.Store.UpsertPushDevice(r.Context(), userID, req.Token, platform); err != nil {
		writeActivityError(w, http.StatusInternalServerError, "Internal Server Error", "could not store device token")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// Unregister handles POST /api/v1/push/devices/unregister.
func (h *PushHandler) Unregister(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireUserID(w, r)
	if !ok {
		return
	}
	var req pushDeviceRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10)).Decode(&req); err != nil {
		writeActivityError(w, http.StatusBadRequest, "Bad Request", "invalid JSON body")
		return
	}
	req.Token = strings.TrimSpace(req.Token)
	if !validPushToken(req.Token) {
		writeActivityError(w, http.StatusBadRequest, "Bad Request", "token is missing or invalid")
		return
	}
	if _, err := h.Store.DeletePushDevice(r.Context(), userID, req.Token); err != nil {
		writeActivityError(w, http.StatusInternalServerError, "Internal Server Error", "could not remove device token")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// Test handles POST /api/v1/push/test. It sends synchronously and reports how many devices were addressed.
func (h *PushHandler) Test(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireUserID(w, r)
	if !ok {
		return
	}
	if h.Sender == nil {
		writeActivityError(w, http.StatusServiceUnavailable, "Unavailable", "push is not configured (FCM_SERVICE_ACCOUNT_FILE)")
		return
	}
	tokens, err := h.Store.ListPushTokens(r.Context(), userID)
	if err != nil {
		writeActivityError(w, http.StatusInternalServerError, "Internal Server Error", "could not read device tokens")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	data := map[string]string{
		"type":   "notification",
		"title":  "Tide Test-Push",
		"body":   "Push-Benachrichtigungen funktionieren.",
		"source": "test",
		"tag":    "push-test",
	}
	sendErr := h.Sender.SendToUser(ctx, userID, data)
	status := "sent"
	if sendErr != nil {
		status = "partial_failure"
	}
	writeActivityJSON(w, http.StatusOK, map[string]interface{}{
		"devices": len(tokens),
		"status":  status,
	})
}
