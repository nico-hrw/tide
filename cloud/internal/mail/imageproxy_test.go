package mail

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestFetchImage(t *testing.T) {
	pixel := []byte("GIF89a\x01\x00\x01\x00")
	mux := http.NewServeMux()
	mux.HandleFunc("/ok.gif", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/gif")
		_, _ = w.Write(pixel)
	})
	mux.HandleFunc("/page.html", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		_, _ = w.Write([]byte("<script>x</script>"))
	})
	mux.HandleFunc("/vector.svg", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/svg+xml")
		_, _ = w.Write([]byte("<svg/>"))
	})
	mux.HandleFunc("/huge.png", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write([]byte(strings.Repeat("x", maxProxiedImageBytes+10)))
	})
	mux.HandleFunc("/gone.png", func(w http.ResponseWriter, r *http.Request) { http.NotFound(w, r) })
	mux.HandleFunc("/redirect", func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, "/ok.gif", http.StatusFound) })
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	ctx := context.Background()

	// The test server is on loopback, so the guard must refuse it by default.
	t.Setenv("MAIL_ALLOW_PRIVATE_HOSTS", "")
	if _, _, err := FetchImage(ctx, srv.URL+"/ok.gif"); !errors.Is(err, ErrBlockedHost) && !errors.Is(err, ErrBadPort) {
		t.Fatalf("loopback image must be refused, got %v", err)
	}
	for _, bad := range []string{"javascript:alert(1)", "file:///etc/passwd", "ftp://x/y.png", "http://user:pw@8.8.8.8/a.png", "http://169.254.169.254/latest/meta-data", "http://[::1]/a.png", ""} {
		if _, _, err := FetchImage(ctx, bad); err == nil {
			t.Errorf("%q must be refused", bad)
		}
	}

	t.Setenv("MAIL_ALLOW_PRIVATE_HOSTS", "true")
	ct, data, err := FetchImage(ctx, srv.URL+"/ok.gif")
	if err != nil || ct != "image/gif" || string(data) != string(pixel) {
		t.Fatalf("valid image: %q %q %v", ct, data, err)
	}
	if ct, _, err := FetchImage(ctx, srv.URL+"/redirect"); err != nil || ct != "image/gif" {
		t.Errorf("redirects to an image are followed: %q %v", ct, err)
	}
	for name, path := range map[string]string{"html": "/page.html", "svg": "/vector.svg", "huge": "/huge.png", "404": "/gone.png"} {
		if _, _, err := FetchImage(ctx, srv.URL+path); !errors.Is(err, ErrNotAnImage) {
			t.Errorf("%s must not be proxied: %v", name, err)
		}
	}
}
