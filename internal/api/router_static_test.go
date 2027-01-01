package api

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"infolinks-backend/internal/config"
)

func testStaticRouter(t *testing.T) http.Handler {
	t.Helper()
	t.Chdir("../..")
	cfg := config.Config{
		AppEnv:    "test",
		JWTSecret: "test-secret",
	}
	return NewRouter(cfg, slog.New(slog.NewTextHandler(io.Discard, nil)), testHandler(t), nil)
}

func TestStaticHandler_probePathsReturn404(t *testing.T) {
	handler := testStaticRouter(t)

	for _, path := range []string{
		"/inputs.php",
		"/wp-admin/includes/index.php",
		"/wp-theme.php",
		"/assets/missing-file.js",
		"/assets/missing-dir/file.js",
	} {
		t.Run(path, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, path, nil)
			rr := httptest.NewRecorder()
			handler.ServeHTTP(rr, req)
			if rr.Code != http.StatusNotFound {
				t.Fatalf("status: got %d want %d", rr.Code, http.StatusNotFound)
			}
		})
	}
}

func TestStaticHandler_spaPathsReturn200(t *testing.T) {
	handler := testStaticRouter(t)

	for _, path := range []string{
		"/",
		"/feedback",
		"/about",
		"/report-submit",
		"/tips",
		"/checklists",
		"/extra",
		"/community",
		"/companies",
		"/favorites",
		"/licence-info",
		"/admin-gate",
		"/admin",
	} {
		t.Run(path, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, path, nil)
			rr := httptest.NewRecorder()
			handler.ServeHTTP(rr, req)
			if rr.Code != http.StatusOK {
				t.Fatalf("status: got %d want %d", rr.Code, http.StatusOK)
			}
			if !strings.Contains(rr.Body.String(), "<html") {
				t.Fatalf("expected index.html body for SPA path %q", path)
			}
			if cc := rr.Header().Get("Cache-Control"); cc != cacheControlHTML {
				t.Fatalf("Cache-Control: got %q want %q", cc, cacheControlHTML)
			}
		})
	}
}

func TestStaticCacheControl(t *testing.T) {
	tests := []struct {
		path string
		html bool
		want string
	}{
		{path: "/", html: true, want: cacheControlHTML},
		{path: "/about", html: true, want: cacheControlHTML},
		{path: "/assets/index-CQUV9458.js", want: cacheControlHashed},
		{path: "/assets/index-DpG80_j0.css", want: cacheControlHashed},
		{path: "/assets/inter-latin-800-normal-BYj_oED-.woff2", want: cacheControlHashed},
		{path: "/assets/favicon-32x32.png", want: cacheControlStatic},
		{path: "/registerSW.js", want: cacheControlStatic},
	}
	for _, tt := range tests {
		t.Run(tt.path, func(t *testing.T) {
			got := staticCacheControl(tt.path, tt.html)
			if got != tt.want {
				t.Fatalf("staticCacheControl(%q, %v) = %q, want %q", tt.path, tt.html, got, tt.want)
			}
		})
	}
}

func TestStaticHandler_assetCacheControl(t *testing.T) {
	dir := t.TempDir()
	assets := filepath.Join(dir, "assets")
	if err := os.Mkdir(assets, 0o755); err != nil {
		t.Fatal(err)
	}
	files := map[string]string{
		filepath.Join(dir, "index.html"):           "<html></html>",
		filepath.Join(assets, "logo.png"):          "png",
		filepath.Join(assets, "index-CQUV9458.js"): "js",
	}
	for path, body := range files {
		if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	handler := newStaticFileHandler(dir)
	tests := []struct {
		path string
		want string
	}{
		{path: "/assets/logo.png", want: cacheControlStatic},
		{path: "/assets/index-CQUV9458.js", want: cacheControlHashed},
	}
	for _, tt := range tests {
		t.Run(tt.path, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, tt.path, nil)
			rr := httptest.NewRecorder()
			handler.ServeHTTP(rr, req)
			if rr.Code != http.StatusOK {
				t.Fatalf("status: got %d want %d", rr.Code, http.StatusOK)
			}
			if cc := rr.Header().Get("Cache-Control"); cc != tt.want {
				t.Fatalf("Cache-Control: got %q want %q", cc, tt.want)
			}
		})
	}
}

func writeStaticFiles(t *testing.T, files map[string]string) {
	t.Helper()
	for path, body := range files {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func TestStaticHandler_cahierServesStudentAndAdminPages(t *testing.T) {
	frontendDir := t.TempDir()
	cahierDir := t.TempDir()
	writeStaticFiles(t, map[string]string{
		filepath.Join(frontendDir, "index.html"):                  "<html>legacy app</html>",
		filepath.Join(frontendDir, "assets", "admin-AbCdEf12.js"): "admin js",
		filepath.Join(frontendDir, "assets", "favicon-32x32.png"): "png",
		filepath.Join(cahierDir, "index.html"):                    "<html>cahier app</html>",
		filepath.Join(cahierDir, "assets", "index-GhIjKl34.js"):   "cahier js",
		filepath.Join(cahierDir, "sw.js"):                         "cahier sw",
		filepath.Join(frontendDir, "sw.js"):                       "old sw",
	})
	handler := newStaticFileHandler(frontendDir, cahierDir)

	tests := []struct {
		path string
		code int
		body string
	}{
		{path: "/", code: http.StatusOK, body: "cahier app"},
		{path: "/index.html", code: http.StatusOK, body: "cahier app"},
		{path: "/tips", code: http.StatusOK, body: "cahier app"},
		{path: "/checklists", code: http.StatusOK, body: "cahier app"},
		{path: "/report-submit", code: http.StatusOK, body: "cahier app"},
		{path: "/feedback", code: http.StatusOK, body: "cahier app"},
		{path: "/about", code: http.StatusOK, body: "cahier app"},
		{path: "/admin", code: http.StatusOK, body: "cahier app"},
		{path: "/admin-gate", code: http.StatusOK, body: "cahier app"},
		{path: "/old", code: http.StatusOK, body: "legacy app"},
		{path: "/old/", code: http.StatusOK, body: "legacy app"},
		{path: "/old/about", code: http.StatusOK, body: "legacy app"},
		{path: "/old/report-submit", code: http.StatusOK, body: "legacy app"},
		{path: "/old/feedback", code: http.StatusOK, body: "legacy app"},
		{path: "/old/admin-gate", code: http.StatusOK, body: "legacy app"},
		{path: "/old/admin", code: http.StatusOK, body: "legacy app"},
		{path: "/old/unknown", code: http.StatusNotFound},
		{path: "/assets/index-GhIjKl34.js", code: http.StatusOK, body: "cahier js"},
		{path: "/assets/admin-AbCdEf12.js", code: http.StatusOK, body: "admin js"},
		{path: "/assets/favicon-32x32.png", code: http.StatusOK, body: "png"},
		{path: "/sw.js", code: http.StatusOK, body: "cahier sw"},
		{path: "/assets/missing-file.js", code: http.StatusNotFound},
		{path: "/assets", code: http.StatusNotFound},
		{path: "/course/nfa031", code: http.StatusNotFound},
	}
	for _, tt := range tests {
		t.Run(tt.path, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, tt.path, nil)
			rr := httptest.NewRecorder()
			handler.ServeHTTP(rr, req)
			if rr.Code != tt.code {
				t.Fatalf("status: got %d want %d", rr.Code, tt.code)
			}
			if tt.body != "" && !strings.Contains(rr.Body.String(), tt.body) {
				t.Fatalf("body: got %q want it to contain %q", rr.Body.String(), tt.body)
			}
			if tt.path == "/index.html" && rr.Header().Get("Location") != "" {
				t.Fatalf("index.html redirected to %q", rr.Header().Get("Location"))
			}
			if tt.path == "/sw.js" {
				if cc := rr.Header().Get("Cache-Control"); cc != cacheControlHTML {
					t.Fatalf("sw.js Cache-Control: got %q want %q", cc, cacheControlHTML)
				}
			}
		})
	}
}

func TestStaticHandler_withoutCahierServesFrontendEverywhere(t *testing.T) {
	frontendDir := t.TempDir()
	writeStaticFiles(t, map[string]string{
		filepath.Join(frontendDir, "index.html"): "<html>current app</html>",
	})
	handler := newStaticFileHandler(frontendDir, "")

	for _, path := range []string{"/", "/tips", "/admin"} {
		t.Run(path, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, path, nil)
			rr := httptest.NewRecorder()
			handler.ServeHTTP(rr, req)
			if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), "current app") {
				t.Fatalf("got %d %q", rr.Code, rr.Body.String())
			}
		})
	}
}
