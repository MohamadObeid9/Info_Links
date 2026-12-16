package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"

	"infolinks-backend/internal/errs"
	"infolinks-backend/internal/models"
)

type postgresChecklistRepository struct {
	db *sql.DB
}

func NewPostgresChecklistRepository(db *sql.DB) ChecklistRepository {
	return &postgresChecklistRepository{db: db}
}

func scanChecklist(row interface {
	Scan(dest ...any) error
}) (models.Checklist, error) {
	var c models.Checklist
	var items []byte
	if err := row.Scan(&c.ID, &c.Title, &c.Description, &items, &c.Status, &c.DisplayOrder, &c.UserID, &c.CreatedAt, &c.UpdatedAt); err != nil {
		return models.Checklist{}, err
	}
	c.Items = []models.ChecklistItem{}
	if len(items) > 0 {
		if err := json.Unmarshal(items, &c.Items); err != nil {
			return models.Checklist{}, fmt.Errorf("unmarshal checklist items: %w", err)
		}
	}
	return c, nil
}

func (r *postgresChecklistRepository) queryChecklists(ctx context.Context, query string, args ...any) ([]models.Checklist, error) {
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	checklists := []models.Checklist{}
	for rows.Next() {
		c, err := scanChecklist(rows)
		if err != nil {
			return nil, fmt.Errorf("scan checklist: %w", err)
		}
		checklists = append(checklists, c)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("checklist rows: %w", err)
	}
	return checklists, nil
}

func (r *postgresChecklistRepository) ListApproved(ctx context.Context) ([]models.Checklist, error) {
	checklists, err := r.queryChecklists(ctx, listApprovedChecklistsQuery)
	if err != nil {
		return nil, fmt.Errorf("list approved checklists: %w", err)
	}
	return checklists, nil
}

func (r *postgresChecklistRepository) List(ctx context.Context, limit int, offset int, q string, status string) ([]models.Checklist, error) {
	query, args := buildFilteredListQuery(listQueries{
		withQ:       listChecklistsWithQQuery,
		noFilter:    listChecklistsNoFilterQuery,
		withStatus:  listChecklistsWithStatusQuery,
		withQStatus: listChecklistsWithQStatusQuery,
	}, limit, offset, q, status)
	checklists, err := r.queryChecklists(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("list checklists: %w", err)
	}
	return checklists, nil
}

func (r *postgresChecklistRepository) Get(ctx context.Context, id int) (models.Checklist, error) {
	c, err := scanChecklist(r.db.QueryRowContext(ctx, getChecklistByIDQuery, id))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return models.Checklist{}, errs.ErrChecklistNotFound
		}
		return models.Checklist{}, fmt.Errorf("get checklist: %w", err)
	}
	return c, nil
}

func (r *postgresChecklistRepository) Create(ctx context.Context, c models.Checklist) (int, error) {
	items, err := marshalChecklistItems(c.Items)
	if err != nil {
		return 0, err
	}
	var userID sql.NullInt64
	if c.UserID > 0 {
		userID = sql.NullInt64{Int64: int64(c.UserID), Valid: true}
	}
	var id int
	if err := r.db.QueryRowContext(ctx, insertChecklistQuery,
		c.Title, c.Description, items, c.Status, c.DisplayOrder, userID,
	).Scan(&id); err != nil {
		if err = asMissingUser(err); errors.Is(err, errs.ErrUserNotFound) {
			return 0, err
		}
		return 0, fmt.Errorf("insert checklist: %w", err)
	}
	return id, nil
}

func (r *postgresChecklistRepository) Update(ctx context.Context, c models.Checklist, id int) error {
	items, err := marshalChecklistItems(c.Items)
	if err != nil {
		return err
	}
	resp, err := r.db.ExecContext(ctx, updateChecklistQuery, c.Title, c.Description, items, c.Status, c.DisplayOrder, id)
	if err != nil {
		return fmt.Errorf("update checklist: %w", err)
	}
	affected, err := resp.RowsAffected()
	if err != nil {
		return fmt.Errorf("update checklist rows affected: %w", err)
	}
	if affected == 0 {
		return errs.ErrChecklistNotFound
	}
	return nil
}

func (r *postgresChecklistRepository) Delete(ctx context.Context, id int) error {
	resp, err := r.db.ExecContext(ctx, deleteChecklistQuery, id)
	if err != nil {
		return fmt.Errorf("delete checklist: %w", err)
	}
	affected, err := resp.RowsAffected()
	if err != nil {
		return fmt.Errorf("delete checklist rows affected: %w", err)
	}
	if affected == 0 {
		return errs.ErrChecklistNotFound
	}
	return nil
}

func marshalChecklistItems(items []models.ChecklistItem) (string, error) {
	if items == nil {
		items = []models.ChecklistItem{}
	}
	b, err := json.Marshal(items)
	if err != nil {
		return "", fmt.Errorf("marshal checklist items: %w", err)
	}
	return string(b), nil
}
