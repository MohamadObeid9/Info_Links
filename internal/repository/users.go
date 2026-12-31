package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"infolinks-backend/internal/errs"
	"infolinks-backend/internal/models"

	"github.com/jackc/pgx/v5/pgconn"
)

const (
	uniqueViolationCode     = "23505"
	foreignKeyViolationCode = "23503"
)

type postgresUserRepository struct {
	db *sql.DB
}

func NewPostgresUserRepository(db *sql.DB) UserRepository {
	return &postgresUserRepository{db: db}
}

func (r *postgresUserRepository) CreateGuest(ctx context.Context) (int, error) {
	var id int
	if err := r.db.QueryRowContext(ctx, insertNewGuestQuery).Scan(&id); err != nil {
		return 0, fmt.Errorf("create guest: %w", err)
	}
	return id, nil
}

func (r *postgresUserRepository) ClaimGuest(ctx context.Context, guestID int, u models.User) (models.User, error) {
	user, err := scanUser(r.db.QueryRowContext(ctx, claimGuestQuery, u.FirstName, u.LastName, u.Number, guestID))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return models.User{}, errs.ErrUserGuestNotFound
		}
		if isUniqueViolation(err) {
			return models.User{}, errs.ErrUsernameTaken
		}
		return models.User{}, fmt.Errorf("claim guest: %w", err)
	}
	return user, nil
}

// AdoptGuest moves a guest's activity onto an existing student, then deletes
// the guest row. Callers must reassign before delete: page_views cascade.
func (r *postgresUserRepository) AdoptGuest(ctx context.Context, guestID int, userID int) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin adopt guest: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	var locked int
	if err := tx.QueryRowContext(ctx, lockGuestForAdoptQuery, guestID).Scan(&locked); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return errs.ErrUserGuestNotFound
		}
		return fmt.Errorf("lock guest: %w", err)
	}

	for _, q := range []string{
		reassignPageViewsQuery,
		reassignLinkClicksQuery,
		reassignReportsQuery,
		reassignContributionsQuery,
		reassignFeedbackQuery,
		reassignFavoriteEventsQuery,
		reassignSearchEventsQuery,
		reassignBrowseEventsQuery,
		reassignServiceClicksQuery,
		reassignPwaInstallEventsQuery,
	} {
		if _, err := tx.ExecContext(ctx, q, guestID, userID); err != nil {
			return fmt.Errorf("reassign guest activity: %w", err)
		}
	}

	if _, err := tx.ExecContext(ctx, deleteGuestQuery, guestID); err != nil {
		return fmt.Errorf("delete guest: %w", err)
	}
	if _, err := tx.ExecContext(ctx, touchLastSeenQuery, userID); err != nil {
		return fmt.Errorf("touch last seen: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit adopt guest: %w", err)
	}
	return nil
}

// DeleteStaleGuests removes unclaimed guests whose last_seen_at is older than
// the cutoff. Related analytics rows cascade; registered students are never matched.
func (r *postgresUserRepository) DeleteStaleGuests(ctx context.Context, olderThan time.Time) (int64, error) {
	res, err := r.db.ExecContext(ctx, deleteStaleGuestsQuery, olderThan)
	if err != nil {
		return 0, fmt.Errorf("delete stale guests: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return 0, fmt.Errorf("delete stale guests rows affected: %w", err)
	}
	return n, nil
}

func (r *postgresUserRepository) CreateUser(ctx context.Context, u models.User) (models.User, error) {
	user, err := scanUser(r.db.QueryRowContext(ctx, insertNewUserQuery, u.FirstName, u.LastName, u.Number))
	if err != nil {
		if isUniqueViolation(err) {
			return models.User{}, errs.ErrUsernameTaken
		}
		return models.User{}, fmt.Errorf("create user: %w", err)
	}
	return user, nil
}

func (r *postgresUserRepository) GetByID(ctx context.Context, id int) (models.User, error) {
	user, err := scanUser(r.db.QueryRowContext(ctx, getUserByIDQuery, id))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return models.User{}, errs.ErrUserNotFound
		}
		return models.User{}, fmt.Errorf("get user by id: %w", err)
	}
	return user, nil
}

func (r *postgresUserRepository) NameExists(ctx context.Context, firstName string, lastName string) (bool, error) {
	var exists bool
	if err := r.db.QueryRowContext(ctx, nameExistsQuery, firstName, lastName).Scan(&exists); err != nil {
		return false, fmt.Errorf("name exists: %w", err)
	}
	return exists, nil
}

func (r *postgresUserRepository) GetByCredentials(ctx context.Context, u models.User) (models.User, error) {
	user, err := scanUser(r.db.QueryRowContext(ctx, getUserByCredentialsQuery, u.FirstName, u.LastName, u.Number))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return models.User{}, errs.ErrUserNotFound
		}
		return models.User{}, fmt.Errorf("get user by credentials: %w", err)
	}
	return user, nil
}

// UpdatePreferences stores a user's language and theme; an empty value is left unchanged.
func (r *postgresUserRepository) UpdatePreferences(ctx context.Context, userID int, lang string, theme string) (models.User, error) {
	user, err := scanUser(r.db.QueryRowContext(ctx, updateUserPreferencesQuery, userID, lang, theme))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return models.User{}, errs.ErrUserNotFound
		}
		return models.User{}, fmt.Errorf("update user preferences: %w", err)
	}
	return user, nil
}

func (r *postgresUserRepository) AddFavorite(ctx context.Context, userID int, courseID int) error {
	return r.toggleFavorite(ctx, userID, courseID, addFavoriteQuery, "added")
}

func (r *postgresUserRepository) RemoveFavorite(ctx context.Context, userID int, courseID int) error {
	return r.toggleFavorite(ctx, userID, courseID, removeFavoriteQuery, "removed")
}

// toggleFavorite keeps the live favorites array and the event history in sync by
// writing both in one transaction. A toggle that changes nothing writes no event.
func (r *postgresUserRepository) toggleFavorite(ctx context.Context, userID int, courseID int, updateQuery string, action string) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin favorite tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	res, err := tx.ExecContext(ctx, updateQuery, userID, courseID)
	if err != nil {
		return fmt.Errorf("update favorite course ids: %w", err)
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("update favorite course ids rows affected: %w", err)
	}
	if affected == 0 {
		return nil
	}

	if _, err := tx.ExecContext(ctx, insertFavoriteEventQuery, userID, courseID, action); err != nil {
		if isForeignKeyViolation(err) {
			return errs.ErrCourseNotFound
		}
		return fmt.Errorf("insert favorite event: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit favorite tx: %w", err)
	}
	return nil
}

// ── Admin Queries ───────────────────────────────────────────────────────────

func (r *postgresUserRepository) ListStudents(ctx context.Context, params StudentListParams) ([]models.UserListItem, error) {
	orderBy, err := studentOrderBySQL(params.Sort, params.Order)
	if err != nil {
		return nil, err
	}

	query := listStudentsBaseQuery
	args := []any{}
	if params.Q != "" {
		query += ` AND (u.first_name ILIKE $1 OR u.last_name ILIKE $1)`
		args = append(args, "%"+params.Q+"%")
	}
	limitPlaceholder := len(args) + 1
	offsetPlaceholder := len(args) + 2
	query += orderBy + listStudentsLimitSQL + fmt.Sprintf("$%d OFFSET $%d", limitPlaceholder, offsetPlaceholder)
	args = append(args, params.Limit, params.Offset)

	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("list students query: %w", err)
	}
	defer func() { _ = rows.Close() }()

	students := []models.UserListItem{}
	for rows.Next() {
		var s models.UserListItem
		if err := rows.Scan(&s.ID, &s.FirstName, &s.LastName, &s.Number, &s.CreatedAt, &s.LastSeenAt, &s.VisitCount, &s.ClickCount, &s.FavoriteCount); err != nil {
			return nil, fmt.Errorf("list students rows scan: %w", err)
		}
		s.Handle = models.UserHandle(s.FirstName, s.LastName, s.Number, s.ID)
		students = append(students, s)
	}

	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("list students rows err: %w", err)
	}
	return students, nil
}

// studentOrderBySQL returns a safe ORDER BY clause. sort/order must already be
// normalized; unknown values are rejected so nothing user-controlled is inlined.
func studentOrderBySQL(sort, order string) (string, error) {
	dir := "ASC"
	if order == "desc" {
		dir = "DESC"
	} else if order != "asc" && order != "" {
		return "", errs.ErrUserInvalidOrder
	}

	switch sort {
	case "", "name":
		return fmt.Sprintf(" ORDER BY u.first_name %s, u.last_name %s, u.number %s, u.id ASC", dir, dir, dir), nil
	case "first_seen":
		return fmt.Sprintf(" ORDER BY u.created_at %s, u.id ASC", dir), nil
	case "last_seen":
		return fmt.Sprintf(" ORDER BY u.last_seen_at %s, u.id ASC", dir), nil
	case "visits":
		return fmt.Sprintf(" ORDER BY visit_count %s, u.first_name ASC, u.id ASC", dir), nil
	case "clicks":
		return fmt.Sprintf(" ORDER BY click_count %s, u.first_name ASC, u.id ASC", dir), nil
	case "favorites":
		return fmt.Sprintf(" ORDER BY favorite_count %s, u.first_name ASC, u.id ASC", dir), nil
	default:
		return "", errs.ErrUserInvalidSort
	}
}

// DeleteStudents removes registered students by id. Analytics rows cascade;
// submission tables keep the row with a null user_id.
func (r *postgresUserRepository) DeleteStudents(ctx context.Context, ids []int) (int64, error) {
	if len(ids) == 0 {
		return 0, nil
	}

	placeholders := make([]string, len(ids))
	args := make([]any, len(ids))
	for i, id := range ids {
		placeholders[i] = fmt.Sprintf("$%d", i+1)
		args[i] = id
	}
	q := fmt.Sprintf(deleteStudentsQuery, strings.Join(placeholders, ","))

	res, err := r.db.ExecContext(ctx, q, args...)
	if err != nil {
		return 0, fmt.Errorf("delete students: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return 0, fmt.Errorf("delete students rows affected: %w", err)
	}
	return n, nil
}

func (r *postgresUserRepository) ListActivity(ctx context.Context, userID int, limit int, offset int) ([]models.UserActivityEvent, error) {
	rows, err := r.db.QueryContext(ctx, listUserTimelineQuery, userID, limit, offset)
	if err != nil {
		return nil, fmt.Errorf("list user activity query: %w", err)
	}
	defer func() { _ = rows.Close() }()

	events := []models.UserActivityEvent{}
	for rows.Next() {
		var e models.UserActivityEvent
		if err := rows.Scan(&e.Type, &e.At, &e.Summary, &e.RefID, &e.DeviceType); err != nil {
			return nil, fmt.Errorf("list user activity rows scan: %w", err)
		}
		events = append(events, e)
	}

	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("list user activity rows err: %w", err)
	}
	return events, nil
}

func (r *postgresUserRepository) GetLastDeviceType(ctx context.Context, userID int) (string, error) {
	var deviceType string
	err := r.db.QueryRowContext(ctx, getLastDeviceTypeQuery, userID).Scan(&deviceType)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return "", nil
		}
		return "", fmt.Errorf("get last device type: %w", err)
	}
	return deviceType, nil
}

// ── Helpers ─────────────────────────────────────────────────────────────────

type rowScanner interface {
	Scan(dest ...any) error
}

func scanUser(row rowScanner) (models.User, error) {
	var u models.User
	var favoriteIDs string
	if err := row.Scan(&u.ID, &u.FirstName, &u.LastName, &u.Number, &u.IsGuest, &favoriteIDs, &u.CreatedAt, &u.LastSeenAt, &u.PreferedLang, &u.PreferedTheme); err != nil {
		return models.User{}, err
	}

	u.FavoriteCourseIDs = []int{}
	if err := json.Unmarshal([]byte(favoriteIDs), &u.FavoriteCourseIDs); err != nil {
		return models.User{}, fmt.Errorf("decode favorite course ids: %w", err)
	}
	if u.FavoriteCourseIDs == nil {
		u.FavoriteCourseIDs = []int{}
	}
	u.Handle = models.UserHandle(u.FirstName, u.LastName, u.Number, u.ID)

	return u, nil
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == uniqueViolationCode
}

func isForeignKeyViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == foreignKeyViolationCode
}

// asMissingUser turns a foreign-key failure on users.id into ErrUserNotFound.
// Guest cleanup and student deletes leave a still-valid JWT for a row that is gone.
// Constraint names differ by table (page_views_user_id_fkey and the older page_views_users_id_fkey).
func asMissingUser(err error) error {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != foreignKeyViolationCode {
		return err
	}
	name := pgErr.ConstraintName
	if strings.HasSuffix(name, "_user_id_fkey") || strings.HasSuffix(name, "_users_id_fkey") {
		return errs.ErrUserNotFound
	}
	return err
}
