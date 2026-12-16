package service

import (
	"context"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"unicode/utf8"

	"infolinks-backend/internal/errs"
	"infolinks-backend/internal/models"
	"infolinks-backend/internal/repository"
)

const (
	checklistMaxTitle       = 120
	checklistMaxDescription = 1000
	checklistMaxItems       = 30
	checklistMaxChildren    = 30
	checklistMaxText        = 300
	checklistMaxURL         = 500
	checklistMaxOrder       = 9999
)

const (
	checklistPending  = "pending"
	checklistApproved = "approved"
	checklistRejected = "rejected"
)

type ChecklistService struct {
	repo repository.ChecklistRepository
}

func NewChecklistService(repo repository.ChecklistRepository) *ChecklistService {
	return &ChecklistService{repo: repo}
}

func (s *ChecklistService) ListPublic(ctx context.Context) ([]models.Checklist, error) {
	checklists, err := s.repo.ListApproved(ctx)
	if err != nil {
		return nil, fmt.Errorf("list public checklists: %w", err)
	}
	for i := range checklists {
		checklists[i].UserID = 0
		checklists[i].Status = ""
		checklists[i].CreatedAt = ""
	}
	return checklists, nil
}

func (s *ChecklistService) List(ctx context.Context, limit int, offset int, q string, status string) ([]models.Checklist, error) {
	if limit <= 0 || limit > 100 || offset < 0 {
		return nil, errs.ErrInvalidParams
	}
	status = strings.TrimSpace(status)
	if status != "" && !isValidChecklistStatus(status) {
		return nil, errs.ErrChecklistInvalidStatus
	}
	checklists, err := s.repo.List(ctx, limit, offset, strings.TrimSpace(q), status)
	if err != nil {
		return nil, fmt.Errorf("list checklists: %w", err)
	}
	return checklists, nil
}

func (s *ChecklistService) Submit(ctx context.Context, c models.Checklist, userID int) error {
	if userID <= 0 {
		return errs.ErrUserNotFound
	}
	c = normalizeChecklist(c)
	if err := validateChecklist(c); err != nil {
		return err
	}
	c.UserID = userID
	c.Status = checklistPending
	c.DisplayOrder = 0
	if _, err := s.repo.Create(ctx, c); err != nil {
		return fmt.Errorf("submit checklist: %w", err)
	}
	return nil
}

func (s *ChecklistService) Create(ctx context.Context, c models.Checklist) error {
	c = normalizeChecklist(c)
	if c.Status == "" {
		c.Status = checklistApproved
	}
	if !isValidChecklistStatus(c.Status) {
		return errs.ErrChecklistInvalidStatus
	}
	if err := validateChecklist(c); err != nil {
		return err
	}
	c.UserID = 0
	if _, err := s.repo.Create(ctx, c); err != nil {
		return fmt.Errorf("create checklist: %w", err)
	}
	return nil
}

func (s *ChecklistService) Update(ctx context.Context, patch models.ChecklistPatch, idStr string) error {
	id, err := parseChecklistID(idStr)
	if err != nil {
		return err
	}
	if patch.Title == nil && patch.Description == nil && patch.Items == nil && patch.Status == nil && patch.DisplayOrder == nil {
		return errs.ErrChecklistPatchEmpty
	}
	existing, err := s.repo.Get(ctx, id)
	if err != nil {
		return fmt.Errorf("update checklist: %w", err)
	}

	merged := existing
	if patch.Title != nil {
		merged.Title = *patch.Title
	}
	if patch.Description != nil {
		merged.Description = *patch.Description
	}
	if patch.Items != nil {
		merged.Items = *patch.Items
	}
	if patch.Status != nil {
		merged.Status = strings.TrimSpace(*patch.Status)
		if !isValidChecklistStatus(merged.Status) {
			return errs.ErrChecklistInvalidStatus
		}
	}
	if patch.DisplayOrder != nil {
		merged.DisplayOrder = *patch.DisplayOrder
	}

	merged = normalizeChecklist(merged)
	if err := validateChecklist(merged); err != nil {
		return err
	}
	if err := s.repo.Update(ctx, merged, id); err != nil {
		return fmt.Errorf("update checklist: %w", err)
	}
	return nil
}

func (s *ChecklistService) Delete(ctx context.Context, idStr string) error {
	id, err := parseChecklistID(idStr)
	if err != nil {
		return err
	}
	if err := s.repo.Delete(ctx, id); err != nil {
		return fmt.Errorf("delete checklist: %w", err)
	}
	return nil
}

func normalizeChecklist(c models.Checklist) models.Checklist {
	c.Title = strings.TrimSpace(c.Title)
	c.Description = strings.TrimSpace(c.Description)
	c.Status = strings.TrimSpace(c.Status)
	c.Items = normalizeChecklistItems(c.Items)
	return c
}

func normalizeChecklistItems(items []models.ChecklistItem) []models.ChecklistItem {
	if items == nil {
		return nil
	}
	out := make([]models.ChecklistItem, len(items))
	for i, item := range items {
		out[i] = models.ChecklistItem{
			Text:     strings.TrimSpace(item.Text),
			URL:      strings.TrimSpace(item.URL),
			Note:     strings.TrimSpace(item.Note),
			Children: normalizeChecklistItems(item.Children),
		}
	}
	return out
}

func validateChecklist(c models.Checklist) error {
	if c.Title == "" {
		return errs.ErrChecklistTitleRequired
	}
	if utf8.RuneCountInString(c.Title) > checklistMaxTitle || utf8.RuneCountInString(c.Description) > checklistMaxDescription {
		return errs.ErrChecklistTooLong
	}
	if c.DisplayOrder < 0 || c.DisplayOrder > checklistMaxOrder {
		return errs.ErrChecklistInvalidOrder
	}
	if len(c.Items) == 0 || len(c.Items) > checklistMaxItems {
		return errs.ErrChecklistInvalidItems
	}
	for _, item := range c.Items {
		if err := validateChecklistItem(item); err != nil {
			return err
		}
		if len(item.Children) > checklistMaxChildren {
			return errs.ErrChecklistInvalidItems
		}
		for _, child := range item.Children {
			if len(child.Children) > 0 {
				return errs.ErrChecklistInvalidItems
			}
			if err := validateChecklistItem(child); err != nil {
				return err
			}
		}
	}
	return nil
}

func validateChecklistItem(item models.ChecklistItem) error {
	if item.Text == "" {
		return errs.ErrChecklistInvalidItems
	}
	if utf8.RuneCountInString(item.Text) > checklistMaxText || utf8.RuneCountInString(item.Note) > checklistMaxText ||
		len(item.URL) > checklistMaxURL {
		return errs.ErrChecklistTooLong
	}
	if item.URL != "" && !isHTTPURL(item.URL) {
		return errs.ErrChecklistInvalidItems
	}
	return nil
}

func isHTTPURL(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	return (u.Scheme == "http" || u.Scheme == "https") && u.Host != ""
}

func isValidChecklistStatus(status string) bool {
	return status == checklistPending || status == checklistApproved || status == checklistRejected
}

func parseChecklistID(idStr string) (int, error) {
	id, err := strconv.Atoi(strings.TrimSpace(idStr))
	if err != nil || id <= 0 {
		return 0, errs.ErrChecklistInvalidID
	}
	return id, nil
}
