package api

import (
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"infolinks-backend/internal/config"
	"infolinks-backend/internal/middleware"
	"infolinks-backend/internal/seo"

	"github.com/prometheus/client_golang/prometheus/promhttp"
	"github.com/rs/cors"
)

func NewRouter(cfg config.Config, logger *slog.Logger, h *Handler, seoH *seo.Handler) http.Handler {
	mux := http.NewServeMux()

	registerPublicRoutes(mux, h, cfg)
	registerAdminRoutes(mux, h, cfg.JWTSecret)
	registerSEORoutes(mux, seoH)
	mux.Handle("/", newStaticFileHandler(resolveStaticDir(), resolveCahierDir()))

	origins := allowedOrigins(cfg.CorsAllowedOrigins)
	securedHandler := withSecurityHeaders(mux, contentSecurityPolicy(origins))
	handlerWithRecover := middleware.Recover(logger, securedHandler)
	handlerWithRateLimit := middleware.RateLimit(cfg.JWTSecret, handlerWithRecover)
	handlerWithMetrics := middleware.Metrics(handlerWithRateLimit)
	handlerWithRequestID := middleware.RequestIDWithLogging(logger, cfg.AppEnv, handlerWithMetrics)

	handlerWithCORS := cors.New(cors.Options{
		AllowedOrigins:   origins,
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type", "X-CSRF-Token"},
		AllowCredentials: false,
	}).Handler(handlerWithRequestID)

	// Outermost: reject direct origin traffic before CORS, metrics, or handlers.
	return middleware.RequireCloudflareSecret(cfg.CFSecretToken, handlerWithCORS)
}

func registerPublicRoutes(mux *http.ServeMux, h *Handler, cfg config.Config) {
	jwtSecret := cfg.JWTSecret

	mux.Handle("GET /metrics", metricsHandler(cfg))

	mux.HandleFunc("GET /api", h.handleApiRoot)
	mux.HandleFunc("GET /api/{$}", h.handleApiRoot)
	// Subtree catch-all: more specific /api routes still win. Anything else
	// under /api must not fall through to the SPA index.
	mux.HandleFunc("/api/", handleAPINotFound)
	mux.HandleFunc("GET /readyz", h.handleReadyz)
	mux.HandleFunc("GET /healthz", h.handleHealthz)
	mux.HandleFunc("GET /api/content", h.handleGetContent)

	mux.HandleFunc("POST /api/auth/login", h.handleLogin)

	mux.HandleFunc("POST /api/users/guest", h.handlePostGuest)
	mux.HandleFunc("POST /api/users/login", h.handleLoginUser)
	mux.HandleFunc("POST /api/users/register", h.handleRegisterUser)
	mux.HandleFunc("GET /api/users/me", middleware.RequireUser(jwtSecret, h.handleGetMe))
	mux.HandleFunc("PATCH /api/users/me/preferences", middleware.RequireUser(jwtSecret, h.handlePatchPreferences))
	mux.HandleFunc("POST /api/users/me/favorites/{course_id}", middleware.RequireRegisteredUser(jwtSecret, h.handleAddFavorite))
	mux.HandleFunc("DELETE /api/users/me/favorites/{course_id}", middleware.RequireRegisteredUser(jwtSecret, h.handleRemoveFavorite))

	// Visits are the guest tracking path, everything else is gated behind signup.
	mux.HandleFunc("POST /api/page_views", h.skipForAdmin(middleware.RequireUser(jwtSecret, h.handlePostPageView)))
	mux.HandleFunc("POST /api/link_clicks", h.skipForAdmin(middleware.RequireRegisteredUser(jwtSecret, h.handlePostLinkClick)))
	mux.HandleFunc("POST /api/search_events", h.skipForAdmin(middleware.RequireUser(jwtSecret, h.handlePostSearchEvent)))
	mux.HandleFunc("POST /api/pwa_install_events", h.skipForAdmin(middleware.RequireUser(jwtSecret, h.handlePostPwaInstallEvent)))
	mux.HandleFunc("POST /api/reports", middleware.RequireRegisteredUser(jwtSecret, h.handlePostReport))
	mux.HandleFunc("POST /api/feedback", middleware.RequireRegisteredUser(jwtSecret, h.handlePostFeedback))
	mux.HandleFunc("POST /api/contributions", middleware.RequireRegisteredUser(jwtSecret, h.handlePostContribution))

	mux.HandleFunc("GET /api/services", h.handleGetServices)
	mux.HandleFunc("POST /api/service_clicks", h.skipForAdmin(middleware.RequireUser(jwtSecret, h.handlePostServiceClick)))
}

func registerAdminRoutes(mux *http.ServeMux, h *Handler, jwtSecret string) {

	mux.HandleFunc("GET /api/admin/page_views", middleware.RequireAdmin(jwtSecret, h.handleAdminGetPageViews))
	mux.HandleFunc("GET /api/admin/link_clicks", middleware.RequireAdmin(jwtSecret, h.handleAdminGetLinkClicks))

	mux.HandleFunc("GET /api/admin/users", middleware.RequireAdmin(jwtSecret, h.handleAdminGetUsers))
	mux.HandleFunc("DELETE /api/admin/users", middleware.RequireAdmin(jwtSecret, h.handleAdminDeleteUsers))
	mux.HandleFunc("GET /api/admin/users/{id}", middleware.RequireAdmin(jwtSecret, h.handleAdminGetUser))
	mux.HandleFunc("GET /api/admin/analytics/summary", middleware.RequireAdmin(jwtSecret, h.handleAdminGetAnalyticsSummary))
	mux.HandleFunc("GET /api/admin/analytics/actors", middleware.RequireAdmin(jwtSecret, h.handleAdminGetAnalyticsActors))

	mux.HandleFunc("POST /api/admin/links", middleware.RequireAdmin(jwtSecret, h.handleAdminPostLink))
	mux.HandleFunc("PATCH /api/admin/links/{id}", middleware.RequireAdmin(jwtSecret, h.handleAdminPatchLink))
	mux.HandleFunc("DELETE /api/admin/links/{id}", middleware.RequireAdmin(jwtSecret, h.handleAdminDeleteLink))

	mux.HandleFunc("POST /api/admin/courses", middleware.RequireAdmin(jwtSecret, h.handleAdminPostCourse))
	mux.HandleFunc("PATCH /api/admin/courses/{id}", middleware.RequireAdmin(jwtSecret, h.handleAdminPatchCourse))
	mux.HandleFunc("DELETE /api/admin/courses/{id}", middleware.RequireAdmin(jwtSecret, h.handleAdminDeleteCourse))

	mux.HandleFunc("GET /api/admin/reports", middleware.RequireAdmin(jwtSecret, h.handleAdminGetReports))
	mux.HandleFunc("PATCH /api/admin/reports/{id}", middleware.RequireAdmin(jwtSecret, h.handleAdminUpdateReport))
	mux.HandleFunc("DELETE /api/admin/reports/{id}", middleware.RequireAdmin(jwtSecret, h.handleAdminDeleteReport))

	mux.HandleFunc("GET /api/admin/feedback", middleware.RequireAdmin(jwtSecret, h.handleAdminGetFeedback))
	mux.HandleFunc("PATCH /api/admin/feedback/{id}", middleware.RequireAdmin(jwtSecret, h.handleAdminPatchFeedback))
	mux.HandleFunc("DELETE /api/admin/feedback/{id}", middleware.RequireAdmin(jwtSecret, h.handleAdminDeleteFeedback))

	mux.HandleFunc("GET /api/admin/contributions", middleware.RequireAdmin(jwtSecret, h.handleAdminGetContributions))
	mux.HandleFunc("PATCH /api/admin/contributions/{id}", middleware.RequireAdmin(jwtSecret, h.handleAdminUpdateContribution))
	mux.HandleFunc("DELETE /api/admin/contributions/{id}", middleware.RequireAdmin(jwtSecret, h.handleAdminDeleteContribution))

	mux.HandleFunc("GET /api/admin/extra_sections", middleware.RequireAdmin(jwtSecret, h.handleAdminGetExtraSections))
	mux.HandleFunc("POST /api/admin/extra_sections", middleware.RequireAdmin(jwtSecret, h.handleAdminPostExtraSection))
	mux.HandleFunc("PATCH /api/admin/extra_sections/{id}", middleware.RequireAdmin(jwtSecret, h.handleAdminPatchExtraSection))
	mux.HandleFunc("DELETE /api/admin/extra_sections/{id}", middleware.RequireAdmin(jwtSecret, h.handleAdminDeleteExtraSection))

	mux.HandleFunc("GET /api/admin/extra_links", middleware.RequireAdmin(jwtSecret, h.handleAdminGetExtraLinks))
	mux.HandleFunc("POST /api/admin/extra_links", middleware.RequireAdmin(jwtSecret, h.handleAdminPostExtraLink))
	mux.HandleFunc("PATCH /api/admin/extra_links/{id}", middleware.RequireAdmin(jwtSecret, h.handleAdminPatchExtraLink))
	mux.HandleFunc("DELETE /api/admin/extra_links/{id}", middleware.RequireAdmin(jwtSecret, h.handleAdminDeleteExtraLink))

	mux.HandleFunc("GET /api/admin/services", middleware.RequireAdmin(jwtSecret, h.handleAdminGetServices))
	mux.HandleFunc("POST /api/admin/services", middleware.RequireAdmin(jwtSecret, h.handleAdminPostService))
	mux.HandleFunc("PATCH /api/admin/services/{id}", middleware.RequireAdmin(jwtSecret, h.handleAdminPatchService))
	mux.HandleFunc("DELETE /api/admin/services/{id}", middleware.RequireAdmin(jwtSecret, h.handleAdminDeleteService))
	mux.HandleFunc("POST /api/admin/services/{id}/renew", middleware.RequireAdmin(jwtSecret, h.handleAdminRenewService))
	mux.HandleFunc("POST /api/admin/services/{id}/freeze", middleware.RequireAdmin(jwtSecret, h.handleAdminFreezeService))
	mux.HandleFunc("POST /api/admin/services/{id}/unfreeze", middleware.RequireAdmin(jwtSecret, h.handleAdminUnfreezeService))
}

func metricsHandler(cfg config.Config) http.Handler {
	handler := promhttp.Handler()
	switch {
	case cfg.MetricsAuthEnabled():
		return middleware.MetricsBasicAuth(
			cfg.MetricsBasicAuthUser,
			cfg.MetricsBasicAuthPass,
			handler,
		)
	case cfg.AppEnv == "production":
		return middleware.MetricsDenied()
	default:
		return handler
	}
}

func registerSEORoutes(mux *http.ServeMux, seoH *seo.Handler) {
	if seoH == nil {
		return
	}

	mux.HandleFunc("/course/{code}", seoH.HandleCourse)
	mux.HandleFunc("/program/{slug}", seoH.HandleProgram)
	mux.HandleFunc("/courses", seoH.HandleCoursesIndex)
	mux.HandleFunc("/sitemap.xml", seoH.HandleSitemap)
	mux.HandleFunc("/robots.txt", seoH.HandleRobots)
}

func resolveStaticDir() string {
	staticDir := "frontend/dist"
	if _, err := os.Stat(staticDir); err != nil {
		return "frontend"
	}
	return staticDir
}

func resolveCahierDir() string {
	dir := "frontend-cahier/dist"
	if _, err := os.Stat(filepath.Join(dir, "index.html")); err != nil {
		return ""
	}
	return dir
}

const (
	cacheControlHTML   = "public, max-age=0, must-revalidate"
	cacheControlHashed = "public, max-age=31536000, immutable"
	cacheControlStatic = "public, max-age=86400"
)

// Vite (and similar) content hashes: index-CQUV9458.js, inter-latin-400-normal-BYj_oED-.woff2
var hashedStaticName = regexp.MustCompile(`(?i)-[A-Za-z0-9_-]{8}\.[a-z0-9]+$`)

func serveIndexHTML(w http.ResponseWriter, r *http.Request, path string) {
	f, err := os.Open(path)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer func() { _ = f.Close() }()
	info, err := f.Stat()
	if err != nil {
		http.Error(w, "internal server error", http.StatusInternalServerError)
		return
	}
	http.ServeContent(w, r, "index.html", info.ModTime(), f)
}

func staticCacheControl(urlPath string, servingHTML bool) string {
	if servingHTML {
		return cacheControlHTML
	}
	if hashedStaticName.MatchString(filepath.Base(urlPath)) {
		return cacheControlHashed
	}
	if filepath.Base(urlPath) == "sw.js" {
		return cacheControlHTML
	}
	return cacheControlStatic
}

func newStaticFileHandler(staticDir string, studentDir ...string) http.Handler {
	dirs := []string{staticDir}
	indexHTML := filepath.Join(staticDir, "index.html")
	if len(studentDir) > 0 && studentDir[0] != "" {
		dirs = append([]string{studentDir[0]}, dirs...)
		indexHTML = filepath.Join(studentDir[0], "index.html")
	}
	servers := make([]http.Handler, len(dirs))
	for i, dir := range dirs {
		servers[i] = http.FileServer(http.Dir(dir))
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if isSEOPath(r.URL.Path) {
			http.NotFound(w, r)
			return
		}

		if isLegacyPath(r.URL.Path) {
			w.Header().Set("Cache-Control", cacheControlHTML)
			http.ServeFile(w, r, filepath.Join(staticDir, "index.html"))
			return
		}

		if r.URL.Path != "/" {
			relPath := strings.TrimPrefix(filepath.Clean(r.URL.Path), "/")
			for i, dir := range dirs {
				path := filepath.Join(dir, relPath)
				info, err := os.Stat(path)
				if err != nil {
					if os.IsNotExist(err) {
						continue
					}
					http.Error(w, "internal server error", http.StatusInternalServerError)
					return
				}
				if info.IsDir() {
					continue
				}
				servingHTML := strings.EqualFold(filepath.Base(path), "index.html")
				w.Header().Set("Cache-Control", staticCacheControl(r.URL.Path, servingHTML))
				// net/http redirects any URL ending in /index.html to ./ .
				// The service worker precaches that URL, so serve the bytes here.
				if servingHTML {
					serveIndexHTML(w, r, path)
					return
				}
				servers[i].ServeHTTP(w, r)
				return
			}
		}

		if isSPAPath(r.URL.Path) {
			w.Header().Set("Cache-Control", staticCacheControl(r.URL.Path, true))
			http.ServeFile(w, r, indexHTML)
			return
		}
		http.NotFound(w, r)
	})
}

// isLegacyPath matches /old and the previous UI's views under it.
func isLegacyPath(path string) bool {
	switch path {
	case "/old",
		"/old/",
		"/old/report-submit",
		"/old/feedback",
		"/old/about",
		"/old/admin-gate",
		"/old/admin":
		return true
	default:
		return false
	}
}

func isSPAPath(path string) bool {
	switch path {
	case "/",
		"/report-submit",
		"/feedback",
		"/about",
		"/tips",
		"/checklists",
		"/extra",
		"/community",
		"/companies",
		"/favorites",
		"/admin-gate",
		"/admin":
		return true
	default:
		// Program tabs: /licence-info, /master-aisl, …
		if path == "" || path == "/" || strings.Count(path, "/") != 1 {
			return false
		}
		seg := strings.TrimPrefix(path, "/")
		if seg == "" || strings.Contains(seg, ".") {
			return false
		}
		switch seg {
		case "api", "assets", "icons", "course", "courses", "program", "sitemap.xml", "robots.txt", "sw.js":
			return false
		default:
			return true
		}
	}
}

func isSEOPath(path string) bool {
	return strings.HasPrefix(path, "/course/") ||
		strings.HasPrefix(path, "/program/") ||
		path == "/courses" ||
		path == "/sitemap.xml" ||
		path == "/robots.txt"
}

func allowedOrigins(rawOrigins string) []string {
	defaultOrigins := []string{"http://localhost:8080", "http://localhost:5173"}

	rawOrigins = strings.TrimSpace(rawOrigins)
	if rawOrigins == "" {
		return defaultOrigins
	}

	var origins []string
	for _, item := range strings.Split(rawOrigins, ",") {
		origin := strings.TrimSpace(item)
		if origin != "" {
			origins = append(origins, origin)
		}
	}

	if len(origins) == 0 {
		return defaultOrigins
	}

	return origins
}

func contentSecurityPolicy(allowedOrigins []string) string {
	connectSrcValues := []string{"'self'", "https://cloudflareinsights.com"}
	for _, origin := range allowedOrigins {
		if origin != "" {
			connectSrcValues = append(connectSrcValues, origin)
		}
	}

	return strings.Join([]string{
		"default-src 'self'",
		"script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com",
		"style-src 'self' 'unsafe-inline'",
		"img-src 'self' data: https:",
		"font-src 'self'",
		"connect-src " + strings.Join(connectSrcValues, " "),
		"object-src 'none'",
		"base-uri 'self'",
		"frame-ancestors 'none'",
	}, "; ")
}

func withSecurityHeaders(next http.Handler, cspValue string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		w.Header().Set("Content-Security-Policy", cspValue)

		next.ServeHTTP(w, r)
	})
}
