package api

import (
	"errors"
	"net/http"
	"strings"

	"infolinks-backend/internal/errs"
	"infolinks-backend/internal/models"
)

func (h *Handler) handleGetChecklists(w http.ResponseWriter, r *http.Request) {
	checklists, err := h.checklistService.ListPublic(r.Context())
	if err != nil {
		h.LoggerWithID(r).Error("get checklists failed", "error", err)
		writeJSONError(w, r, http.StatusInternalServerError, "Internal server error")
		return
	}
	writeJSON(w, http.StatusOK, checklists)
}

func (h *Handler) handlePostChecklist(w http.ResponseWriter, r *http.Request) {
	userID, ok := requireUserID(w, r)
	if !ok {
		return
	}

	var checklist models.Checklist
	if !decodeJSONBody(w, r, &checklist) {
		return
	}
	if err := h.checklistService.Submit(r.Context(), checklist, userID); err != nil {
		if writeIfMissingUser(w, r, err) {
			return
		}
		mapChecklistWriteErr(h, w, r, err, "submit checklist failed")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"status": "pending"})
}

func (h *Handler) handleAdminGetChecklists(w http.ResponseWriter, r *http.Request) {
	limit, offset, q := parsePaginationParams(r, 25)
	status := strings.TrimSpace(r.URL.Query().Get("status"))

	checklists, err := h.checklistService.List(r.Context(), limit, offset, q, status)
	if err != nil {
		mapListChecklistsErr(h, w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, checklists)
}

func (h *Handler) handleAdminPostChecklist(w http.ResponseWriter, r *http.Request) {
	var checklist models.Checklist
	if !decodeJSONBody(w, r, &checklist) {
		return
	}
	if err := h.checklistService.Create(r.Context(), checklist); err != nil {
		mapChecklistWriteErr(h, w, r, err, "create checklist failed")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"status": "ok"})
}

func (h *Handler) handleAdminPatchChecklist(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	var patch models.ChecklistPatch
	if !decodeJSONBody(w, r, &patch) {
		return
	}
	if err := h.checklistService.Update(r.Context(), patch, idStr); err != nil {
		mapChecklistWriteErr(h, w, r, err, "update checklist failed")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) handleAdminDeleteChecklist(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	if err := h.checklistService.Delete(r.Context(), idStr); err != nil {
		mapChecklistWriteErr(h, w, r, err, "delete checklist failed")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func mapChecklistWriteErr(h *Handler, w http.ResponseWriter, r *http.Request, err error, logMsg string) {
	switch {
	case errors.Is(err, errs.ErrChecklistInvalidID):
		writeJSONError(w, r, http.StatusBadRequest, "Invalid checklist id")
	case errors.Is(err, errs.ErrChecklistNotFound):
		writeJSONError(w, r, http.StatusNotFound, "Checklist not found")
	case errors.Is(err, errs.ErrChecklistTitleRequired):
		writeJSONError(w, r, http.StatusBadRequest, "Checklist title is required")
	case errors.Is(err, errs.ErrChecklistTooLong):
		writeJSONError(w, r, http.StatusBadRequest, "Title is limited to 120 characters, the description to 1000 and each item to 300")
	case errors.Is(err, errs.ErrChecklistInvalidItems):
		writeJSONError(w, r, http.StatusBadRequest, "A checklist needs 1-30 items with text (up to 30 sub-items each) and links must start with http:// or https://")
	case errors.Is(err, errs.ErrChecklistInvalidStatus):
		writeJSONError(w, r, http.StatusBadRequest, "Status must be pending, approved, or rejected")
	case errors.Is(err, errs.ErrChecklistInvalidOrder):
		writeJSONError(w, r, http.StatusBadRequest, "Order must be a whole number from 0 to 9999")
	case errors.Is(err, errs.ErrChecklistPatchEmpty):
		writeJSONError(w, r, http.StatusBadRequest, "Checklist update has no fields")
	default:
		h.LoggerWithID(r).Error(logMsg, "error", err)
		writeJSONError(w, r, http.StatusInternalServerError, "Internal server error")
	}
}

func mapListChecklistsErr(h *Handler, w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, errs.ErrInvalidParams):
		writeJSONError(w, r, http.StatusBadRequest, "Limit should be between 1-100 and offset >= 0")
	case errors.Is(err, errs.ErrChecklistInvalidStatus):
		writeJSONError(w, r, http.StatusBadRequest, "Status must be pending, approved, or rejected")
	default:
		h.LoggerWithID(r).Error("list checklists failed", "error", err)
		writeJSONError(w, r, http.StatusInternalServerError, "Internal server error")
	}
}
