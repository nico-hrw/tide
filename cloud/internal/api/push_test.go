package api

import (
	"testing"

	"github.com/nicoh/tide/internal/mail"
)

type recordingPush struct {
	userID string
	data   map[string]string
	calls  int
}

func (r *recordingPush) Notify(userID string, data map[string]string) {
	r.userID = userID
	r.data = data
	r.calls++
}

func TestPublishNotificationForwardsToPush(t *testing.T) {
	rec := &recordingPush{}
	h := NewActivitiesHandler(nil).WithPush(rec)
	h.PublishNotification("user-1", mail.Notification{Title: "Neue Mail", Body: "Betreff", Source: "mail", Link: "mail", Tag: "mail:1"})

	if rec.calls != 1 || rec.userID != "user-1" {
		t.Fatalf("expected one push for user-1, got %d for %q", rec.calls, rec.userID)
	}
	if rec.data["title"] != "Neue Mail" || rec.data["body"] != "Betreff" || rec.data["tag"] != "mail:1" || rec.data["type"] != "notification" {
		t.Errorf("unexpected push data: %v", rec.data)
	}
}

func TestPublishNotificationWithoutPushIsNoop(t *testing.T) {
	h := NewActivitiesHandler(nil)
	h.PublishNotification("user-1", mail.Notification{Title: "x"}) // must not panic
}

func TestValidPushToken(t *testing.T) {
	if validPushToken("short") {
		t.Error("short token accepted")
	}
	if validPushToken("has space in the token value") {
		t.Error("token with whitespace accepted")
	}
	if !validPushToken("abcdefghij:APA91bH_example-token") {
		t.Error("valid token rejected")
	}
}
