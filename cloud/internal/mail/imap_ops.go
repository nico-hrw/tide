package mail

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
	"github.com/nicoh/tide/internal/store"
)

// FolderInfo describes a mailbox folder on the server. Special is "inbox", "junk", "trash", "sent", "drafts",
// "archive" or "" for ordinary folders.
type FolderInfo struct {
	Name    string `json:"name"`
	Special string `json:"special,omitempty"`
}

var (
	junkNames  = []string{"junk", "spam", "junk e-mail", "junk email", "junk-e-mail", "spamverdacht", "unerwünscht", "bulk mail"}
	trashNames = []string{"trash", "deleted items", "deleted messages", "gelöschte elemente", "gelöschte objekte", "papierkorb", "gelöscht", "bin"}
	sentNames  = []string{"sent", "sent items", "sent messages", "gesendet", "gesendete elemente", "gesendete objekte"}
	draftNames = []string{"drafts", "entwürfe", "draft"}
	archNames  = []string{"archive", "archiv", "archives"}
)

func hasName(names []string, folder string) bool {
	last := strings.ToLower(folder)
	if i := strings.LastIndexAny(last, "/."); i >= 0 {
		last = last[i+1:]
	}
	for _, n := range names {
		if last == n {
			return true
		}
	}
	return false
}

func classifyFolder(d *imap.ListData) string {
	for _, a := range d.Attrs {
		switch a {
		case imap.MailboxAttrJunk:
			return "junk"
		case imap.MailboxAttrTrash:
			return "trash"
		case imap.MailboxAttrSent:
			return "sent"
		case imap.MailboxAttrDrafts:
			return "drafts"
		case imap.MailboxAttrArchive:
			return "archive"
		}
	}
	switch {
	case strings.EqualFold(d.Mailbox, "INBOX"):
		return "inbox"
	case hasName(junkNames, d.Mailbox):
		return "junk"
	case hasName(trashNames, d.Mailbox):
		return "trash"
	case hasName(sentNames, d.Mailbox):
		return "sent"
	case hasName(draftNames, d.Mailbox):
		return "drafts"
	case hasName(archNames, d.Mailbox):
		return "archive"
	}
	return ""
}

func listFolders(c *imapclient.Client) ([]FolderInfo, error) {
	data, err := c.List("", "*", nil).Collect()
	if err != nil {
		return nil, err
	}
	out := make([]FolderInfo, 0, len(data))
	for _, d := range data {
		noselect := false
		for _, a := range d.Attrs {
			if a == imap.MailboxAttrNoSelect {
				noselect = true
			}
		}
		if noselect {
			continue
		}
		out = append(out, FolderInfo{Name: d.Mailbox, Special: classifyFolder(d)})
	}
	return out, nil
}

func findSpecial(folders []FolderInfo, kind string) (string, bool) {
	for _, f := range folders {
		if f.Special == kind {
			return f.Name, true
		}
	}
	return "", false
}

// clientActions runs rule actions on an open connection (the selected folder is INBOX during a sync).
type clientActions struct {
	client  *imapclient.Client
	folders []FolderInfo
	loaded  bool
}

// ImapActions is what rules need from a mail server; tests replace it.
type ImapActions interface {
	Move(uid uint32, dest string) error
	SetFlags(uid uint32, read, star *bool) error
	// ResolveFolder returns the server's folder of a kind ("junk", "trash").
	ResolveFolder(kind string) (string, error)
}

func (c *clientActions) Move(uid uint32, dest string) error {
	var set imap.UIDSet
	set.AddNum(imap.UID(uid))
	_, err := c.client.Move(set, dest).Wait()
	return err
}

func (c *clientActions) SetFlags(uid uint32, read, star *bool) error {
	var set imap.UIDSet
	set.AddNum(imap.UID(uid))
	apply := func(flag imap.Flag, on *bool) error {
		if on == nil {
			return nil
		}
		op := imap.StoreFlagsDel
		if *on {
			op = imap.StoreFlagsAdd
		}
		return c.client.Store(set, &imap.StoreFlags{Op: op, Silent: true, Flags: []imap.Flag{flag}}, nil).Close()
	}
	if err := apply(imap.FlagSeen, read); err != nil {
		return err
	}
	return apply(imap.FlagFlagged, star)
}

func (c *clientActions) ResolveFolder(kind string) (string, error) {
	if !c.loaded {
		f, err := listFolders(c.client)
		if err != nil {
			return "", err
		}
		c.folders, c.loaded = f, true
	}
	if name, ok := findSpecial(c.folders, kind); ok {
		return name, nil
	}
	return "", fmt.Errorf("no %s folder on the server", kind)
}

// withClient opens a short-lived connection for one operation.
func withClient(ctx context.Context, masterKey []byte, acc *store.MailAccount, fn func(*imapclient.Client) error) error {
	password, err := DecryptSecret(masterKey, acc.EncryptedPassword)
	if err != nil {
		return err
	}
	tctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	client, err := dialIMAP(tctx, ConnectionConfig{
		Host: acc.IMAPHost, Port: acc.IMAPPort, UseTLS: acc.IMAPTls, Username: acc.IMAPUsername, Password: password,
	})
	if err != nil {
		return err
	}
	defer client.Close()
	if err := fn(client); err != nil {
		return err
	}
	_ = client.Logout().Wait()
	return nil
}

// ListFolders returns the folders of a mailbox as the server reports them.
func ListFolders(ctx context.Context, masterKey []byte, acc *store.MailAccount) ([]FolderInfo, error) {
	var out []FolderInfo
	err := withClient(ctx, masterKey, acc, func(c *imapclient.Client) error {
		var err error
		out, err = listFolders(c)
		return err
	})
	return out, err
}

// ValidFolderName reports whether a user-typed folder name is acceptable.
func ValidFolderName(name string) bool {
	name = strings.TrimSpace(name)
	if name == "" || len(name) > 200 || strings.ContainsAny(name, "\x00\r\n*%\\") {
		return false
	}
	return !strings.EqualFold(name, "INBOX") && !strings.HasPrefix(name, "@")
}

// CreateFolder creates a folder on the server.
func CreateFolder(ctx context.Context, masterKey []byte, acc *store.MailAccount, name string) error {
	name = strings.TrimSpace(name)
	if !ValidFolderName(name) {
		return invalid("the folder name is not valid")
	}
	return withClient(ctx, masterKey, acc, func(c *imapclient.Client) error {
		return c.Create(name, nil).Wait()
	})
}

// MoveMessage moves one message to another folder on the server. dest may be SpamFolder.
func MoveMessage(ctx context.Context, masterKey []byte, acc *store.MailAccount, folder string, uid uint32, dest string) error {
	return withClient(ctx, masterKey, acc, func(c *imapclient.Client) error {
		if dest == SpamFolder {
			folders, err := listFolders(c)
			if err != nil {
				return err
			}
			name, ok := findSpecial(folders, "junk")
			if !ok {
				return fmt.Errorf("no junk folder on the server")
			}
			dest = name
		}
		if _, err := c.Select(folder, nil).Wait(); err != nil {
			return err
		}
		return (&clientActions{client: c}).Move(uid, dest)
	})
}

// DeleteMessage deletes a message on the server: it goes to the trash folder; a message that already is in the
// trash (or a server without trash) is removed for good. It reports whether the removal was permanent.
func DeleteMessage(ctx context.Context, masterKey []byte, acc *store.MailAccount, folder string, uid uint32) (bool, error) {
	permanent := false
	err := withClient(ctx, masterKey, acc, func(c *imapclient.Client) error {
		folders, err := listFolders(c)
		if err != nil {
			return err
		}
		trash, hasTrash := findSpecial(folders, "trash")
		if _, err := c.Select(folder, nil).Wait(); err != nil {
			return err
		}
		var set imap.UIDSet
		set.AddNum(imap.UID(uid))
		if hasTrash && !strings.EqualFold(folder, trash) {
			return (&clientActions{client: c}).Move(uid, trash)
		}
		permanent = true
		if err := c.Store(set, &imap.StoreFlags{Op: imap.StoreFlagsAdd, Silent: true, Flags: []imap.Flag{imap.FlagDeleted}}, nil).Close(); err != nil {
			return err
		}
		if c.Caps().Has(imap.CapUIDPlus) {
			return c.UIDExpunge(set).Close()
		}
		return c.Expunge().Close()
	})
	return permanent, err
}
