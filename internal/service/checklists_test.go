package service

import (
	"context"
	"errors"
	"reflect"
	"strconv"
	"strings"
	"testing"

	"infolinks-backend/internal/errs"
	"infolinks-backend/internal/models"
)

type fakeChecklistRepo struct {
	approved []models.Checklist
	listed   []models.Checklist
	stored   map[int]models.Checklist
	err      error

	created   []models.Checklist
	updated   models.Checklist
	updatedID int
	deletedID int
	listArgs  struct {
		limit, offset int
		q, status     string
	}
}

func (f *fakeChecklistRepo) ListApproved(ctx context.Context) ([]models.Checklist, error) {
	return f.approved, f.err
}

func (f *fakeChecklistRepo) List(ctx context.Context, limit int, offset int, q string, status string) ([]models.Checklist, error) {
	f.listArgs.limit, f.listArgs.offset, f.listArgs.q, f.listArgs.status = limit, offset, q, status
	return f.listed, f.err
}

func (f *fakeChecklistRepo) Get(ctx context.Context, id int) (models.Checklist, error) {
	if f.err != nil {
		return models.Checklist{}, f.err
	}
	c, ok := f.stored[id]
	if !ok {
		return models.Checklist{}, errs.ErrChecklistNotFound
	}
	return c, nil
}

func (f *fakeChecklistRepo) Create(ctx context.Context, c models.Checklist) (int, error) {
	f.created = append(f.created, c)
	return len(f.created), f.err
}

func (f *fakeChecklistRepo) Update(ctx context.Context, c models.Checklist, id int) error {
	f.updated, f.updatedID = c, id
	return f.err
}

func (f *fakeChecklistRepo) Delete(ctx context.Context, id int) error {
	f.deletedID = id
	return f.err
}

func validChecklist() models.Checklist {
	return models.Checklist{
		Title: "Before the Licence degree",
		Items: []models.ChecklistItem{
			{Text: "DELF"},
			{Text: "At least 18 credits among", Children: []models.ChecklistItem{
				{Text: "NSY103 · Linux", Note: "6 credits", URL: "https://example.com/nsy103.pdf"},
			}},
		},
	}
}

func TestChecklistSubmitStoresAPendingSuggestion(t *testing.T) {
	repo := &fakeChecklistRepo{}
	s := NewChecklistService(repo)

	in := validChecklist()
	in.Title = "  Before the Licence degree  "
	in.Items[0].Text = "  DELF  "
	in.Status = "approved"
	in.DisplayOrder = 99
	in.UserID = 999

	if err := s.Submit(context.Background(), in, 42); err != nil {
		t.Fatalf("Submit: %v", err)
	}
	if len(repo.created) != 1 {
		t.Fatalf("Create calls: got %d want 1", len(repo.created))
	}
	got := repo.created[0]
	if got.Status != "pending" || got.UserID != 42 || got.DisplayOrder != 0 {
		t.Fatalf("stored status/user/order: %q/%d/%d, want pending/42/0", got.Status, got.UserID, got.DisplayOrder)
	}
	if got.Title != "Before the Licence degree" || got.Items[0].Text != "DELF" {
		t.Fatalf("not trimmed: title %q, first item %q", got.Title, got.Items[0].Text)
	}
}

func TestChecklistSubmitRejectsAMissingStudent(t *testing.T) {
	repo := &fakeChecklistRepo{}
	if err := NewChecklistService(repo).Submit(context.Background(), validChecklist(), 0); !errors.Is(err, errs.ErrUserNotFound) {
		t.Fatalf("err = %v, want ErrUserNotFound", err)
	}
	if len(repo.created) != 0 {
		t.Fatal("nothing should be stored")
	}
}

func TestChecklistValidation(t *testing.T) {
	many := func(n int) []models.ChecklistItem {
		items := make([]models.ChecklistItem, n)
		for i := range items {
			items[i] = models.ChecklistItem{Text: "item"}
		}
		return items
	}
	tests := []struct {
		name   string
		mutate func(c *models.Checklist)
		want   error
	}{
		{"missing title", func(c *models.Checklist) { c.Title = "   " }, errs.ErrChecklistTitleRequired},
		{"title too long", func(c *models.Checklist) { c.Title = strings.Repeat("é", 121) }, errs.ErrChecklistTooLong},
		{"title at the limit is fine", func(c *models.Checklist) { c.Title = strings.Repeat("é", 120) }, nil},
		{"description too long", func(c *models.Checklist) { c.Description = strings.Repeat("x", 1001) }, errs.ErrChecklistTooLong},
		{"no items", func(c *models.Checklist) { c.Items = nil }, errs.ErrChecklistInvalidItems},
		{"31 items", func(c *models.Checklist) { c.Items = many(31) }, errs.ErrChecklistInvalidItems},
		{"30 items is fine", func(c *models.Checklist) { c.Items = many(30) }, nil},
		{"item without text", func(c *models.Checklist) { c.Items[0].Text = "  " }, errs.ErrChecklistInvalidItems},
		{"item too long", func(c *models.Checklist) { c.Items[0].Text = strings.Repeat("x", 301) }, errs.ErrChecklistTooLong},
		{"note too long", func(c *models.Checklist) { c.Items[0].Note = strings.Repeat("x", 301) }, errs.ErrChecklistTooLong},
		{"javascript link", func(c *models.Checklist) { c.Items[0].URL = "javascript:alert(1)" }, errs.ErrChecklistInvalidItems},
		{"relative link", func(c *models.Checklist) { c.Items[0].URL = "/course/NFP107" }, errs.ErrChecklistInvalidItems},
		{"link too long", func(c *models.Checklist) { c.Items[0].URL = "https://example.com/" + strings.Repeat("a", 500) }, errs.ErrChecklistTooLong},
		{"child without text", func(c *models.Checklist) { c.Items[1].Children[0].Text = "" }, errs.ErrChecklistInvalidItems},
		{"bad child link", func(c *models.Checklist) { c.Items[1].Children[0].URL = "ftp://example.com/x" }, errs.ErrChecklistInvalidItems},
		{"31 children", func(c *models.Checklist) { c.Items[1].Children = many(31) }, errs.ErrChecklistInvalidItems},
		{"third level", func(c *models.Checklist) {
			c.Items[1].Children[0].Children = []models.ChecklistItem{{Text: "too deep"}}
		}, errs.ErrChecklistInvalidItems},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			c := validChecklist()
			tt.mutate(&c)
			err := NewChecklistService(&fakeChecklistRepo{}).Submit(context.Background(), c, 42)
			if !errors.Is(err, tt.want) || (tt.want == nil && err != nil) {
				t.Fatalf("err = %v, want %v", err, tt.want)
			}
		})
	}
}

func TestChecklistCreateByAdmin(t *testing.T) {
	t.Run("published by default, never attributed to a student", func(t *testing.T) {
		repo := &fakeChecklistRepo{}
		c := validChecklist()
		c.UserID = 7
		if err := NewChecklistService(repo).Create(context.Background(), c); err != nil {
			t.Fatalf("Create: %v", err)
		}
		if got := repo.created[0]; got.Status != "approved" || got.UserID != 0 {
			t.Fatalf("status/user: %q/%d, want approved/0", got.Status, got.UserID)
		}
	})

	t.Run("keeps an explicit pending status", func(t *testing.T) {
		repo := &fakeChecklistRepo{}
		c := validChecklist()
		c.Status = "pending"
		if err := NewChecklistService(repo).Create(context.Background(), c); err != nil {
			t.Fatalf("Create: %v", err)
		}
		if repo.created[0].Status != "pending" {
			t.Fatalf("status = %q, want pending", repo.created[0].Status)
		}
	})

	t.Run("rejects an unknown status", func(t *testing.T) {
		c := validChecklist()
		c.Status = "live"
		if err := NewChecklistService(&fakeChecklistRepo{}).Create(context.Background(), c); !errors.Is(err, errs.ErrChecklistInvalidStatus) {
			t.Fatalf("err = %v", err)
		}
	})

	t.Run("wraps a repository failure", func(t *testing.T) {
		repo := &fakeChecklistRepo{err: errs.ErrDatabaseDown}
		if err := NewChecklistService(repo).Create(context.Background(), validChecklist()); !errors.Is(err, errs.ErrDatabaseDown) {
			t.Fatalf("err = %v", err)
		}
	})
}

func TestChecklistUpdate(t *testing.T) {
	stored := validChecklist()
	stored.ID, stored.Status, stored.UserID = 5, "pending", 42
	newRepo := func() *fakeChecklistRepo { return &fakeChecklistRepo{stored: map[int]models.Checklist{5: stored}} }
	str := func(s string) *string { return &s }

	t.Run("approving keeps everything else", func(t *testing.T) {
		repo := newRepo()
		if err := NewChecklistService(repo).Update(context.Background(), models.ChecklistPatch{Status: str("approved")}, "5"); err != nil {
			t.Fatalf("Update: %v", err)
		}
		want := stored
		want.Status = "approved"
		if repo.updatedID != 5 || !reflect.DeepEqual(repo.updated, want) {
			t.Fatalf("updated %d %+v, want %+v", repo.updatedID, repo.updated, want)
		}
	})

	t.Run("edits are trimmed and validated", func(t *testing.T) {
		repo := newRepo()
		items := []models.ChecklistItem{{Text: "  DELF B2 "}}
		order := 2
		patch := models.ChecklistPatch{Title: str(" Before the Master degree "), Items: &items, DisplayOrder: &order}
		if err := NewChecklistService(repo).Update(context.Background(), patch, "5"); err != nil {
			t.Fatalf("Update: %v", err)
		}
		if repo.updated.Title != "Before the Master degree" || repo.updated.Items[0].Text != "DELF B2" || repo.updated.DisplayOrder != 2 {
			t.Fatalf("updated %+v", repo.updated)
		}
	})

	for _, tt := range []struct {
		name  string
		patch models.ChecklistPatch
		id    string
		want  error
	}{
		{"empty patch", models.ChecklistPatch{}, "5", errs.ErrChecklistPatchEmpty},
		{"bad id", models.ChecklistPatch{Status: str("approved")}, "abc", errs.ErrChecklistInvalidID},
		{"zero id", models.ChecklistPatch{Status: str("approved")}, "0", errs.ErrChecklistInvalidID},
		{"unknown id", models.ChecklistPatch{Status: str("approved")}, "6", errs.ErrChecklistNotFound},
		{"bad status", models.ChecklistPatch{Status: str("live")}, "5", errs.ErrChecklistInvalidStatus},
		{"edit leaves no items", models.ChecklistPatch{Items: &[]models.ChecklistItem{}}, "5", errs.ErrChecklistInvalidItems},
		{"edit blanks the title", models.ChecklistPatch{Title: str(" ")}, "5", errs.ErrChecklistTitleRequired},
		{"negative order", models.ChecklistPatch{DisplayOrder: intPtr(-1)}, "5", errs.ErrChecklistInvalidOrder},
		{"order past 9999", models.ChecklistPatch{DisplayOrder: intPtr(10000)}, "5", errs.ErrChecklistInvalidOrder},
		{"order past Postgres integer", models.ChecklistPatch{DisplayOrder: intPtr(1 << 40)}, "5", errs.ErrChecklistInvalidOrder},
	} {
		t.Run(tt.name, func(t *testing.T) {
			repo := newRepo()
			if err := NewChecklistService(repo).Update(context.Background(), tt.patch, tt.id); !errors.Is(err, tt.want) {
				t.Fatalf("err = %v, want %v", err, tt.want)
			}
			if repo.updatedID != 0 {
				t.Fatal("nothing should be written")
			}
		})
	}
}

func TestChecklistListPublicHidesReviewDetails(t *testing.T) {
	repo := &fakeChecklistRepo{approved: []models.Checklist{{ID: 1, Title: "T", Status: "approved", UserID: 42, CreatedAt: "2026-12-01", UpdatedAt: "2026-12-02"}}}
	got, err := NewChecklistService(repo).ListPublic(context.Background())
	if err != nil {
		t.Fatalf("ListPublic: %v", err)
	}
	if got[0].UserID != 0 || got[0].Status != "" || got[0].CreatedAt != "" || got[0].UpdatedAt != "2026-12-02" {
		t.Fatalf("got %+v", got[0])
	}
}

func TestChecklistListForAdmin(t *testing.T) {
	t.Run("passes trimmed filters", func(t *testing.T) {
		repo := &fakeChecklistRepo{}
		if _, err := NewChecklistService(repo).List(context.Background(), 11, 20, "  delf ", " pending "); err != nil {
			t.Fatalf("List: %v", err)
		}
		if repo.listArgs.limit != 11 || repo.listArgs.offset != 20 || repo.listArgs.q != "delf" || repo.listArgs.status != "pending" {
			t.Fatalf("args %+v", repo.listArgs)
		}
	})

	for _, tt := range []struct {
		name          string
		limit, offset int
		status        string
		want          error
	}{
		{"zero limit", 0, 0, "", errs.ErrInvalidParams},
		{"limit over 100", 101, 0, "", errs.ErrInvalidParams},
		{"negative offset", 10, -1, "", errs.ErrInvalidParams},
		{"unknown status", 10, 0, "live", errs.ErrChecklistInvalidStatus},
	} {
		t.Run(tt.name, func(t *testing.T) {
			if _, err := NewChecklistService(&fakeChecklistRepo{}).List(context.Background(), tt.limit, tt.offset, "", tt.status); !errors.Is(err, tt.want) {
				t.Fatalf("err = %v, want %v", err, tt.want)
			}
		})
	}
}

func TestChecklistDelete(t *testing.T) {
	repo := &fakeChecklistRepo{}
	if err := NewChecklistService(repo).Delete(context.Background(), " 9 "); err != nil || repo.deletedID != 9 {
		t.Fatalf("err %v, deleted %d", err, repo.deletedID)
	}
	if err := NewChecklistService(repo).Delete(context.Background(), "x"); !errors.Is(err, errs.ErrChecklistInvalidID) {
		t.Fatalf("err = %v", err)
	}
}

func TestChecklistCreateOrderRange(t *testing.T) {
	for _, tt := range []struct {
		order int
		want  error
	}{
		{0, nil},
		{9999, nil},
		{-1, errs.ErrChecklistInvalidOrder},
		{10000, errs.ErrChecklistInvalidOrder},
	} {
		t.Run(strconv.Itoa(tt.order), func(t *testing.T) {
			c := validChecklist()
			c.DisplayOrder = tt.order
			err := NewChecklistService(&fakeChecklistRepo{}).Create(context.Background(), c)
			if !errors.Is(err, tt.want) || (tt.want == nil && err != nil) {
				t.Fatalf("err = %v, want %v", err, tt.want)
			}
		})
	}
}
