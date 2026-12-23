package beanfun

import (
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strings"
)

const maxRedirects = 10

var gamaniaDomains = []string{"beanfun.com", "gamania.com"}

var plainHostRE = regexp.MustCompile(`^[A-Za-z0-9.-]+$`)

func isGamaniaURL(u *url.URL) bool {
	if u.Scheme != "https" || !plainHostRE.MatchString(u.Hostname()) {
		return false
	}
	host := strings.ToLower(u.Hostname())
	for _, domain := range gamaniaDomains {
		if host == domain || strings.HasSuffix(host, "."+domain) {
			return true
		}
	}
	return false
}

func isSameOrigin(a, b *url.URL) bool {
	return a.Scheme == b.Scheme && a.Host == b.Host
}

func (e Endpoints) checkRedirect(req *http.Request, via []*http.Request) error {
	if len(via) >= maxRedirects {
		return errors.New("too many redirects")
	}
	if isGamaniaURL(req.URL) || isSameOrigin(req.URL, e.LoginBase) || isSameOrigin(req.URL, e.PortalBase) {
		return nil
	}
	return fmt.Errorf("redirect outside Gamania refused: %s://%s", req.URL.Scheme, req.URL.Host)
}
