package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/nicoh/tide/internal/mail"
	"github.com/nicoh/tide/internal/store"
)

// Folders, moving and deleting mails, and mail rules (IF expression THEN actions).
// See web/docs/extensions/MAIL_PLUGIN.md.

func (h *MailHandler) registerRuleRoutes(r chi.Router) {
	r.Get("/accounts/{id}/folders", h.ListRemoteFolders)
	r.Post("/accounts/{id}/folders", h.CreateRemoteFolder)
	r.Post("/messages/{id}/move", h.MoveMessage)
	r.Delete("/messages/{id}", h.DeleteMessage)

	r.Get("/image", h.ProxyImage)

	r.Get("/rules", h.ListRules)
	r.Post("/rules", h.CreateRule)
	r.Post("/rules/test", h.TestRule)
	r.Post("/rules/{id}/apply", h.ApplyRule)
	r.Patch("/rules/{id}", h.UpdateRule)
	r.Delete("/rules/{id}", h.DeleteRule)
}

func (h *MailHandler) accountOf(w http.ResponseWriter, r *http.Request) (string, *store.MailAccount, bool) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return "", nil, false
	}
	acc, err := h.Store.GetMailAccount(r.Context(), userID, chi.URLParam(r, "id"))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			http.Error(w, "Account not found", http.StatusNotFound)
		} else {
			http.Error(w, "Failed to load account", http.StatusInternalServerError)
		}
		return "", nil, false
	}
	return userID, acc, true
}

// ListRemoteFolders handles GET /mail/accounts/{id}/folders (asks the server).
func (h *MailHandler) ListRemoteFolders(w http.ResponseWriter, r *http.Request) {
	_, acc, ok := h.accountOf(w, r)
	if !ok {
		return
	}
	folders, err := mail.ListFolders(r.Context(), h.MasterKey, acc)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": mail.PublicError(err)})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"folders": folders})
}

// CreateRemoteFolder handles POST /mail/accounts/{id}/folders {"name": "..."}.
func (h *MailHandler) CreateRemoteFolder(w http.ResponseWriter, r *http.Request) {
	_, acc, ok := h.accountOf(w, r)
	if !ok {
		return
	}
	var req struct {
		Name string `json:"name"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || !mail.ValidFolderName(req.Name) {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "Ungültiger Ordnername"})
		return
	}
	if err := mail.CreateFolder(r.Context(), h.MasterKey, acc, req.Name); err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "Ordner konnte nicht angelegt werden: " + mail.PublicError(err)})
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"name": strings.TrimSpace(req.Name)})
}

func (h *MailHandler) messageAndAccount(w http.ResponseWriter, r *http.Request) (string, *store.MailMessage, *store.MailAccount, bool) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return "", nil, nil, false
	}
	msg, err := h.Store.GetMailMessage(r.Context(), userID, chi.URLParam(r, "id"))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			http.Error(w, "Message not found", http.StatusNotFound)
		} else {
			http.Error(w, "Failed to load message", http.StatusInternalServerError)
		}
		return "", nil, nil, false
	}
	acc, err := h.Store.GetMailAccount(r.Context(), userID, msg.AccountID)
	if err != nil {
		http.Error(w, "Account not found", http.StatusNotFound)
		return "", nil, nil, false
	}
	return userID, msg, acc, true
}

// removeLocal forgets a message locally and retracts its activity card.
func (h *MailHandler) removeLocal(r *http.Request, userID string, msg *store.MailMessage) {
	_ = h.Store.DeleteMailMessage(r.Context(), userID, msg.ID)
	mail.RemoveMessageActivity(r.Context(), h.Store, userID, msg.ID)
}

// MoveMessage handles POST /mail/messages/{id}/move {"folder": "Archiv"} ("@spam" = junk folder).
func (h *MailHandler) MoveMessage(w http.ResponseWriter, r *http.Request) {
	userID, msg, acc, ok := h.messageAndAccount(w, r)
	if !ok {
		return
	}
	var req struct {
		Folder string `json:"folder"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || (req.Folder != mail.SpamFolder && !mail.ValidFolderName(req.Folder) && !strings.EqualFold(req.Folder, "INBOX")) {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "Ungültiger Zielordner"})
		return
	}
	if err := mail.MoveMessage(r.Context(), h.MasterKey, acc, msg.Folder, msg.UID, req.Folder); err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "Verschieben fehlgeschlagen: " + mail.PublicError(err)})
		return
	}
	h.removeLocal(r, userID, msg)
	writeJSON(w, http.StatusOK, map[string]any{"moved": true})
}

// DeleteMessage handles DELETE /mail/messages/{id}: removes the mail on the server (into the trash folder, or for
// good when it already is there) and in Tide.
func (h *MailHandler) DeleteMessage(w http.ResponseWriter, r *http.Request) {
	userID, msg, acc, ok := h.messageAndAccount(w, r)
	if !ok {
		return
	}
	permanent, err := mail.DeleteMessage(r.Context(), h.MasterKey, acc, msg.Folder, msg.UID)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "Löschen auf dem Server fehlgeschlagen: " + mail.PublicError(err)})
		return
	}
	h.removeLocal(r, userID, msg)
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true, "permanent": permanent})
}

type rulePayload struct {
	Name           string          `json:"name"`
	Color          string          `json:"color"`
	Enabled        *bool           `json:"enabled"`
	SortOrder      *int            `json:"sort_order"`
	AccountIDs     []string        `json:"account_ids"`
	Expression     json.RawMessage `json:"expression"`
	Actions        *mail.Actions   `json:"actions"`
	StopProcessing *bool           `json:"stop_processing"`
}

// validateRule checks a payload and returns an error text for the user, or "".
func (h *MailHandler) validateRule(r *http.Request, userID string, p *rulePayload, requireAll bool) string {
	if requireAll || strings.TrimSpace(p.Name) != "" {
		if n := strings.TrimSpace(p.Name); n == "" || len(n) > 80 {
			return "Der Name ist erforderlich (höchstens 80 Zeichen)"
		}
	}
	if len(p.Expression) > 0 || requireAll {
		if _, err := mail.ParseExpr(p.Expression); err != nil {
			return strings.TrimPrefix(err.Error(), mail.ErrInvalidRule.Error()+": ")
		}
	}
	if p.Actions != nil || requireAll {
		if p.Actions == nil {
			return "Es fehlt mindestens eine Aktion"
		}
		if err := mail.ValidateActions(p.Actions); err != nil {
			return strings.TrimPrefix(err.Error(), mail.ErrInvalidRule.Error()+": ")
		}
		if t := p.Actions.SaveToNotes; t != nil {
			if err := ValidateNoteFolder(r.Context(), h.Store, userID, t.FolderID); err != nil {
				return "Der gewählte Notizordner ist nicht verfügbar (" + err.Error() + ")"
			}
		}
	}
	for _, id := range p.AccountIDs {
		if _, err := h.Store.GetMailAccount(r.Context(), userID, id); err != nil {
			return "Unbekanntes Postfach"
		}
	}
	if len(p.AccountIDs) > 50 {
		return "Zu viele Postfächer"
	}
	return ""
}

func (h *MailHandler) ListRules(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	rules, err := h.Store.ListMailRules(r.Context(), userID)
	if err != nil {
		http.Error(w, "Failed to list rules", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"rules": rules})
}

func (h *MailHandler) CreateRule(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	var p rulePayload
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}
	if msg := h.validateRule(r, userID, &p, true); msg != "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": msg})
		return
	}
	existing, _ := h.Store.ListMailRules(r.Context(), userID)
	if len(existing) >= 100 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "Höchstens 100 Regeln"})
		return
	}
	actions, _ := json.Marshal(p.Actions)
	rule := &store.MailRule{
		ID: uuid.NewString(), UserID: userID, Name: strings.TrimSpace(p.Name), Color: colorOr(p.Color),
		Enabled: p.Enabled == nil || *p.Enabled, SortOrder: len(existing), AccountIDs: p.AccountIDs,
		Expression: p.Expression, Actions: actions, StopProcessing: p.StopProcessing != nil && *p.StopProcessing,
	}
	if p.SortOrder != nil {
		rule.SortOrder = *p.SortOrder
	}
	if err := h.Store.CreateMailRule(r.Context(), rule); err != nil {
		http.Error(w, "Failed to create rule", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusCreated, rule)
}

func colorOr(c string) string {
	c = strings.TrimSpace(c)
	if len(c) == 7 && c[0] == '#' {
		return c
	}
	return "#3B82F6"
}

func (h *MailHandler) UpdateRule(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	rule, err := h.Store.GetMailRule(r.Context(), userID, chi.URLParam(r, "id"))
	if err != nil {
		http.Error(w, "Rule not found", http.StatusNotFound)
		return
	}
	var p rulePayload
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}
	if msg := h.validateRule(r, userID, &p, false); msg != "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": msg})
		return
	}
	if n := strings.TrimSpace(p.Name); n != "" {
		rule.Name = n
	}
	if p.Color != "" {
		rule.Color = colorOr(p.Color)
	}
	if p.Enabled != nil {
		rule.Enabled = *p.Enabled
	}
	if p.SortOrder != nil {
		rule.SortOrder = *p.SortOrder
	}
	if p.AccountIDs != nil {
		rule.AccountIDs = p.AccountIDs
	}
	if len(p.Expression) > 0 {
		rule.Expression = p.Expression
	}
	if p.Actions != nil {
		rule.Actions, _ = json.Marshal(p.Actions)
	}
	if p.StopProcessing != nil {
		rule.StopProcessing = *p.StopProcessing
	}
	if err := h.Store.UpdateMailRule(r.Context(), rule); err != nil {
		http.Error(w, "Failed to update rule", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, rule)
}

func (h *MailHandler) DeleteRule(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	if err := h.Store.DeleteMailRule(r.Context(), userID, chi.URLParam(r, "id")); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			http.Error(w, "Rule not found", http.StatusNotFound)
			return
		}
		http.Error(w, "Failed to delete rule", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

// TestRule handles POST /mail/rules/test {"expression": {...}, "account_ids": [...]}: tries an expression on the
// newest 200 cached mails and returns how many match, with a few examples.
func (h *MailHandler) TestRule(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	var p struct {
		Expression json.RawMessage `json:"expression"`
		AccountIDs []string        `json:"account_ids"`
	}
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}
	c, err := mail.ParseExpr(p.Expression)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": strings.TrimPrefix(err.Error(), mail.ErrInvalidRule.Error()+": ")})
		return
	}
	msgs, err := h.Store.RecentMailMessagesFor(r.Context(), userID, p.AccountIDs, 200)
	if err != nil {
		http.Error(w, "Failed to load messages", http.StatusInternalServerError)
		return
	}
	only := map[string]bool{}
	for _, id := range p.AccountIDs {
		only[id] = true
	}
	type sample struct {
		Subject     string `json:"subject"`
		FromName    string `json:"from_name"`
		FromAddress string `json:"from_address"`
		ReceivedAt  any    `json:"received_at"`
	}
	checked, matched := 0, 0
	samples := []sample{}
	for _, m := range msgs {
		if len(only) > 0 && !only[m.AccountID] {
			continue
		}
		checked++
		if c.Matches(mail.ViewOf(m)) {
			matched++
			if len(samples) < 5 {
				samples = append(samples, sample{m.Subject, m.FromName, m.FromAddress, m.ReceivedAt})
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"checked": checked, "matched": matched, "samples": samples})
}

// ProxyImage handles GET /mail/image?u=<url>: delivers a remote image of a mail through the server. Only
// opted-in clients call it (the web app rewrites image addresses after the user chose to load images).
func (h *MailHandler) ProxyImage(w http.ResponseWriter, r *http.Request) {
	if _, ok := userIDFromCtx(r); !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	ct, data, err := mail.FetchImage(r.Context(), r.URL.Query().Get("u"))
	if err != nil {
		status := http.StatusBadGateway
		if errors.Is(err, mail.ErrNotAnImage) || errors.Is(err, mail.ErrBlockedHost) || errors.Is(err, mail.ErrBadPort) {
			status = http.StatusBadRequest
		}
		http.Error(w, "image not available", status)
		return
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	w.Header().Set("Cache-Control", "private, max-age=86400")
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	_, _ = w.Write(data)
}

// ApplyRule handles POST /mail/rules/{id}/apply {"message_id": "...", "account_id": "...", "folder": "INBOX"}:
// applies one rule by hand, to a single mail (message_id) or to the cached mails of a folder in one or all of
// the rule's mailboxes. Rules normally run only on new mail.
func (h *MailHandler) ApplyRule(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromCtx(r)
	if !ok {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	rule, err := h.Store.GetMailRule(r.Context(), userID, chi.URLParam(r, "id"))
	if err != nil {
		http.Error(w, "Rule not found", http.StatusNotFound)
		return
	}
	var req struct {
		MessageID string `json:"message_id"`
		AccountID string `json:"account_id"`
		Folder    string `json:"folder"`
		Limit     int    `json:"limit"` // newest mails to look at; default 500, at most 1000
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil && !errors.Is(err, io.EOF) {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}
	if f := strings.TrimSpace(req.Folder); f != "" && !strings.EqualFold(f, "INBOX") && !mail.ValidFolderName(f) {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "Ungültiger Ordner"})
		return
	}

	var accounts []*store.MailAccount
	switch {
	case req.MessageID != "":
		msg, err := h.Store.GetMailMessage(r.Context(), userID, req.MessageID)
		if err != nil {
			http.Error(w, "Message not found", http.StatusNotFound)
			return
		}
		acc, err := h.Store.GetMailAccount(r.Context(), userID, msg.AccountID)
		if err != nil {
			http.Error(w, "Account not found", http.StatusNotFound)
			return
		}
		accounts = []*store.MailAccount{acc}
	case req.AccountID != "":
		acc, err := h.Store.GetMailAccount(r.Context(), userID, req.AccountID)
		if err != nil {
			http.Error(w, "Account not found", http.StatusNotFound)
			return
		}
		accounts = []*store.MailAccount{acc}
	default:
		all, err := h.Store.ListMailAccounts(r.Context(), userID)
		if err != nil {
			http.Error(w, "Failed to list accounts", http.StatusInternalServerError)
			return
		}
		accounts = all
	}

	total := mail.ApplyResult{}
	var errs []string
	for _, acc := range accounts {
		res, err := mail.ApplyRule(r.Context(), h.Store, h.MasterKey, acc, rule, strings.TrimSpace(req.Folder), req.MessageID, req.Limit)
		if res != nil {
			total.Checked += res.Checked
			total.Matched += res.Matched
			total.Applied += res.Applied
			if res.Warning != "" {
				errs = append(errs, acc.Label+": "+res.Warning)
			}
		}
		switch {
		case errors.Is(err, mail.ErrRuleNotForAccount):
			continue // another mailbox, not an error when several were tried
		case err != nil:
			errs = append(errs, acc.Label+": "+mail.PublicError(err))
		}
	}
	if req.MessageID != "" && len(accounts) == 1 && total.Checked == 0 && len(errs) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "Die Regel gilt für dieses Postfach nicht"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"checked": total.Checked, "matched": total.Matched, "applied": total.Applied, "errors": errs})
}
