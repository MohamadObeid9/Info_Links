package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"

	"infolinks-backend/internal/errs"
	"infolinks-backend/internal/models"
)

type fakeChecklistService struct {
	public []models.Checklist
	list   []models.Checklist
	err    error

	submitCalls   int
	submitted     models.Checklist
	submittedUser int
	created       *models.Checklist
	updated       *models.ChecklistPatch
	updatedID     string
	deletedID     string
	listArgs      struct {
		limit, offset int
		q, status     string
	}
}

func (f *fakeChecklistService) ListPublic(ctx context.Context) ([]models.Checklist, error) {
	return f.public, f.err
}

func (f *fakeChecklistService) List(ctx context.Context, limit int, offset int, q string, status string) ([]models.Checklist, error) {
	f.listArgs.limit, f.listArgs.offset, f.listArgs.q, f.listArgs.status = limit, offset, q, status
	return f.list, f.err
}

func (f *fakeChecklistService) Submit(ctx context.Context, c models.Checklist, userID int) error {
	f.submitCalls++
	f.submitted = c
	f.submittedUser = userID
	return f.err
}

func (f *fakeChecklistService) Create(ctx context.Context, c models.Checklist) error {
	f.created = &c
	return f.err
}

func (f *fakeChecklistService) Update(ctx context.Context, patch models.ChecklistPatch, idStr string) error {
	f.updated = &patch
	f.updatedID = idStr
	return f.err
}

func (f *fakeChecklistService) Delete(ctx context.Context, idStr string) error {
	f.deletedID = idStr
	return f.err
}

func decodeErrorBody(t *testing.T, rr *httptest.ResponseRecorder) string {
	t.Helper()
	var got map[string]string
	if err := json.NewDecoder(rr.Body).Decode(&got); err != nil {
		t.Fatalf("json decode: %v (body %q)", err, rr.Body.String())
	}
	return got["error"]
}

func TestHandleGetChecklists(t *testing.T) {
	t.Run("200 lists the approved checklists", func(t *testing.T) {
		want := []models.Checklist{{ID: 1, Title: "Before the DELF exam", Items: []models.ChecklistItem{{Text: "Print your ID in French"}}}}
		h := testHandler(t, withChecklist(&fakeChecklistService{public: want}))
		rr := httptest.NewRecorder()

		h.handleGetChecklists(rr, jsonRequest(http.MethodGet, "/api/checklists", ""))

		if rr.Code != http.StatusOK {
			t.Fatalf("status: got %d want 200 body=%q", rr.Code, rr.Body.String())
		}
		var got []models.Checklist
		if err := json.NewDecoder(rr.Body).Decode(&got); err != nil {
			t.Fatalf("json decode: %v", err)
		}
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("body: got %+v want %+v", got, want)
		}
	})

	t.Run("500 when the service fails", func(t *testing.T) {
		h := testHandler(t, withChecklist(&fakeChecklistService{err: errs.ErrDatabaseDown}))
		rr := httptest.NewRecorder()

		h.handleGetChecklists(rr, jsonRequest(http.MethodGet, "/api/checklists", ""))

		if rr.Code != http.StatusInternalServerError || decodeErrorBody(t, rr) != "Internal server error" {
			t.Fatalf("got %d %q", rr.Code, rr.Body.String())
		}
	})
}

func TestHandlePostChecklist(t *testing.T) {
	tests := []struct {
		name       string
		body       string
		serviceErr error
		wantStatus int
		wantErr    string
		wantCalls  int
	}{
		{
			name:       "201 stores the suggestion for the student in the token",
			body:       `{"title":"Before the DELF exam","items":[{"text":"Print your ID in French"}]}`,
			wantStatus: http.StatusCreated,
			wantCalls:  1,
		},
		{
			name:       "201 ignores a user id in the body",
			body:       `{"title":"T","items":[{"text":"x"}],"user_id":999,"status":"approved"}`,
			wantStatus: http.StatusCreated,
			wantCalls:  1,
		},
		{name: "400 invalid JSON", body: `{`, wantStatus: http.StatusBadRequest, wantErr: "Invalid request body"},
		{name: "400 unknown field", body: `{"title":"T","oops":1}`, wantStatus: http.StatusBadRequest, wantErr: "Invalid request body"},
		{
			name: "400 missing title", body: `{"items":[{"text":"x"}]}`, serviceErr: errs.ErrChecklistTitleRequired,
			wantStatus: http.StatusBadRequest, wantErr: "Checklist title is required", wantCalls: 1,
		},
		{
			name: "400 invalid items", body: `{"title":"T","items":[]}`, serviceErr: errs.ErrChecklistInvalidItems,
			wantStatus: http.StatusBadRequest, wantErr: "A checklist needs 1-30 items with text (up to 30 sub-items each) and links must start with http:// or https://", wantCalls: 1,
		},
		{
			name: "400 too long", body: `{"title":"T","items":[{"text":"x"}]}`, serviceErr: errs.ErrChecklistTooLong,
			wantStatus: http.StatusBadRequest, wantErr: "Title is limited to 120 characters, the description to 1000 and each item to 300", wantCalls: 1,
		},
		{
			name: "401 when the student row is gone", body: `{"title":"T","items":[{"text":"x"}]}`, serviceErr: errs.ErrUserNotFound,
			wantStatus: http.StatusUnauthorized, wantErr: "Unauthorized: Invalid token", wantCalls: 1,
		},
		{
			name: "500 when the service fails", body: `{"title":"T","items":[{"text":"x"}]}`, serviceErr: errs.ErrDatabaseDown,
			wantStatus: http.StatusInternalServerError, wantErr: "Internal server error", wantCalls: 1,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			fake := &fakeChecklistService{err: tt.serviceErr}
			h := testHandler(t, withChecklist(fake))
			rr := httptest.NewRecorder()

			h.handlePostChecklist(rr, studentRequest(http.MethodPost, "/api/checklists", tt.body))

			if rr.Code != tt.wantStatus {
				t.Fatalf("status: got %d want %d body=%q", rr.Code, tt.wantStatus, rr.Body.String())
			}
			if fake.submitCalls != tt.wantCalls {
				t.Fatalf("Submit calls: got %d want %d", fake.submitCalls, tt.wantCalls)
			}
			if tt.wantErr != "" {
				if got := decodeErrorBody(t, rr); got != tt.wantErr {
					t.Fatalf("error: got %q want %q", got, tt.wantErr)
				}
				return
			}
			if fake.submittedUser != testStudentID {
				t.Fatalf("Submit user: got %d want %d (must come from the token)", fake.submittedUser, testStudentID)
			}
			var got map[string]string
			if err := json.NewDecoder(rr.Body).Decode(&got); err != nil || got["status"] != "pending" {
				t.Fatalf("body: got %q, want status pending", rr.Body.String())
			}
		})
	}

	t.Run("401 without a student in the request", func(t *testing.T) {
		fake := &fakeChecklistService{}
		h := testHandler(t, withChecklist(fake))
		rr := httptest.NewRecorder()

		h.handlePostChecklist(rr, jsonRequest(http.MethodPost, "/api/checklists", `{"title":"T","items":[{"text":"x"}]}`))

		if rr.Code != http.StatusUnauthorized || fake.submitCalls != 0 {
			t.Fatalf("got %d with %d Submit calls, want 401 and none", rr.Code, fake.submitCalls)
		}
	})
}

func TestHandleAdminGetChecklists(t *testing.T) {
	t.Run("200 passes paging, search and status to the service", func(t *testing.T) {
		fake := &fakeChecklistService{list: []models.Checklist{{ID: 3, Title: "T", Status: "pending"}}}
		h := testHandler(t, withChecklist(fake))
		rr := httptest.NewRecorder()

		h.handleAdminGetChecklists(rr, jsonRequest(http.MethodGet, "/api/admin/checklists?limit=11&offset=10&q=delf&status=pending", ""))

		if rr.Code != http.StatusOK {
			t.Fatalf("status: got %d body=%q", rr.Code, rr.Body.String())
		}
		if fake.listArgs.limit != 11 || fake.listArgs.offset != 10 || fake.listArgs.q != "delf" || fake.listArgs.status != "pending" {
			t.Fatalf("List args: %+v", fake.listArgs)
		}
	})

	for _, tt := range []struct {
		name    string
		err     error
		status  int
		message string
	}{
		{"400 bad paging", errs.ErrInvalidParams, http.StatusBadRequest, "Limit should be between 1-100 and offset >= 0"},
		{"400 bad status", errs.ErrChecklistInvalidStatus, http.StatusBadRequest, "Status must be pending, approved, or rejected"},
		{"500 service failure", errs.ErrDatabaseDown, http.StatusInternalServerError, "Internal server error"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			h := testHandler(t, withChecklist(&fakeChecklistService{err: tt.err}))
			rr := httptest.NewRecorder()

			h.handleAdminGetChecklists(rr, jsonRequest(http.MethodGet, "/api/admin/checklists", ""))

			if rr.Code != tt.status || decodeErrorBody(t, rr) != tt.message {
				t.Fatalf("got %d %q", rr.Code, rr.Body.String())
			}
		})
	}
}

func TestHandleAdminPostChecklist(t *testing.T) {
	t.Run("201 creates the checklist", func(t *testing.T) {
		fake := &fakeChecklistService{}
		h := testHandler(t, withChecklist(fake))
		rr := httptest.NewRecorder()

		h.handleAdminPostChecklist(rr, jsonRequest(http.MethodPost, "/api/admin/checklists",
			`{"title":"Before the Master degree","items":[{"text":"DELF B2"},{"text":"Mémoire"}],"display_order":3}`))

		if rr.Code != http.StatusCreated {
			t.Fatalf("status: got %d body=%q", rr.Code, rr.Body.String())
		}
		want := models.Checklist{Title: "Before the Master degree", Items: []models.ChecklistItem{{Text: "DELF B2"}, {Text: "Mémoire"}}, DisplayOrder: 3}
		if fake.created == nil || !reflect.DeepEqual(*fake.created, want) {
			t.Fatalf("Create: got %+v want %+v", fake.created, want)
		}
	})

	t.Run("400 maps a validation error", func(t *testing.T) {
		h := testHandler(t, withChecklist(&fakeChecklistService{err: errs.ErrChecklistInvalidStatus}))
		rr := httptest.NewRecorder()

		h.handleAdminPostChecklist(rr, jsonRequest(http.MethodPost, "/api/admin/checklists", `{"title":"T","status":"live"}`))

		if rr.Code != http.StatusBadRequest || decodeErrorBody(t, rr) != "Status must be pending, approved, or rejected" {
			t.Fatalf("got %d %q", rr.Code, rr.Body.String())
		}
	})
}

func TestHandleAdminPatchChecklist(t *testing.T) {
	t.Run("200 passes the patch and id", func(t *testing.T) {
		fake := &fakeChecklistService{}
		h := testHandler(t, withChecklist(fake))
		req := jsonRequest(http.MethodPatch, "/api/admin/checklists/7", `{"status":"approved"}`)
		req.SetPathValue("id", "7")
		rr := httptest.NewRecorder()

		h.handleAdminPatchChecklist(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status: got %d body=%q", rr.Code, rr.Body.String())
		}
		if fake.updatedID != "7" || fake.updated == nil || fake.updated.Status == nil || *fake.updated.Status != "approved" {
			t.Fatalf("Update: id %q patch %+v", fake.updatedID, fake.updated)
		}
	})

	for _, tt := range []struct {
		name    string
		err     error
		status  int
		message string
	}{
		{"404 unknown checklist", errs.ErrChecklistNotFound, http.StatusNotFound, "Checklist not found"},
		{"400 bad id", errs.ErrChecklistInvalidID, http.StatusBadRequest, "Invalid checklist id"},
		{"400 empty patch", errs.ErrChecklistPatchEmpty, http.StatusBadRequest, "Checklist update has no fields"},
		{"400 order out of range", errs.ErrChecklistInvalidOrder, http.StatusBadRequest, "Order must be a whole number from 0 to 9999"},
		{"500 service failure", errs.ErrDatabaseDown, http.StatusInternalServerError, "Internal server error"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			h := testHandler(t, withChecklist(&fakeChecklistService{err: tt.err}))
			req := jsonRequest(http.MethodPatch, "/api/admin/checklists/1", `{"title":"T"}`)
			req.SetPathValue("id", "1")
			rr := httptest.NewRecorder()

			h.handleAdminPatchChecklist(rr, req)

			if rr.Code != tt.status || decodeErrorBody(t, rr) != tt.message {
				t.Fatalf("got %d %q", rr.Code, rr.Body.String())
			}
		})
	}
}

func TestHandleAdminDeleteChecklist(t *testing.T) {
	t.Run("200 deletes by id", func(t *testing.T) {
		fake := &fakeChecklistService{}
		h := testHandler(t, withChecklist(fake))
		req := jsonRequest(http.MethodDelete, "/api/admin/checklists/4", "")
		req.SetPathValue("id", "4")
		rr := httptest.NewRecorder()

		h.handleAdminDeleteChecklist(rr, req)

		if rr.Code != http.StatusOK || fake.deletedID != "4" {
			t.Fatalf("got %d, deleted %q", rr.Code, fake.deletedID)
		}
	})

	t.Run("404 unknown checklist", func(t *testing.T) {
		h := testHandler(t, withChecklist(&fakeChecklistService{err: errs.ErrChecklistNotFound}))
		req := jsonRequest(http.MethodDelete, "/api/admin/checklists/4", "")
		req.SetPathValue("id", "4")
		rr := httptest.NewRecorder()

		h.handleAdminDeleteChecklist(rr, req)

		if rr.Code != http.StatusNotFound || decodeErrorBody(t, rr) != "Checklist not found" {
			t.Fatalf("got %d %q", rr.Code, rr.Body.String())
		}
	})
}

func TestRouterChecklistRoutes(t *testing.T) {
	handler := testRouter(t)

	t.Run("GET /api/checklists is public", func(t *testing.T) {
		rr := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/api/checklists", nil)
		req.RemoteAddr = "192.0.2.201:1234"
		handler.ServeHTTP(rr, req)
		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200, body = %s", rr.Code, rr.Body.String())
		}
	})

	guestToken, err := generateUserToken(31, true, []byte("test-secret"))
	if err != nil {
		t.Fatalf("generateUserToken: %v", err)
	}
	studentToken, err := generateUserToken(7, false, []byte("test-secret"))
	if err != nil {
		t.Fatalf("generateUserToken: %v", err)
	}
	for _, tt := range []struct {
		name  string
		token string
		ip    string
		want  int
	}{
		{"POST /api/checklists without a token is 401", "", "192.0.2.202:1234", http.StatusUnauthorized},
		{"POST /api/checklists as a guest is 403", guestToken, "192.0.2.203:1234", http.StatusForbidden},
		{"POST /api/checklists as a registered student is 201", studentToken, "192.0.2.204:1234", http.StatusCreated},
	} {
		t.Run(tt.name, func(t *testing.T) {
			rr := httptest.NewRecorder()
			req := jsonRequest(http.MethodPost, "/api/checklists", `{"title":"T","items":[{"text":"x"}]}`)
			req.RemoteAddr = tt.ip
			if tt.token != "" {
				req.Header.Set("Authorization", "Bearer "+tt.token)
			}
			handler.ServeHTTP(rr, req)
			if rr.Code != tt.want {
				t.Fatalf("status = %d, want %d, body = %s", rr.Code, tt.want, rr.Body.String())
			}
		})
	}
}
