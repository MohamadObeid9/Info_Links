package repository

import (
	"context"
	"database/sql"
	"errors"
	"reflect"
	"testing"

	"infolinks-backend/internal/errs"
	"infolinks-backend/internal/models"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/jackc/pgx/v5/pgconn"
)

var checklistTestColumns = []string{"id", "title", "description", "items", "status", "display_order", "user_id", "created_at", "updated_at"}

func newTestChecklistRepo(t *testing.T) (ChecklistRepository, sqlmock.Sqlmock) {
	t.Helper()
	db, mock, err := sqlmock.New(sqlmock.QueryMatcherOption(sqlmock.QueryMatcherEqual))
	if err != nil {
		t.Fatalf("sqlmock.New: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return NewPostgresChecklistRepository(db), mock
}

func TestChecklistRepository_ListApproved(t *testing.T) {
	repo, mock := newTestChecklistRepo(t)
	mock.ExpectQuery(listApprovedChecklistsQuery).
		WillReturnRows(sqlmock.NewRows(checklistTestColumns).
			AddRow(1, "Before the DELF exam", "", `[{"text":"Print your ID in French"}]`, "approved", 1, 0, "2026-12-11T00:00:00Z", "2026-12-11T00:00:00Z").
			AddRow(2, "Before the Licence degree", "Besides the core courses", `[{"text":"18 credits among","children":[{"text":"NSY103","note":"6 credits"}]}]`, "approved", 2, 42, "2026-12-11T00:00:00Z", "2026-12-11T00:00:00Z"))

	got, err := repo.ListApproved(context.Background())
	if err != nil {
		t.Fatalf("ListApproved: %v", err)
	}
	want := []models.Checklist{
		{ID: 1, Title: "Before the DELF exam", Items: []models.ChecklistItem{{Text: "Print your ID in French"}}, Status: "approved", DisplayOrder: 1, CreatedAt: "2026-12-11T00:00:00Z", UpdatedAt: "2026-12-11T00:00:00Z"},
		{ID: 2, Title: "Before the Licence degree", Description: "Besides the core courses", Items: []models.ChecklistItem{{Text: "18 credits among", Children: []models.ChecklistItem{{Text: "NSY103", Note: "6 credits"}}}}, Status: "approved", DisplayOrder: 2, UserID: 42, CreatedAt: "2026-12-11T00:00:00Z", UpdatedAt: "2026-12-11T00:00:00Z"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %+v\nwant %+v", got, want)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("expectations: %v", err)
	}
}

func TestChecklistRepository_ListApprovedEmptyIsNotNil(t *testing.T) {
	repo, mock := newTestChecklistRepo(t)
	mock.ExpectQuery(listApprovedChecklistsQuery).WillReturnRows(sqlmock.NewRows(checklistTestColumns))

	got, err := repo.ListApproved(context.Background())
	if err != nil {
		t.Fatalf("ListApproved: %v", err)
	}
	if got == nil || len(got) != 0 {
		t.Fatalf("got %#v, want an empty (non-nil) slice so the API answers [] and not null", got)
	}
}

func TestChecklistRepository_ListFilters(t *testing.T) {
	row := func() *sqlmock.Rows {
		return sqlmock.NewRows(checklistTestColumns).AddRow(3, "T", "", `[{"text":"x"}]`, "pending", 0, 42, "c", "u")
	}
	tests := []struct {
		name      string
		q, status string
		query     string
		args      []any
	}{
		{"no filter", "", "", listChecklistsNoFilterQuery, []any{25, 0}},
		{"status", "", "pending", listChecklistsWithStatusQuery, []any{"pending", 25, 0}},
		{"search", "delf", "", listChecklistsWithQQuery, []any{"%delf%", 25, 0}},
		{"search and status", "delf", "pending", listChecklistsWithQStatusQuery, []any{"%delf%", "pending", 25, 0}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			repo, mock := newTestChecklistRepo(t)
			mock.ExpectQuery(tt.query).WithArgs(driverValues(tt.args)...).WillReturnRows(row())

			got, err := repo.List(context.Background(), 25, 0, tt.q, tt.status)
			if err != nil {
				t.Fatalf("List: %v", err)
			}
			if len(got) != 1 || got[0].ID != 3 || got[0].UserID != 42 {
				t.Fatalf("got %+v", got)
			}
			if err := mock.ExpectationsWereMet(); err != nil {
				t.Fatalf("expectations: %v", err)
			}
		})
	}
}

func TestChecklistRepository_Get(t *testing.T) {
	t.Run("found", func(t *testing.T) {
		repo, mock := newTestChecklistRepo(t)
		mock.ExpectQuery(getChecklistByIDQuery).WithArgs(5).
			WillReturnRows(sqlmock.NewRows(checklistTestColumns).AddRow(5, "T", "d", `[]`, "pending", 0, 0, "c", "u"))

		got, err := repo.Get(context.Background(), 5)
		if err != nil {
			t.Fatalf("Get: %v", err)
		}
		if got.ID != 5 || got.Items == nil || len(got.Items) != 0 {
			t.Fatalf("got %+v", got)
		}
	})

	t.Run("not found", func(t *testing.T) {
		repo, mock := newTestChecklistRepo(t)
		mock.ExpectQuery(getChecklistByIDQuery).WithArgs(5).WillReturnError(sql.ErrNoRows)

		if _, err := repo.Get(context.Background(), 5); !errors.Is(err, errs.ErrChecklistNotFound) {
			t.Fatalf("err = %v, want ErrChecklistNotFound", err)
		}
	})
}

func TestChecklistRepository_Create(t *testing.T) {
	items := []models.ChecklistItem{{Text: "DELF B2"}, {Text: "Mémoire", URL: "https://example.com/memoire"}}
	itemsJSON := `[{"text":"DELF B2"},{"text":"Mémoire","url":"https://example.com/memoire"}]`

	t.Run("student suggestion keeps the student id", func(t *testing.T) {
		repo, mock := newTestChecklistRepo(t)
		mock.ExpectQuery(insertChecklistQuery).
			WithArgs("Before the Master degree", "", itemsJSON, "pending", 0, sql.NullInt64{Int64: 42, Valid: true}).
			WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(9))

		id, err := repo.Create(context.Background(), models.Checklist{Title: "Before the Master degree", Items: items, Status: "pending", UserID: 42})
		if err != nil || id != 9 {
			t.Fatalf("Create: id %d err %v", id, err)
		}
		if err := mock.ExpectationsWereMet(); err != nil {
			t.Fatalf("expectations: %v", err)
		}
	})

	t.Run("admin checklist stores no user and [] for nil items", func(t *testing.T) {
		repo, mock := newTestChecklistRepo(t)
		mock.ExpectQuery(insertChecklistQuery).
			WithArgs("T", "", `[]`, "approved", 1, sql.NullInt64{}).
			WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(10))

		if _, err := repo.Create(context.Background(), models.Checklist{Title: "T", Status: "approved", DisplayOrder: 1}); err != nil {
			t.Fatalf("Create: %v", err)
		}
		if err := mock.ExpectationsWereMet(); err != nil {
			t.Fatalf("expectations: %v", err)
		}
	})

	t.Run("a deleted student becomes ErrUserNotFound", func(t *testing.T) {
		repo, mock := newTestChecklistRepo(t)
		mock.ExpectQuery(insertChecklistQuery).
			WithArgs("T", "", `[]`, "pending", 0, sql.NullInt64{Int64: 42, Valid: true}).
			WillReturnError(&pgconn.PgError{Code: foreignKeyViolationCode, ConstraintName: "checklists_user_id_fkey"})

		if _, err := repo.Create(context.Background(), models.Checklist{Title: "T", Status: "pending", UserID: 42}); !errors.Is(err, errs.ErrUserNotFound) {
			t.Fatalf("err = %v, want ErrUserNotFound", err)
		}
	})
}

func TestChecklistRepository_Update(t *testing.T) {
	c := models.Checklist{Title: "T", Description: "d", Items: []models.ChecklistItem{{Text: "x"}}, Status: "approved", DisplayOrder: 2}

	t.Run("updated", func(t *testing.T) {
		repo, mock := newTestChecklistRepo(t)
		mock.ExpectExec(updateChecklistQuery).WithArgs("T", "d", `[{"text":"x"}]`, "approved", 2, 5).WillReturnResult(sqlmock.NewResult(0, 1))

		if err := repo.Update(context.Background(), c, 5); err != nil {
			t.Fatalf("Update: %v", err)
		}
	})

	t.Run("not found", func(t *testing.T) {
		repo, mock := newTestChecklistRepo(t)
		mock.ExpectExec(updateChecklistQuery).WithArgs("T", "d", `[{"text":"x"}]`, "approved", 2, 5).WillReturnResult(sqlmock.NewResult(0, 0))

		if err := repo.Update(context.Background(), c, 5); !errors.Is(err, errs.ErrChecklistNotFound) {
			t.Fatalf("err = %v, want ErrChecklistNotFound", err)
		}
	})
}

func TestChecklistRepository_Delete(t *testing.T) {
	t.Run("deleted", func(t *testing.T) {
		repo, mock := newTestChecklistRepo(t)
		mock.ExpectExec(deleteChecklistQuery).WithArgs(5).WillReturnResult(sqlmock.NewResult(0, 1))

		if err := repo.Delete(context.Background(), 5); err != nil {
			t.Fatalf("Delete: %v", err)
		}
	})

	t.Run("not found", func(t *testing.T) {
		repo, mock := newTestChecklistRepo(t)
		mock.ExpectExec(deleteChecklistQuery).WithArgs(5).WillReturnResult(sqlmock.NewResult(0, 0))

		if err := repo.Delete(context.Background(), 5); !errors.Is(err, errs.ErrChecklistNotFound) {
			t.Fatalf("err = %v, want ErrChecklistNotFound", err)
		}
	})
}
