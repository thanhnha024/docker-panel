package server

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"net/http"
	"net/url"
)

const tokenHeader = "X-Panel-Token"

func NewToken() (string, error) {
	buf := make([]byte, 24)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

func allowedHosts(port string) map[string]bool {
	return map[string]bool{"127.0.0.1:" + port: true, "localhost:" + port: true}
}

func isSafeMethod(method string) bool {
	return method == http.MethodGet || method == http.MethodHead
}

// --- Middleware ---

func Guard(port, token string, next http.Handler) http.Handler {
	hosts := allowedHosts(port)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !hosts[r.Host] {
			writeError(w, http.StatusForbidden, "host not allowed")
			return
		}
		if !isSafeMethod(r.Method) && !validToken(r.Header.Get(tokenHeader), token) {
			writeError(w, http.StatusForbidden, "missing or invalid panel token")
			return
		}
		if origin := r.Header.Get("Origin"); origin != "" && !originAllowed(origin, hosts) {
			writeError(w, http.StatusForbidden, "origin not allowed")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func validToken(given, expected string) bool {
	return given != "" && subtle.ConstantTimeCompare([]byte(given), []byte(expected)) == 1
}

func originAllowed(origin string, hosts map[string]bool) bool {
	parsed, err := url.Parse(origin)
	return err == nil && hosts[parsed.Host]
}
