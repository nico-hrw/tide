package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/nicoh/tide/internal/db"
	"github.com/nicoh/tide/internal/store"
)

// AIHandler manages AI staging proposals, workspace AI keys, and morning briefing reports.
type AIHandler struct {
	Store     *store.SQLiteStore
	BlobStore store.BlobStore
	Broker    *Broker
}

func NewAIHandler(s *store.SQLiteStore, bs store.BlobStore, b *Broker) *AIHandler {
	return &AIHandler{Store: s, BlobStore: bs, Broker: b}
}

func (h *AIHandler) RegisterSessionRoutes(r chi.Router) {
	r.Use(AuthMiddleware)

	r.Get("/proposals", h.ListProposals)
	r.Post("/proposals/{id}/accept", h.AcceptProposal)
	r.Post("/proposals/{id}/reject", h.RejectProposal)
	r.Post("/proposals/batch/{batchID}/accept", h.AcceptBatch)
	r.Post("/proposals/batch/{batchID}/reject", h.RejectBatch)

	r.Get("/reports", h.ListReports)
	r.Get("/reports/latest", h.GetLatestReport)
	r.Delete("/reports/{id}", h.DeleteReport)

	r.Get("/workspace-keys", h.ListWorkspaceKeys)
	r.Put("/workspace-keys/{workspace}", h.UpsertWorkspaceKey)
	r.Delete("/workspace-keys/{workspace}", h.DeleteWorkspaceKey)
	r.Post("/workspace-keys/tokens/{tokenID}", h.BindTokenWorkspaceKeys)
	r.Patch("/notes/{fileID}/ai-access", h.UpdateNoteAIAccess)
	r.Patch("/folders/{folderID}/ai-access", h.UpdateFolderAIAccess)
}

// requiresApproval reports whether the current PAT requires user confirmation for resource ("notes"|"events"|"todos").
func requiresApproval(r *http.Request, resource string) bool {
	tokenID, _ := r.Context().Value("api_token_id").(string)
	if tokenID == "" {
		return false
	}
	modes, _ := r.Context().Value("token_approval_mode").(db.ApprovalModeMap)
	if modes == nil {
		return false
	}
	return modes[resource] == "confirm"
}

func stageProposal(r *http.Request, s *store.SQLiteStore, broker *Broker, userID, resourceType, action string, targetID *string, title string, payload interface{}) (*db.AIProposal, error) {
	tokenID, _ := r.Context().Value("api_token_id").(string)
	batchID := strings.TrimSpace(r.Header.Get("X-AI-Batch-Id"))
	if batchID == "" {
		batchID = strings.TrimSpace(r.URL.Query().Get("batch_id"))
	}
	if batchID == "" {
		batchID = uuid.New().String()
	}
	batchTitle := strings.TrimSpace(r.Header.Get("X-AI-Batch-Title"))
	if batchTitle == "" {
		batchTitle = strings.TrimSpace(r.URL.Query().Get("batch_title"))
	}

	rawPayload, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	p := &db.AIProposal{
		ID:           uuid.New().String(),
		UserID:       userID,
		TokenID:      tokenID,
		BatchID:      batchID,
		BatchTitle:   batchTitle,
		ResourceType: resourceType,
		Action:       action,
		TargetID:     targetID,
		Title:        title,
		Payload:      rawPayload,
		Status:       "pending",
		CreatedAt:    time.Now().UTC(),
	}
	if err := s.CreateAIProposal(r.Context(), p); err != nil {
		return nil, err
	}
	if broker != nil {
		if msg, err := json.Marshal(map[string]interface{}{
			"type":     "ai_proposal_created",
			"proposal": p,
		}); err == nil {
			broker.Broadcast(userID, string(msg))
		}
	}
	return p, nil
}

// --- Proposals Endpoints ---

func (h *AIHandler) ListProposals(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireExtUserID(w, r)
	if !ok {
		return
	}
	status := strings.TrimSpace(r.URL.Query().Get("status"))
	if status == "" {
		status = "pending"
	}
	resourceType := strings.TrimSpace(r.URL.Query().Get("resource_type"))
	targetID := strings.TrimSpace(r.URL.Query().Get("target_id"))

	proposals, err := h.Store.ListAIProposals(r.Context(), userID, status, resourceType, targetID)
	if err != nil {
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to list proposals")
		return
	}

	type batchGroup struct {
		BatchID      string           `json:"batch_id"`
		BatchTitle   string           `json:"batch_title"`
		ResourceType string           `json:"resource_type"`
		Count        int              `json:"count"`
		Items        []*db.AIProposal `json:"items"`
	}
	batchMap := make(map[string]*batchGroup)
	var batchOrder []string
	for _, p := range proposals {
		g, exists := batchMap[p.BatchID]
		if !exists {
			g = &batchGroup{BatchID: p.BatchID, BatchTitle: p.BatchTitle, ResourceType: p.ResourceType}
			batchMap[p.BatchID] = g
			batchOrder = append(batchOrder, p.BatchID)
		}
		g.Count++
		g.Items = append(g.Items, p)
	}
	batches := make([]*batchGroup, 0, len(batchOrder))
	for _, id := range batchOrder {
		batches = append(batches, batchMap[id])
	}

	writeExternalJSON(w, http.StatusOK, map[string]interface{}{
		"proposals": proposals,
		"batches":   batches,
	})
}

func (h *AIHandler) AcceptProposal(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireExtUserID(w, r)
	if !ok {
		return
	}
	id := chi.URLParam(r, "id")
	p, err := h.Store.GetAIProposal(r.Context(), id, userID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeExternalError(w, http.StatusNotFound, "Not Found", "Proposal not found")
			return
		}
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to load proposal")
		return
	}
	if p.Status != "pending" {
		writeExternalError(w, http.StatusConflict, "Conflict", "Proposal is already resolved")
		return
	}
	if err := h.applyProposal(r.Context(), userID, p); err != nil {
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to apply proposal: "+err.Error())
		return
	}
	if err := h.Store.ResolveAIProposal(r.Context(), id, userID, "accepted"); err != nil {
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to mark proposal accepted")
		return
	}
	h.broadcastProposalResolved(userID, p.ID, p.BatchID, "accepted")
	writeExternalJSON(w, http.StatusOK, map[string]interface{}{"status": "accepted", "id": id})
}

func (h *AIHandler) RejectProposal(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireExtUserID(w, r)
	if !ok {
		return
	}
	id := chi.URLParam(r, "id")
	if err := h.Store.ResolveAIProposal(r.Context(), id, userID, "rejected"); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeExternalError(w, http.StatusNotFound, "Not Found", "Pending proposal not found")
			return
		}
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to reject proposal")
		return
	}
	h.broadcastProposalResolved(userID, id, "", "rejected")
	writeExternalJSON(w, http.StatusOK, map[string]interface{}{"status": "rejected", "id": id})
}

func (h *AIHandler) AcceptBatch(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireExtUserID(w, r)
	if !ok {
		return
	}
	batchID := chi.URLParam(r, "batchID")
	items, err := h.Store.ListAIProposalsByBatch(r.Context(), userID, batchID, "pending")
	if err != nil {
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to load batch")
		return
	}
	applied := 0
	for _, p := range items {
		if err := h.applyProposal(r.Context(), userID, p); err != nil {
			writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed applying batch item: "+err.Error())
			return
		}
		if err := h.Store.ResolveAIProposal(r.Context(), p.ID, userID, "accepted"); err == nil {
			applied++
		}
	}
	h.broadcastProposalResolved(userID, "", batchID, "accepted")
	writeExternalJSON(w, http.StatusOK, map[string]interface{}{"status": "accepted", "batch_id": batchID, "applied": applied})
}

func (h *AIHandler) RejectBatch(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireExtUserID(w, r)
	if !ok {
		return
	}
	batchID := chi.URLParam(r, "batchID")
	items, err := h.Store.ListAIProposalsByBatch(r.Context(), userID, batchID, "pending")
	if err != nil {
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to load batch")
		return
	}
	rejected := 0
	for _, p := range items {
		if err := h.Store.ResolveAIProposal(r.Context(), p.ID, userID, "rejected"); err == nil {
			rejected++
		}
	}
	h.broadcastProposalResolved(userID, "", batchID, "rejected")
	writeExternalJSON(w, http.StatusOK, map[string]interface{}{"status": "rejected", "batch_id": batchID, "rejected": rejected})
}

func (h *AIHandler) broadcastProposalResolved(userID, id, batchID, status string) {
	if h.Broker == nil {
		return
	}
	if msg, err := json.Marshal(map[string]interface{}{
		"type":     "ai_proposal_resolved",
		"id":       id,
		"batch_id": batchID,
		"status":   status,
	}); err == nil {
		h.Broker.Broadcast(userID, string(msg))
	}
}

func (h *AIHandler) applyProposal(ctx context.Context, userID string, p *db.AIProposal) error {
	switch p.ResourceType {
	case "todo":
		return h.applyTodoProposal(ctx, userID, p)
	case "event":
		return h.applyEventProposal(ctx, userID, p)
	case "note":
		return h.applyNoteProposal(ctx, userID, p)
	default:
		return errors.New("unsupported proposal resource_type")
	}
}

func (h *AIHandler) applyTodoProposal(ctx context.Context, userID string, p *db.AIProposal) error {
	switch p.Action {
	case "create":
		var todo db.Todo
		if err := json.Unmarshal(p.Payload, &todo); err != nil {
			return err
		}
		if todo.ID == "" {
			todo.ID = uuid.New().String()
		}
		todo.UserID = userID
		now := time.Now().UTC()
		if todo.CreatedAt.IsZero() {
			todo.CreatedAt = now
		}
		todo.UpdatedAt = now
		if err := h.Store.CreateTodo(ctx, userID, &todo); err != nil {
			return err
		}
		if h.Broker != nil {
			if msg, err := json.Marshal(map[string]interface{}{"type": "todo_created", "todo": todo}); err == nil {
				h.Broker.Broadcast(userID, string(msg))
			}
		}
		return nil
	case "update":
		if p.TargetID == nil {
			return errors.New("missing target_id")
		}
		var todo db.Todo
		if err := json.Unmarshal(p.Payload, &todo); err != nil {
			return err
		}
		todo.ID = *p.TargetID
		todo.UserID = userID
		todo.UpdatedAt = time.Now().UTC()
		if err := h.Store.UpdateTodo(ctx, userID, &todo); err != nil {
			return err
		}
		if h.Broker != nil {
			if msg, err := json.Marshal(map[string]interface{}{"type": "todo_updated", "todo": todo}); err == nil {
				h.Broker.Broadcast(userID, string(msg))
			}
		}
		return nil
	case "delete":
		if p.TargetID == nil {
			return errors.New("missing target_id")
		}
		if err := h.Store.DeleteTodo(ctx, userID, *p.TargetID); err != nil {
			return err
		}
		if h.Broker != nil {
			if msg, err := json.Marshal(map[string]interface{}{"type": "todo_deleted", "id": *p.TargetID}); err == nil {
				h.Broker.Broadcast(userID, string(msg))
			}
		}
		return nil
	}
	return errors.New("unsupported todo action")
}

func (h *AIHandler) applyEventProposal(ctx context.Context, userID string, p *db.AIProposal) error {
	switch p.Action {
	case "create":
		var file db.File
		if err := json.Unmarshal(p.Payload, &file); err != nil {
			return err
		}
		if file.ID == "" {
			file.ID = uuid.New().String()
		}
		file.OwnerID = userID
		file.Type = db.FileTypeEvent
		now := time.Now().UTC()
		file.CreatedAt, file.UpdatedAt = now, now
		if err := h.Store.CreateFile(ctx, &file); err != nil {
			return err
		}
		if h.Broker != nil {
			if msg, err := json.Marshal(map[string]interface{}{"type": "file_created", "file_id": file.ID, "source": "external_api"}); err == nil {
				h.Broker.Broadcast(userID, string(msg))
			}
		}
		return nil
	case "update":
		if p.TargetID == nil {
			return errors.New("missing target_id")
		}
		var file db.File
		if err := json.Unmarshal(p.Payload, &file); err != nil {
			return err
		}
		file.ID = *p.TargetID
		file.UpdatedAt = time.Now().UTC()
		if err := h.Store.UpdateFile(ctx, &file); err != nil {
			return err
		}
		if h.Broker != nil {
			if msg, err := json.Marshal(map[string]interface{}{"type": "file_updated", "file_id": file.ID}); err == nil {
				h.Broker.Broadcast(userID, string(msg))
			}
		}
		return nil
	case "delete":
		if p.TargetID == nil {
			return errors.New("missing target_id")
		}
		if err := h.Store.DeleteFile(ctx, *p.TargetID); err != nil {
			return err
		}
		if h.Broker != nil {
			if msg, err := json.Marshal(map[string]interface{}{"type": "file_deleted", "file_id": *p.TargetID}); err == nil {
				h.Broker.Broadcast(userID, string(msg))
			}
		}
		return nil
	}
	return errors.New("unsupported event action")
}

func (h *AIHandler) applyNoteProposal(ctx context.Context, userID string, p *db.AIProposal) error {
	var spec struct {
		Title    string          `json:"title"`
		Content  string          `json:"content"`
		HasCont  bool            `json:"has_content"`
		Metadata json.RawMessage `json:"metadata"`
		PubMeta  json.RawMessage `json:"public_meta"`
		ParentID *string         `json:"parent_id"`
	}
	if err := json.Unmarshal(p.Payload, &spec); err != nil {
		return err
	}
	switch p.Action {
	case "create":
		now := time.Now().UTC()
		file := &db.File{
			ID: uuid.New().String(), OwnerID: userID, ParentID: spec.ParentID, Type: db.FileTypeNote,
			CreatedAt: now, UpdatedAt: now, Visibility: "private", PublicMeta: spec.PubMeta, Metadata: spec.Metadata, Version: 2,
		}
		if spec.HasCont {
			contentBytes := []byte(spec.Content)
			if h.BlobStore != nil {
				k := file.ID
				file.BlobPath = &k
				if err := h.BlobStore.Put(ctx, k, bytes.NewReader(contentBytes)); err != nil {
					return err
				}
			} else {
				file.Content = contentBytes
			}
			file.Size = int64(len(contentBytes))
		}
		if err := h.Store.CreateFile(ctx, file); err != nil {
			return err
		}
		if h.Broker != nil {
			if msg, err := json.Marshal(map[string]interface{}{"type": "file_created", "file_id": file.ID, "source": "external_api"}); err == nil {
				h.Broker.Broadcast(userID, string(msg))
			}
		}
		return nil
	case "update":
		if p.TargetID == nil {
			return errors.New("missing target_id")
		}
		file, err := h.Store.GetAccessibleFile(ctx, *p.TargetID, userID)
		if err != nil {
			return err
		}
		if len(spec.Metadata) > 0 {
			file.Metadata = spec.Metadata
			file.SecuredMeta = nil
		}
		if len(spec.PubMeta) > 0 {
			file.PublicMeta = spec.PubMeta
		}
		if spec.HasCont {
			contentBytes := []byte(spec.Content)
			if h.BlobStore != nil {
				k := file.ID
				if file.BlobPath != nil && *file.BlobPath != "" {
					k = *file.BlobPath
				} else {
					file.BlobPath = &k
				}
				if err := h.BlobStore.Put(ctx, k, bytes.NewReader(contentBytes)); err != nil {
					return err
				}
				file.Content = nil
			} else {
				file.Content = contentBytes
			}
			file.Size = int64(len(contentBytes))
			file.SnapshotSeqID = 0
			file.SnapshotIV = nil
			_ = h.Store.ResetFileCRDTState(ctx, file.ID, h.BlobStore != nil)
		}
		file.UpdatedAt = time.Now().UTC()
		if err := h.Store.UpdateFile(ctx, file); err != nil {
			return err
		}
		if h.Broker != nil {
			if msg, err := json.Marshal(map[string]interface{}{
				"type":            "file_updated",
				"file_id":         file.ID,
				"source":          "external_api",
				"content_updated": spec.HasCont,
			}); err == nil {
				h.Broker.Broadcast(userID, string(msg))
			}
		}
		return nil
	case "delete":
		if p.TargetID == nil {
			return errors.New("missing target_id")
		}
		if err := h.Store.DeleteFile(ctx, *p.TargetID); err != nil {
			return err
		}
		if h.Broker != nil {
			if msg, err := json.Marshal(map[string]interface{}{"type": "file_deleted", "file_id": *p.TargetID}); err == nil {
				h.Broker.Broadcast(userID, string(msg))
			}
		}
		return nil
	}
	return errors.New("unsupported note action")
}

// --- Reports Endpoints ---

func (h *AIHandler) CreateExternalReport(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireExtUserID(w, r)
	if !ok {
		return
	}
	tokenID, _ := r.Context().Value("api_token_id").(string)
	var req struct {
		ReportDate string          `json:"report_date"`
		Title      string          `json:"title"`
		Summary    string          `json:"summary"`
		Sections   json.RawMessage `json:"sections"`
		Metadata   json.RawMessage `json:"metadata"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeExternalError(w, http.StatusBadRequest, "Bad Request", "Invalid request body")
		return
	}
	title := strings.TrimSpace(req.Title)
	if title == "" {
		title = "Morgen-Bericht"
	}
	reportDate := strings.TrimSpace(req.ReportDate)
	if reportDate == "" {
		reportDate = time.Now().UTC().Format("2006-01-02")
	}
	rep := &db.AIReport{
		ID:         uuid.New().String(),
		UserID:     userID,
		TokenID:    tokenID,
		ReportDate: reportDate,
		Title:      title,
		Summary:    strings.TrimSpace(req.Summary),
		Sections:   req.Sections,
		Metadata:   req.Metadata,
		CreatedAt:  time.Now().UTC(),
	}
	if err := h.Store.CreateAIReport(r.Context(), rep); err != nil {
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to save report")
		return
	}
	if h.Broker != nil {
		if msg, err := json.Marshal(map[string]interface{}{"type": "ai_report_created", "report": rep}); err == nil {
			h.Broker.Broadcast(userID, string(msg))
		}
	}
	writeExternalJSON(w, http.StatusCreated, map[string]interface{}{"report": rep})
}

func (h *AIHandler) ListReports(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireExtUserID(w, r)
	if !ok {
		return
	}
	reports, err := h.Store.ListAIReports(r.Context(), userID, 20)
	if err != nil {
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to load reports")
		return
	}
	writeExternalJSON(w, http.StatusOK, map[string]interface{}{"reports": reports})
}

func (h *AIHandler) GetLatestReport(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireExtUserID(w, r)
	if !ok {
		return
	}
	reports, err := h.Store.ListAIReports(r.Context(), userID, 1)
	if err != nil {
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to load latest report")
		return
	}
	var latest *db.AIReport
	if len(reports) > 0 {
		latest = reports[0]
	}
	writeExternalJSON(w, http.StatusOK, map[string]interface{}{"report": latest})
}

func (h *AIHandler) DeleteReport(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireExtUserID(w, r)
	if !ok {
		return
	}
	if err := h.Store.DeleteAIReport(r.Context(), chi.URLParam(r, "id"), userID); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeExternalError(w, http.StatusNotFound, "Not Found", "Report not found")
			return
		}
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to delete report")
		return
	}
	writeExternalJSON(w, http.StatusOK, map[string]interface{}{"deleted": true})
}

// --- Workspace AI Keys Endpoints ---

func (h *AIHandler) ListWorkspaceKeys(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireExtUserID(w, r)
	if !ok {
		return
	}
	keys, err := h.Store.ListAIWorkspaceKeys(r.Context(), userID)
	if err != nil {
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to list workspace keys")
		return
	}
	writeExternalJSON(w, http.StatusOK, map[string]interface{}{"keys": keys})
}

// UpdateNoteAIAccess updates metadata.ai_access and access_keys["ai:<ws>"] without touching note content or user DEK.
func (h *AIHandler) UpdateNoteAIAccess(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireExtUserID(w, r)
	if !ok {
		return
	}
	fileID := chi.URLParam(r, "fileID")
	file, err := h.Store.GetAccessibleFile(r.Context(), fileID, userID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeExternalError(w, http.StatusNotFound, "Not Found", "Note not found")
			return
		}
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to load note")
		return
	}
	var req struct {
		AIAccess    string           `json:"ai_access"` // "inherit" | "allow" | "deny"
		KeySlot     string           `json:"key_slot"`  // e.g. "ai:Uni"
		WrappedDEK  *json.RawMessage `json:"wrapped_dek,omitempty"`
		RemoveAIKey bool             `json:"remove_ai_key"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeExternalError(w, http.StatusBadRequest, "Bad Request", "Invalid request body")
		return
	}
	metaMap := make(map[string]interface{})
	if len(file.Metadata) > 0 {
		_ = json.Unmarshal(file.Metadata, &metaMap)
	}
	if req.AIAccess == "inherit" || req.AIAccess == "allow" || req.AIAccess == "deny" {
		metaMap["ai_access"] = req.AIAccess
		file.Metadata, _ = json.Marshal(metaMap)
	}

	akMap := make(map[string]json.RawMessage)
	if len(file.AccessKeys) > 0 {
		_ = json.Unmarshal(file.AccessKeys, &akMap)
	}
	if req.RemoveAIKey || req.AIAccess == "deny" {
		for k := range akMap {
			if strings.HasPrefix(k, "ai:") {
				delete(akMap, k)
			}
		}
	}
	if req.KeySlot != "" && strings.HasPrefix(req.KeySlot, "ai:") && req.WrappedDEK != nil && !req.RemoveAIKey && req.AIAccess != "deny" {
		akMap[req.KeySlot] = *req.WrappedDEK
	}
	file.AccessKeys, _ = json.Marshal(akMap)
	file.UpdatedAt = time.Now().UTC()
	if err := h.Store.UpdateFile(r.Context(), file); err != nil {
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to update note AI access")
		return
	}
	writeExternalJSON(w, http.StatusOK, map[string]interface{}{"id": file.ID, "ai_access": metaMap["ai_access"]})
}

// UpdateFolderAIAccess updates metadata.ai_access ("inherit" | "allow" | "deny") on a folder.
func (h *AIHandler) UpdateFolderAIAccess(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireExtUserID(w, r)
	if !ok {
		return
	}
	folderID := chi.URLParam(r, "folderID")
	file, err := h.Store.GetAccessibleFile(r.Context(), folderID, userID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeExternalError(w, http.StatusNotFound, "Not Found", "Folder not found")
			return
		}
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to load folder")
		return
	}
	var req struct {
		AIAccess string `json:"ai_access"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || (req.AIAccess != "inherit" && req.AIAccess != "allow" && req.AIAccess != "deny") {
		writeExternalError(w, http.StatusBadRequest, "Bad Request", "ai_access must be inherit, allow, or deny")
		return
	}
	metaMap := make(map[string]interface{})
	if len(file.Metadata) > 0 {
		_ = json.Unmarshal(file.Metadata, &metaMap)
	}
	metaMap["ai_access"] = req.AIAccess
	file.Metadata, _ = json.Marshal(metaMap)
	file.UpdatedAt = time.Now().UTC()
	if err := h.Store.UpdateFile(r.Context(), file); err != nil {
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to update folder AI access")
		return
	}
	writeExternalJSON(w, http.StatusOK, map[string]interface{}{"id": file.ID, "ai_access": req.AIAccess})
}

func (h *AIHandler) UpsertWorkspaceKey(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireExtUserID(w, r)
	if !ok {
		return
	}
	workspace := normSafeName(chi.URLParam(r, "workspace"))
	var req struct {
		WrappedWAK string `json:"wrapped_wak"`
		KeyVersion int    `json:"key_version"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.WrappedWAK) == "" {
		writeExternalError(w, http.StatusBadRequest, "Bad Request", "wrapped_wak is required")
		return
	}
	if req.KeyVersion <= 0 {
		req.KeyVersion = 1
	}
	k := &db.AIWorkspaceKey{
		UserID:     userID,
		Workspace:  workspace,
		WrappedWAK: req.WrappedWAK,
		KeyVersion: req.KeyVersion,
	}
	if err := h.Store.UpsertAIWorkspaceKey(r.Context(), k); err != nil {
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to save workspace AI key")
		return
	}
	writeExternalJSON(w, http.StatusOK, map[string]interface{}{"key": k})
}

func (h *AIHandler) DeleteWorkspaceKey(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireExtUserID(w, r)
	if !ok {
		return
	}
	workspace := normSafeName(chi.URLParam(r, "workspace"))
	if err := h.Store.DeleteAIWorkspaceKey(r.Context(), userID, workspace); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeExternalError(w, http.StatusNotFound, "Not Found", "Workspace key not found")
			return
		}
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to delete workspace key")
		return
	}
	writeExternalJSON(w, http.StatusOK, map[string]interface{}{"deleted": true})
}

func (h *AIHandler) BindTokenWorkspaceKeys(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireExtUserID(w, r)
	if !ok {
		return
	}
	tokenID := chi.URLParam(r, "tokenID")
	var req struct {
		Keys []struct {
			Workspace  string `json:"workspace"`
			WrappedWAK string `json:"wrapped_wak"`
		} `json:"keys"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeExternalError(w, http.StatusBadRequest, "Bad Request", "Invalid request body")
		return
	}
	if err := h.Store.DeleteAITokenWorkspaceKeysByToken(r.Context(), tokenID, userID); err != nil {
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to reset token keys")
		return
	}
	for _, item := range req.Keys {
		if strings.TrimSpace(item.WrappedWAK) == "" {
			continue
		}
		_ = h.Store.UpsertAITokenWorkspaceKey(r.Context(), &db.AITokenWorkspaceKey{
			TokenID:    tokenID,
			UserID:     userID,
			Workspace:  normSafeName(item.Workspace),
			WrappedWAK: item.WrappedWAK,
		})
	}
	writeExternalJSON(w, http.StatusOK, map[string]interface{}{"bound": len(req.Keys)})
}

func (h *AIHandler) GetExternalAIKeys(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireExtUserID(w, r)
	if !ok {
		return
	}
	tokenID, _ := r.Context().Value("api_token_id").(string)
	if tokenID == "" {
		writeExternalJSON(w, http.StatusOK, map[string]interface{}{"keys": []interface{}{}})
		return
	}
	keys, err := h.Store.ListAITokenWorkspaceKeys(r.Context(), tokenID, userID)
	if err != nil {
		writeExternalError(w, http.StatusInternalServerError, "Internal Server Error", "Failed to list token AI keys")
		return
	}
	writeExternalJSON(w, http.StatusOK, map[string]interface{}{"keys": keys})
}
