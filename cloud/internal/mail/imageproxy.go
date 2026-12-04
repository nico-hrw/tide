package mail

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// Remote images of a mail are fetched by the server on the user's behalf (only after the user opted in). The
// sender sees the server's address instead of the reader's, and the app's strict Content-Security-Policy can
// stay as it is because the browser only ever loads images from Tide itself.

const (
	maxProxiedImageBytes = 5 << 20
	imageFetchTimeout    = 10 * time.Second
	maxImageRedirects    = 3
)

// ErrNotAnImage is returned when the URL does not deliver a (safe) image.
var ErrNotAnImage = errors.New("not an image")

// validateImageURL accepts only http(s) URLs to public hosts on the usual web ports.
func validateImageURL(ctx context.Context, raw string) (*url.URL, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" || u.User != nil || len(raw) > 2000 {
		return nil, ErrNotAnImage
	}
	port := u.Port()
	if port != "" && port != "80" && port != "443" && !allowPrivateHosts() {
		return nil, ErrBadPort
	}
	if allowPrivateHosts() {
		return u, nil
	}
	if ip := net.ParseIP(u.Hostname()); ip != nil {
		if isBlockedIP(ip) {
			return nil, ErrBlockedHost
		}
		return u, nil
	}
	addrs, err := net.DefaultResolver.LookupIPAddr(ctx, u.Hostname())
	if err != nil || len(addrs) == 0 {
		return nil, ErrUnreachable
	}
	for _, a := range addrs {
		if isBlockedIP(a.IP) {
			return nil, ErrBlockedHost
		}
	}
	return u, nil
}

// safeImageTypes are the formats served through the proxy. SVG is left out on purpose (it can carry script).
var safeImageTypes = map[string]bool{
	"image/png": true, "image/jpeg": true, "image/jpg": true, "image/gif": true, "image/webp": true, "image/avif": true, "image/bmp": true,
	"image/x-icon": true, "image/vnd.microsoft.icon": true,
}

// FetchImage downloads one image. The connection is checked at dial time too, so a redirect or DNS answer
// cannot lead to an internal address.
func FetchImage(ctx context.Context, raw string) (contentType string, data []byte, err error) {
	u, err := validateImageURL(ctx, raw)
	if err != nil {
		return "", nil, err
	}
	tctx, cancel := context.WithTimeout(ctx, imageFetchTimeout)
	defer cancel()

	client := &http.Client{
		Transport: &http.Transport{
			DialContext:           (&net.Dialer{Timeout: 5 * time.Second, Control: guardControl}).DialContext,
			TLSHandshakeTimeout:   5 * time.Second,
			ResponseHeaderTimeout: 7 * time.Second,
			DisableKeepAlives:     true,
			Proxy:                 nil,
		},
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) > maxImageRedirects {
				return fmt.Errorf("too many redirects")
			}
			_, err := validateImageURL(req.Context(), req.URL.String())
			return err
		},
	}
	req, err := http.NewRequestWithContext(tctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return "", nil, ErrNotAnImage
	}
	req.Header.Set("Accept", "image/*")
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; TideImageProxy)")
	resp, err := client.Do(req)
	if err != nil {
		if errors.Is(err, ErrBlockedHost) || errors.Is(err, ErrBadPort) {
			return "", nil, ErrBlockedHost
		}
		return "", nil, ErrUnreachable
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", nil, ErrNotAnImage
	}
	ct := strings.ToLower(strings.TrimSpace(strings.SplitN(resp.Header.Get("Content-Type"), ";", 2)[0]))
	if !safeImageTypes[ct] {
		return "", nil, ErrNotAnImage
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxProxiedImageBytes+1))
	if err != nil || len(body) > maxProxiedImageBytes {
		return "", nil, ErrNotAnImage
	}
	return ct, body, nil
}
