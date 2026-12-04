package mail

import (
	"context"
	"errors"
	"net"
	"testing"
)

func TestIsBlockedIP(t *testing.T) {
	blocked := []string{"127.0.0.1", "::1", "10.0.0.5", "172.16.3.4", "192.168.1.10", "169.254.169.254", "0.0.0.0", "100.64.1.1",
		"224.0.0.1", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "::ffff:10.1.2.3", "198.18.0.1", "255.255.255.255",
		"64:ff9b::a00:1", "64:ff9b::7f00:1", "2002:7f00:1::1", "2002:a9fe:a9fe::1", "2001:0:4136:e378:8000:63bf:3fff:fdd2", "::7f00:1", "fec0::1"}
	for _, s := range blocked {
		if !isBlockedIP(net.ParseIP(s)) {
			t.Errorf("%s must be blocked", s)
		}
	}
	for _, s := range []string{"8.8.8.8", "93.184.216.34", "2606:4700:4700::1111"} {
		if isBlockedIP(net.ParseIP(s)) {
			t.Errorf("%s must be allowed", s)
		}
	}
}

func TestValidateTarget(t *testing.T) {
	ctx := context.Background()
	t.Setenv("MAIL_ALLOW_PRIVATE_HOSTS", "")
	if err := validateTarget(ctx, "127.0.0.1", 993); !errors.Is(err, ErrBlockedHost) {
		t.Errorf("loopback: %v", err)
	}
	if err := validateTarget(ctx, "169.254.169.254", 143); !errors.Is(err, ErrBlockedHost) {
		t.Errorf("metadata address: %v", err)
	}
	if err := validateTarget(ctx, "8.8.8.8", 6379); !errors.Is(err, ErrBadPort) {
		t.Errorf("odd port: %v", err)
	}
	if err := validateTarget(ctx, "8.8.8.8", 993); err != nil {
		t.Errorf("public IP on 993: %v", err)
	}
	for _, h := range []string{"", "a/b", "user@host", "host name"} {
		if err := validateTarget(ctx, h, 993); !errors.Is(err, ErrBlockedHost) {
			t.Errorf("host %q must be refused: %v", h, err)
		}
	}
	t.Setenv("MAIL_ALLOW_PRIVATE_HOSTS", "true")
	if err := validateTarget(ctx, "127.0.0.1", 1143); err != nil {
		t.Errorf("override must allow private hosts and ports: %v", err)
	}
}

func TestPublicError(t *testing.T) {
	if got := PublicError(errors.New("dial tcp 10.0.0.1:22: connect: connection refused")); got != "Verbindung fehlgeschlagen" {
		t.Errorf("network details leaked: %q", got)
	}
	login := errors.New("imap login failed: NO [ALERT] Application-specific password required")
	if got := PublicError(login); got != login.Error() {
		t.Errorf("server answers should pass through: %q", got)
	}
	if PublicError(ErrBlockedHost) != ErrBlockedHost.Error() || PublicError(nil) != "" {
		t.Error("sentinel errors")
	}
}
