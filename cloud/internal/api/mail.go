package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/nicoh/tide/internal/mail"
	"github.com/nicoh/tide/internal/store"
)

type MailHandler struct {
	Store     *store.SQLiteStore
	MasterKey []byte
}

func NewMailHandler(s *store.SQLiteStore, masterKey []byte) *MailHandler {
	return &MailHandler{Store: s, MasterKey: masterKey}
}

func (h *MailHandler) RegisterRoutes(r chi.Router) {
	r.Use(AuthMiddleware)

	r.Get("/accounts", h.ListAccounts)
	r.Post("/accounts", h.CreateAccount)
	r.Post("/accounts/test", h.TestAccountConnection)
	r.Patch("/accounts/{id}", h.UpdateAccount)
	r.Delete("/accounts/{id}", h.DeleteAccount)
	r.Post("/accounts/{id}/sync", h.SyncAccount)
	r.Post("/sync", h.SyncAllAccounts)

	r.Get("/messages", h.ListMessages)
	r.Get("/messages/{id}", h.GetMessage)
	r.Patch("/messages/{id}", h.UpdateMessageFlags)
	r.Get("/folders", h.ListFolders)
	h.registerRuleRoutes(r)

	r.Get("/filters", h.ListFilters)
	r.Post("/filters", h.CreateFilter)
	r.Patch("/filters/{id}", h.UpdateFilter)
	r.Delete("/filters/{id}", h.DeleteFilter)

	r.Get("/feed", h.GetFeed)
}

// RegisterReadRoutes mounts the read-only mail routes for API tokens (scope mail:read).
// The caller adds the token auth; these routes do not add the session middleware.
func (h *MailHandler) RegisterReadRoutes(r chi.Router) {
	r.Get("/accounts", h.ListAccounts)
	r.Get("/messages", h.ListMessages)
	r.Get("/messages/{id}", h.GetMessage)
	r.Get("/folders", h.ListFolders)
	r.Get("/filters", h.ListFilters)
	r.Get("/feed", h.GetFeed)
}

func userIDFromCtx(r *http.Request) (string, bool) {
	id, ok := r.Context().Value("user_id").(string)
	return id, ok && id != ""
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

type accountPayload struct {
	Label        string `json:"label"`
	Email        string `json:"email"`
	Color        string `json:"color"`
	IMAPHost     string `json:"imap_host"`
	IMAPPort     int    `json:"imap_port"`
	IMAPTls      *bool  `json:"imap_tls"`
	IMAPUsername string `json:"imap_username"`
	Password     string `json:"password"`
	SyncEnabled  *bool  `json:"sync_enabled"`
	// LoadRemoteImages is the opt-in for images from the sender's servers.
	LoadRemoteImages *bool `json:"load_remote_images"`
}

func (h *MailHandler) ListAccounts(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	accounts, err := h.Store.ListMailAccounts(r.Context(), userID)
	if err != nil {
		http.Error(w, "Failed to list mail accounts", http.StatusInternalServerError)
		return
	}
	if prefs, err := h.Store.MailAccountLoadImages(r.Context(), userID); err == nil {
		for _, a := range accounts {
			a.LoadRemoteImages = prefs[a.ID]
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"accounts": accounts})
}

func (h *MailHandler) TestAccountConnection(w http.ResponseWriter, r *http.Request) {
	if _, ok := userIDFromCtx(r); !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	var req accountPayload
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}
	if strings.TrimSpace(req.IMAPHost) == "" || strings.TrimSpace(req.IMAPUsername) == "" || req.Password == "" {
		http.Error(w, "imap_host, imap_username and password are required", http.StatusBadRequest)
		return
	}
	useTLS := true
	if req.IMAPTls != nil {
		useTLS = *req.IMAPTls
	}
	err := mail.TestConnection(r.Context(), mail.ConnectionConfig{
		Host:     strings.TrimSpace(req.IMAPHost),
		Port:     req.IMAPPort,
		UseTLS:   useTLS,
		Username: strings.TrimSpace(req.IMAPUsername),
		Password: req.Password,
	})
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": mail.PublicError(err)})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *MailHandler) CreateAccount(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	var req accountPayload
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}
	if strings.TrimSpace(req.Label) == "" || strings.TrimSpace(req.Email) == "" ||
		strings.TrimSpace(req.IMAPHost) == "" || strings.TrimSpace(req.IMAPUsername) == "" || req.Password == "" {
		http.Error(w, "label, email, imap_host, imap_username and password are required", http.StatusBadRequest)
		return
	}

	encPass, err := mail.EncryptSecret(h.MasterKey, req.Password)
	if err != nil {
		http.Error(w, "Failed to encrypt credentials", http.StatusInternalServerError)
		return
	}
	useTLS := true
	if req.IMAPTls != nil {
		useTLS = *req.IMAPTls
	}
	syncEnabled := true
	if req.SyncEnabled != nil {
		syncEnabled = *req.SyncEnabled
	}
	port := req.IMAPPort
	if port <= 0 {
		if useTLS {
			port = 993
		} else {
			port = 143
		}
	}

	acc := &store.MailAccount{
		ID:                uuid.NewString(),
		UserID:            userID,
		Label:             strings.TrimSpace(req.Label),
		Email:             strings.TrimSpace(req.Email),
		Color:             strings.TrimSpace(req.Color),
		IMAPHost:          strings.TrimSpace(req.IMAPHost),
		IMAPPort:          port,
		IMAPTls:           useTLS,
		IMAPUsername:      strings.TrimSpace(req.IMAPUsername),
		EncryptedPassword: encPass,
		SyncEnabled:       syncEnabled,
	}
	if err := h.Store.CreateMailAccount(r.Context(), acc); err != nil {
		http.Error(w, "Failed to create mail account", http.StatusInternalServerError)
		return
	}

	if req.LoadRemoteImages != nil {
		_ = h.Store.SetMailAccountLoadImages(r.Context(), acc.ID, *req.LoadRemoteImages)
		acc.LoadRemoteImages = *req.LoadRemoteImages
	}

	// Trigger initial sync asynchronously so UI returns immediately
	go func(a *store.MailAccount) {
		_, _ = mail.SyncAccount(context.Background(), h.Store, h.MasterKey, a)
	}(acc)

	writeJSON(w, http.StatusCreated, acc)
}

func (h *MailHandler) UpdateAccount(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	id := chi.URLParam(r, "id")
	acc, err := h.Store.GetMailAccount(r.Context(), userID, id)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			http.Error(w, "Account not found", http.StatusNotFound)
			return
		}
		http.Error(w, "Failed to load account", http.StatusInternalServerError)
		return
	}

	var req accountPayload
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}
	if strings.TrimSpace(req.Label) != "" {
		acc.Label = strings.TrimSpace(req.Label)
	}
	if strings.TrimSpace(req.Email) != "" {
		acc.Email = strings.TrimSpace(req.Email)
	}
	if strings.TrimSpace(req.Color) != "" {
		acc.Color = strings.TrimSpace(req.Color)
	}
	// The stored password is sent to whatever server the account points at. Pointing it somewhere else must
	// therefore come with the password again, otherwise a hijacked session could redirect the credentials.
	serverChanged := (strings.TrimSpace(req.IMAPHost) != "" && !strings.EqualFold(strings.TrimSpace(req.IMAPHost), acc.IMAPHost)) ||
		(req.IMAPPort > 0 && req.IMAPPort != acc.IMAPPort) ||
		(req.IMAPTls != nil && *req.IMAPTls != acc.IMAPTls) ||
		(strings.TrimSpace(req.IMAPUsername) != "" && strings.TrimSpace(req.IMAPUsername) != acc.IMAPUsername)
	if serverChanged && req.Password == "" {
		http.Error(w, "password required when the server or user name changes", http.StatusBadRequest)
		return
	}
	if strings.TrimSpace(req.IMAPHost) != "" {
		acc.IMAPHost = strings.TrimSpace(req.IMAPHost)
	}
	if req.IMAPPort > 0 {
		acc.IMAPPort = req.IMAPPort
	}
	if req.IMAPTls != nil {
		acc.IMAPTls = *req.IMAPTls
	}
	if strings.TrimSpace(req.IMAPUsername) != "" {
		acc.IMAPUsername = strings.TrimSpace(req.IMAPUsername)
	}
	if req.Password != "" {
		enc, err := mail.EncryptSecret(h.MasterKey, req.Password)
		if err != nil {
			http.Error(w, "Failed to encrypt credentials", http.StatusInternalServerError)
			return
		}
		acc.EncryptedPassword = enc
	}
	if req.SyncEnabled != nil {
		acc.SyncEnabled = *req.SyncEnabled
	}

	if err := h.Store.UpdateMailAccount(r.Context(), acc); err != nil {
		http.Error(w, "Failed to update account", http.StatusInternalServerError)
		return
	}
	if req.LoadRemoteImages != nil {
		_ = h.Store.SetMailAccountLoadImages(r.Context(), acc.ID, *req.LoadRemoteImages)
	}
	if prefs, err := h.Store.MailAccountLoadImages(r.Context(), userID); err == nil {
		acc.LoadRemoteImages = prefs[acc.ID]
	}
	writeJSON(w, http.StatusOK, acc)
}

func (h *MailHandler) DeleteAccount(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	id := chi.URLParam(r, "id")
	if err := h.Store.DeleteMailAccount(r.Context(), userID, id); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			http.Error(w, "Account not found", http.StatusNotFound)
			return
		}
		http.Error(w, "Failed to delete account", http.StatusInternalServerError)
		return
	}
	mail.RemoveAccountActivities(r.Context(), h.Store, userID, id)
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (h *MailHandler) SyncAccount(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	id := chi.URLParam(r, "id")
	acc, err := h.Store.GetMailAccount(r.Context(), userID, id)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			http.Error(w, "Account not found", http.StatusNotFound)
			return
		}
		http.Error(w, "Failed to load account", http.StatusInternalServerError)
		return
	}
	folder := strings.TrimSpace(r.URL.Query().Get("folder"))
	if folder != "" && !mail.ValidFolderName(folder) && !strings.EqualFold(folder, "INBOX") {
		http.Error(w, "Invalid folder", http.StatusBadRequest)
		return
	}
	count, err := mail.SyncFolder(r.Context(), h.Store, h.MasterKey, acc, folder)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"synced": 0, "error": mail.PublicError(err)})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"synced": count})
}

func (h *MailHandler) SyncAllAccounts(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	accounts, err := h.Store.ListMailAccounts(r.Context(), userID)
	if err != nil {
		http.Error(w, "Failed to list accounts", http.StatusInternalServerError)
		return
	}
	total := 0
	errs := make([]string, 0)
	for _, acc := range accounts {
		if !acc.SyncEnabled {
			continue
		}
		n, err := mail.SyncAccount(r.Context(), h.Store, h.MasterKey, acc)
		if err != nil {
			errs = append(errs, acc.Label+": "+mail.PublicError(err))
		} else {
			total += n
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"synced": total, "errors": errs})
}

func (h *MailHandler) ListMessages(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	q := r.URL.Query()
	if fid := strings.TrimSpace(q.Get("filter_id")); fid != "" {
		h.listSavedSearch(w, r, userID, fid)
		return
	}
	var accountIDs []string
	if raw := strings.TrimSpace(q.Get("account_ids")); raw != "" {
		for _, part := range strings.Split(raw, ",") {
			if p := strings.TrimSpace(part); p != "" {
				accountIDs = append(accountIDs, p)
			}
		}
	} else if single := strings.TrimSpace(q.Get("account_id")); single != "" {
		accountIDs = []string{single}
	}

	limit, _ := strconv.Atoi(q.Get("limit"))
	offset, _ := strconv.Atoi(q.Get("offset"))

	var since *time.Time
	if s := strings.TrimSpace(q.Get("since")); s != "" {
		if t, err := time.Parse(time.RFC3339, s); err == nil {
			since = &t
		}
	}

	msgs, err := h.Store.ListMailMessages(r.Context(), userID, store.MailQuery{
		AccountIDs:      accountIDs,
		Folder:          strings.TrimSpace(q.Get("folder")),
		Query:           strings.TrimSpace(q.Get("q")),
		FromContains:    strings.TrimSpace(q.Get("from")),
		SubjectContains: strings.TrimSpace(q.Get("subject")),
		OnlyUnread:      q.Get("unread") == "true" || q.Get("unread") == "1",
		OnlyStarred:     q.Get("starred") == "true" || q.Get("starred") == "1",
		Since:           since,
		Limit:           limit,
		Offset:          offset,
	})
	if err != nil {
		http.Error(w, "Failed to list messages", http.StatusInternalServerError)
		return
	}
	_ = h.Store.AttachMailMarks(r.Context(), msgs)
	writeJSON(w, http.StatusOK, map[string]any{"messages": msgs})
}

func (h *MailHandler) GetMessage(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	id := chi.URLParam(r, "id")
	msg, err := h.Store.GetMailMessage(r.Context(), userID, id)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			http.Error(w, "Message not found", http.StatusNotFound)
			return
		}
		http.Error(w, "Failed to load message", http.StatusInternalServerError)
		return
	}
	_ = h.Store.AttachMailMarks(r.Context(), []*store.MailMessage{msg})
	writeJSON(w, http.StatusOK, msg)
}

func (h *MailHandler) UpdateMessageFlags(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	id := chi.URLParam(r, "id")
	var req struct {
		IsRead    *bool `json:"is_read"`
		IsStarred *bool `json:"is_starred"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}
	if err := h.Store.UpdateMailMessageFlags(r.Context(), userID, id, req.IsRead, req.IsStarred); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			http.Error(w, "Message not found", http.StatusNotFound)
			return
		}
		http.Error(w, "Failed to update flags", http.StatusInternalServerError)
		return
	}
	if req.IsRead != nil {
		mail.SyncActivityReadState(r.Context(), h.Store, userID, id, *req.IsRead)
	}

	// Best-effort sync of flags back to IMAP
	if msg, err := h.Store.GetMailMessage(r.Context(), userID, id); err == nil {
		if acc, err := h.Store.GetMailAccount(r.Context(), userID, msg.AccountID); err == nil {
			go func() {
				_ = mail.SetRemoteFlags(context.Background(), h.MasterKey, acc, msg.Folder, msg.UID, req.IsRead, req.IsStarred)
			}()
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{"updated": true})
}

func (h *MailHandler) ListFolders(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	accountID := strings.TrimSpace(r.URL.Query().Get("account_id"))
	folders, err := h.Store.ListMailFolders(r.Context(), userID, accountID)
	if err != nil {
		http.Error(w, "Failed to list folders", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"folders": folders})
}

type filterPayload struct {
	Name            string   `json:"name"`
	Color           string   `json:"color"`
	AccountIDs      []string `json:"account_ids"`
	Folder          string   `json:"folder"`
	FromContains    string   `json:"from_contains"`
	SubjectContains string   `json:"subject_contains"`
	Query           string   `json:"query"`
	OnlyUnread      *bool    `json:"only_unread"`
	OnlyStarred     *bool    `json:"only_starred"`
	ShowInFeed      *bool    `json:"show_in_feed"`
	SortOrder       *int     `json:"sort_order"`
	// Condition is the search as a rule tree (conditions only). null clears it.
	Condition json.RawMessage `json:"condition"`
}

// validCondition accepts an empty condition or a tree that the rule compiler accepts.
func validCondition(raw json.RawMessage) error {
	if len(raw) == 0 || string(raw) == "null" {
		return nil
	}
	if _, err := mail.ParseExpr(raw); err != nil {
		return err
	}
	return nil
}

func (h *MailHandler) ListFilters(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	filters, err := h.Store.ListMailFilters(r.Context(), userID)
	if err != nil {
		http.Error(w, "Failed to list filters", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"filters": filters})
}

func (h *MailHandler) CreateFilter(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	var req filterPayload
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}
	if strings.TrimSpace(req.Name) == "" {
		http.Error(w, "Filter name is required", http.StatusBadRequest)
		return
	}
	showInFeed := true
	if req.ShowInFeed != nil {
		showInFeed = *req.ShowInFeed
	}
	f := &store.MailFilter{
		ID:              uuid.NewString(),
		UserID:          userID,
		Name:            strings.TrimSpace(req.Name),
		Color:           strings.TrimSpace(req.Color),
		AccountIDs:      req.AccountIDs,
		Folder:          strings.TrimSpace(req.Folder),
		FromContains:    strings.TrimSpace(req.FromContains),
		SubjectContains: strings.TrimSpace(req.SubjectContains),
		Query:           strings.TrimSpace(req.Query),
		OnlyUnread:      req.OnlyUnread != nil && *req.OnlyUnread,
		OnlyStarred:     req.OnlyStarred != nil && *req.OnlyStarred,
		ShowInFeed:      showInFeed,
	}
	if req.SortOrder != nil {
		f.SortOrder = *req.SortOrder
	}
	if err := validCondition(req.Condition); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	f.Condition = req.Condition
	if err := h.Store.CreateMailFilter(r.Context(), f); err != nil {
		http.Error(w, "Failed to create filter", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusCreated, f)
}

func (h *MailHandler) UpdateFilter(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	id := chi.URLParam(r, "id")
	f, err := h.Store.GetMailFilter(r.Context(), userID, id)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			http.Error(w, "Filter not found", http.StatusNotFound)
			return
		}
		http.Error(w, "Failed to load filter", http.StatusInternalServerError)
		return
	}
	var req filterPayload
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}
	if strings.TrimSpace(req.Name) != "" {
		f.Name = strings.TrimSpace(req.Name)
	}
	if strings.TrimSpace(req.Color) != "" {
		f.Color = strings.TrimSpace(req.Color)
	}
	if req.AccountIDs != nil {
		f.AccountIDs = req.AccountIDs
	}
	f.Folder = strings.TrimSpace(req.Folder)
	f.FromContains = strings.TrimSpace(req.FromContains)
	f.SubjectContains = strings.TrimSpace(req.SubjectContains)
	f.Query = strings.TrimSpace(req.Query)
	if req.OnlyUnread != nil {
		f.OnlyUnread = *req.OnlyUnread
	}
	if req.OnlyStarred != nil {
		f.OnlyStarred = *req.OnlyStarred
	}
	if req.ShowInFeed != nil {
		f.ShowInFeed = *req.ShowInFeed
	}
	if req.SortOrder != nil {
		f.SortOrder = *req.SortOrder
	}
	if err := validCondition(req.Condition); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if req.Condition != nil {
		f.Condition = req.Condition
	}

	if err := h.Store.UpdateMailFilter(r.Context(), f); err != nil {
		http.Error(w, "Failed to update filter", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, f)
}

func (h *MailHandler) DeleteFilter(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	id := chi.URLParam(r, "id")
	if err := h.Store.DeleteMailFilter(r.Context(), userID, id); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			http.Error(w, "Filter not found", http.StatusNotFound)
			return
		}
		http.Error(w, "Failed to delete filter", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (h *MailHandler) GetFeed(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	var since *time.Time
	if s := strings.TrimSpace(q.Get("since")); s != "" {
		if t, err := time.Parse(time.RFC3339, s); err == nil {
			since = &t
		}
	}
	items, err := h.Store.ListMailFeed(r.Context(), userID, store.MailFeedQuery{
		FilterID:   strings.TrimSpace(q.Get("filter_id")),
		UnreadOnly: q.Get("unread") == "true" || q.Get("unread") == "1",
		Since:      since,
		Limit:      limit,
	})
	if err != nil {
		http.Error(w, "Failed to load mail feed", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

// listSavedSearch returns the messages a saved search matches. The filter's accounts and folder narrow the
// candidates; its condition tree decides. Bodies are loaded for each candidate, so body conditions work.
func (h *MailHandler) listSavedSearch(w http.ResponseWriter, r *http.Request, userID, filterID string) {
	f, err := h.Store.GetMailFilter(r.Context(), userID, filterID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			http.Error(w, "Filter not found", http.StatusNotFound)
			return
		}
		http.Error(w, "Failed to load filter", http.StatusInternalServerError)
		return
	}
	compiled, err := mail.ParseExpr(f.Condition)
	if err != nil {
		http.Error(w, "Search has no valid condition", http.StatusBadRequest)
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
	if offset < 0 {
		offset = 0
	}
	const pageSize, maxCandidates = 200, 1000

	out := make([]*store.MailMessage, 0, limit)
	skip := offset
	for page := 0; page*pageSize < maxCandidates && len(out) < limit; page++ {
		cands, err := h.Store.ListMailMessages(r.Context(), userID, store.MailQuery{
			AccountIDs: f.AccountIDs, Folder: f.Folder, Limit: pageSize, Offset: page * pageSize,
		})
		if err != nil {
			http.Error(w, "Failed to list messages", http.StatusInternalServerError)
			return
		}
		for _, c := range cands {
			full, err := h.Store.GetMailMessage(r.Context(), userID, c.ID)
			if err != nil || !compiled.Matches(mail.ViewOf(full)) {
				continue
			}
			if skip > 0 {
				skip--
				continue
			}
			out = append(out, c)
			if len(out) == limit {
				break
			}
		}
		if len(cands) < pageSize {
			break
		}
	}
	_ = h.Store.AttachMailMarks(r.Context(), out)
	writeJSON(w, http.StatusOK, map[string]any{"messages": out})
}
