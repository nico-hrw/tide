package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/nicoh/tide/internal/db"
	"github.com/nicoh/tide/internal/mail"
	"github.com/nicoh/tide/internal/store"
)

// MailNoteWriter creates the note entries of the mail rule action "in einem Notizordner ablegen". It stores
// an unencrypted note (like notes created through the external API) so the server can write it without the
// user's keys. Implements mail.NoteWriter.
type MailNoteWriter struct {
	Store  *store.SQLiteStore
	Blobs  store.BlobStore
	Broker *Broker
}

func NewMailNoteWriter(s *store.SQLiteStore, b store.BlobStore, broker *Broker) *MailNoteWriter {
	return &MailNoteWriter{Store: s, Blobs: b, Broker: broker}
}

// ValidateNoteFolder checks that folderID is a usable, writable notes folder of the user.
func ValidateNoteFolder(ctx context.Context, s *store.SQLiteStore, userID, folderID string) error {
	f, err := s.GetAccessibleFile(ctx, strings.TrimSpace(folderID), userID)
	if err != nil {
		return errors.New("folder not found")
	}
	if f.Type != db.FileTypeFolder || isGroupFolder(f) || isSoftDeleted(f) {
		return errors.New("not a notes folder")
	}
	if !store.CanWrite(f.Permission) {
		return errors.New("folder is read-only")
	}
	return nil
}

func (w *MailNoteWriter) CreateMailNote(ctx context.Context, userID string, n mail.MailNote) (string, error) {
	if err := ValidateNoteFolder(ctx, w.Store, userID, n.FolderID); err != nil {
		return "", err
	}
	title := strings.TrimSpace(n.Title)
	if title == "" {
		title = "(Kein Betreff)"
	}
	safe := normSafeName(n.Safe)
	meta := map[string]interface{}{
		"title": title, "unencrypted": true, "author": "mail", "safe": safe, "icon": "✉️", "readonly": true,
		"mail": map[string]string{"message_id": n.MessageID, "account_id": n.AccountID},
	}
	metaBytes, _ := json.Marshal(meta)
	folderID := strings.TrimSpace(n.FolderID)
	now := time.Now().UTC()
	file := &db.File{
		ID: uuid.New().String(), OwnerID: userID, ParentID: &folderID, Type: db.FileTypeNote,
		CreatedAt: now, UpdatedAt: now, Visibility: "private", Metadata: metaBytes, PublicMeta: metaBytes, Version: 2,
	}
	content := []byte(n.Content)
	if w.Blobs != nil {
		key := file.ID
		if err := w.Blobs.Put(ctx, key, bytes.NewReader(content)); err != nil {
			return "", fmt.Errorf("store note content: %w", err)
		}
		file.BlobPath = &key
	} else {
		file.Content = content
	}
	file.Size = int64(len(content))
	if err := w.Store.CreateFile(ctx, file); err != nil {
		return "", err
	}
	if w.Broker != nil {
		if b, err := json.Marshal(map[string]interface{}{"type": "file_created", "file_id": file.ID, "source": "mail"}); err == nil {
			w.Broker.Broadcast(userID, string(b))
		}
	}
	return file.ID, nil
}
