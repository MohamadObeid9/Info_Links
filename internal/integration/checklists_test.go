//go:build integration

package integration

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"infolinks-backend/internal/models"

	"github.com/golang-jwt/jwt/v5"
)

func TestRepoChecklistsApprovedOnlyInPublicList(t *testing.T) {
	dbClient := openTestDB(t)
	resetDB(t, dbClient.DB)
	repo := newChecklistRepo(t, dbClient.DB)
	ctx := context.Background()

	items := []models.ChecklistItem{
		{Text: "DELF"},
		{Text: "At least 18 credits among", Children: []models.ChecklistItem{{Text: "NFP107 · Systèmes de gestion de bases de données", Note: "6 credits"}}},
	}
	if _, err := repo.Create(ctx, models.Checklist{Title: "Before the Licence degree", Items: items, Status: "approved", DisplayOrder: 2}); err != nil {
		t.Fatalf("create approved: %v", err)
	}
	pendingID, err := repo.Create(ctx, models.Checklist{Title: "Suggested", Items: []models.ChecklistItem{{Text: "x"}}, Status: "pending"})
	if err != nil {
		t.Fatalf("create pending: %v", err)
	}

	public, err := repo.ListApproved(ctx)
	if err != nil {
		t.Fatalf("ListApproved: %v", err)
	}
	if len(public) != 1 || public[0].Title != "Before the Licence degree" {
		t.Fatalf("public list: %+v", public)
	}
	if got := public[0].Items[1].Children[0]; got.Text != "NFP107 · Systèmes de gestion de bases de données" || got.Note != "6 credits" {
		t.Fatalf("nested item did not round-trip: %+v", got)
	}

	pending, err := repo.List(ctx, 10, 0, "", "pending")
	if err != nil {
		t.Fatalf("List pending: %v", err)
	}
	if len(pending) != 1 || pending[0].ID != pendingID {
		t.Fatalf("pending list: %+v", pending)
	}

	for _, tt := range []struct {
		q    string
		want int
	}{
		{"systèmes de gestion", 1},
		{"6 credits", 1},
		{"text", 0},
		{"children", 0},
	} {
		found, err := repo.List(ctx, 10, 0, tt.q, "")
		if err != nil {
			t.Fatalf("List q=%q: %v", tt.q, err)
		}
		if len(found) != tt.want {
			t.Fatalf("List q=%q: %d results, want %d", tt.q, len(found), tt.want)
		}
	}
}

func TestHTTPChecklistSuggestionNeedsApproval(t *testing.T) {
	dbClient := openTestDB(t)
	resetDB(t, dbClient.DB)
	srv := httptest.NewServer(newTestRouter(t, dbClient))
	t.Cleanup(srv.Close)

	student := registeredStudentToken(t, srv.URL)
	admin := adminToken(t)

	suggestion := `{"title":"Before the DELF exam","items":[{"text":"Print your ID in French"},{"text":"Bring the money in euros"}],"status":"approved"}`
	if code, body := doJSON(t, http.MethodPost, srv.URL+"/api/checklists", student, suggestion); code != http.StatusCreated {
		t.Fatalf("POST /api/checklists: %d %s", code, body)
	}

	if titles := publicChecklistTitles(t, srv.URL); len(titles) != 0 {
		t.Fatalf("pending suggestion is public: %v", titles)
	}

	code, body := doJSON(t, http.MethodGet, srv.URL+"/api/admin/checklists?status=pending", admin, "")
	if code != http.StatusOK {
		t.Fatalf("GET /api/admin/checklists: %d %s", code, body)
	}
	var queue []models.Checklist
	if err := json.Unmarshal(body, &queue); err != nil || len(queue) != 1 || queue[0].UserID == 0 {
		t.Fatalf("pending queue: %s (err %v)", body, err)
	}
	if code, body := doJSON(t, http.MethodPatch, fmt.Sprintf("%s/api/admin/checklists/%d", srv.URL, queue[0].ID), admin, `{"status":"approved"}`); code != http.StatusOK {
		t.Fatalf("approve: %d %s", code, body)
	}

	if titles := publicChecklistTitles(t, srv.URL); len(titles) != 1 || titles[0] != "Before the DELF exam" {
		t.Fatalf("after approval: %v", titles)
	}

	if code, _ := doJSON(t, http.MethodGet, srv.URL+"/api/admin/checklists", student, ""); code != http.StatusForbidden {
		t.Fatalf("student on admin route: got %d want 403", code)
	}
}

func publicChecklistTitles(t *testing.T, baseURL string) []string {
	t.Helper()
	code, body := doJSON(t, http.MethodGet, baseURL+"/api/checklists", "", "")
	if code != http.StatusOK {
		t.Fatalf("GET /api/checklists: %d %s", code, body)
	}
	var list []models.Checklist
	if err := json.Unmarshal(body, &list); err != nil {
		t.Fatalf("decode checklists: %v (%s)", err, body)
	}
	titles := []string{}
	for _, c := range list {
		titles = append(titles, c.Title)
	}
	return titles
}

func registeredStudentToken(t *testing.T, baseURL string) string {
	t.Helper()
	code, body := doJSON(t, http.MethodPost, baseURL+"/api/users/register", postGuestToken(t, baseURL), `{"first_name":"rachad","last_name":"ghanem","number":24}`)
	if code != http.StatusCreated {
		t.Fatalf("register: %d %s", code, body)
	}
	var resp struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(body, &resp); err != nil || resp.Token == "" {
		t.Fatalf("register token: %s (err %v)", body, err)
	}
	return resp.Token
}

func adminToken(t *testing.T) string {
	t.Helper()
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"admin": true,
		"exp":   time.Now().Add(time.Hour).Unix(),
	}).SignedString([]byte(testJWTSecret))
	if err != nil {
		t.Fatalf("sign admin token: %v", err)
	}
	return token
}

func doJSON(t *testing.T, method, url, token, body string) (int, []byte) {
	t.Helper()
	req, err := http.NewRequest(method, url, bytes.NewBufferString(body))
	if err != nil {
		t.Fatalf("new %s %s: %v", method, url, err)
	}
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("%s %s: %v", method, url, err)
	}
	defer func() { _ = resp.Body.Close() }()
	b, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, b
}
