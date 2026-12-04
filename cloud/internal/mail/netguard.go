package mail

import (
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"strings"
	"syscall"
)

// The mail plugin dials servers chosen by users, so it must not become a way to reach the server's own network.
// Hosts are resolved and every address is checked before and during the connection (also against DNS rebinding).
// Self-hosters who really want a mailbox on a private address can set MAIL_ALLOW_PRIVATE_HOSTS=true.

var (
	// ErrBlockedHost is returned for hosts that resolve to loopback, private, link-local or similar addresses.
	ErrBlockedHost = errors.New("Dieser Server ist aus Sicherheitsgründen nicht erlaubt")
	// ErrBadPort is returned for ports other than the IMAP ones.
	ErrBadPort = errors.New("Es sind nur die Ports 143 (STARTTLS) und 993 (SSL/TLS) erlaubt")
	// ErrUnreachable hides the technical dial error from the client (it would reveal what is listening where).
	ErrUnreachable = errors.New("Server nicht erreichbar oder Verbindung abgelehnt")
)

func allowPrivateHosts() bool {
	return strings.EqualFold(os.Getenv("MAIL_ALLOW_PRIVATE_HOSTS"), "true")
}

var blockedNets = mustCIDRs(
	"0.0.0.0/8", "100.64.0.0/10", "192.0.0.0/24", "192.0.2.0/24", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "240.0.0.0/4",
	// IPv6 forms that can carry or tunnel an IPv4 address (NAT64, 6to4, Teredo, IPv4-compatible) and site-local.
	"64:ff9b::/96", "64:ff9b:1::/48", "2002::/16", "2001::/32", "::/96", "fec0::/10", "100::/64", "2001:db8::/32",
)

func mustCIDRs(list ...string) []*net.IPNet {
	out := make([]*net.IPNet, 0, len(list))
	for _, c := range list {
		_, n, err := net.ParseCIDR(c)
		if err != nil {
			panic(err)
		}
		out = append(out, n)
	}
	return out
}

// isBlockedIP reports whether ip must not be dialed.
func isBlockedIP(ip net.IP) bool {
	if ip4 := ip.To4(); ip4 != nil {
		ip = ip4
	}
	if ip.IsLoopback() || ip.IsPrivate() || ip.IsUnspecified() || ip.IsMulticast() ||
		ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() {
		return true
	}
	for _, n := range blockedNets {
		if n.Contains(ip) {
			return true
		}
	}
	return false
}

func portAllowed(port int) bool { return port == 143 || port == 993 || allowPrivateHosts() }

// validateTarget checks the host and port before dialing.
func validateTarget(ctx context.Context, host string, port int) error {
	host = strings.TrimSpace(host)
	if host == "" || strings.ContainsAny(host, "/\\ @") {
		return ErrBlockedHost
	}
	if !portAllowed(port) {
		return ErrBadPort
	}
	if allowPrivateHosts() {
		return nil
	}
	if ip := net.ParseIP(host); ip != nil {
		if isBlockedIP(ip) {
			return ErrBlockedHost
		}
		return nil
	}
	addrs, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil || len(addrs) == 0 {
		return ErrUnreachable
	}
	for _, a := range addrs {
		if isBlockedIP(a.IP) {
			return ErrBlockedHost
		}
	}
	return nil
}

// guardControl runs for every connection attempt of the dialer and re-checks the address that is really dialed.
func guardControl(network, address string, _ syscall.RawConn) error {
	if allowPrivateHosts() {
		return nil
	}
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return ErrBlockedHost
	}
	if ip := net.ParseIP(host); ip == nil || isBlockedIP(ip) {
		return fmt.Errorf("%w", ErrBlockedHost)
	}
	return nil
}

// PublicError turns a connection error into text that is safe to show: protocol answers of the mail server
// (wrong password, app password needed) are passed on, network details are not.
func PublicError(err error) string {
	switch {
	case err == nil:
		return ""
	case errors.Is(err, ErrBlockedHost):
		return ErrBlockedHost.Error()
	case errors.Is(err, ErrBadPort):
		return ErrBadPort.Error()
	case errors.Is(err, ErrUnreachable):
		return ErrUnreachable.Error()
	}
	msg := err.Error()
	if strings.HasPrefix(msg, "imap login failed") || strings.HasPrefix(msg, "select ") {
		return msg
	}
	return "Verbindung fehlgeschlagen"
}
