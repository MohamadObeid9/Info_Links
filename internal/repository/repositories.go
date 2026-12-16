package repository

import (
	"context"
	"time"

	"infolinks-backend/internal/models"
)

type ContentRepository interface {
	Get(ctx context.Context) ([]byte, error)
}

type UserRepository interface {
	CreateGuest(ctx context.Context) (int, error)
	CreateUser(ctx context.Context, u models.User) (models.User, error)
	ClaimGuest(ctx context.Context, guestID int, u models.User) (models.User, error)
	AdoptGuest(ctx context.Context, guestID int, userID int) error
	DeleteStaleGuests(ctx context.Context, olderThan time.Time) (int64, error)
	GetByID(ctx context.Context, id int) (models.User, error)
	GetByCredentials(ctx context.Context, u models.User) (models.User, error)
	NameExists(ctx context.Context, firstName string, lastName string) (bool, error)
	AddFavorite(ctx context.Context, userID int, courseID int) error
	RemoveFavorite(ctx context.Context, userID int, courseID int) error
	ListStudents(ctx context.Context, params StudentListParams) ([]models.UserListItem, error)
	DeleteStudents(ctx context.Context, ids []int) (int64, error)
	ListActivity(ctx context.Context, userID int, limit int, offset int) ([]models.UserActivityEvent, error)
	GetLastDeviceType(ctx context.Context, userID int) (string, error)
}

// StudentListParams is the admin students list filter, sort, and page.
type StudentListParams struct {
	Limit  int
	Offset int
	Q      string
	Sort   string // name, first_seen, last_seen, visits, clicks, favorites
	Order  string // asc or desc
}

type AnalyticsSummaryParams struct {
	Days           int
	VisitorsLimit  int
	VisitorsOffset int
	VisitorsSort   string // "clicks" or "name"
}

type AnalyticsRepository interface {
	GetSummary(ctx context.Context, params AnalyticsSummaryParams) (models.AnalyticsSummary, error)
	ListActors(ctx context.Context, kind, key string, since time.Time) (models.AnalyticsActorsResult, error)
	InsertSearch(ctx context.Context, userID int, query string) error
	InsertPwaInstall(ctx context.Context, userID int, deviceType string) error
}

type SEORepository interface {
	GetCoursePageByCode(ctx context.Context, code string) (*CoursePageData, error)
	ListCourseCodesForSitemap(ctx context.Context) ([]string, error)
	ListProgramsForSitemap(ctx context.Context, slugFn func(string) string) ([]ProgramSitemapEntry, error)
	ListCoursesIndex(ctx context.Context) ([]CourseIndexEntry, error)
	GetProgramBySlug(ctx context.Context, slug string, slugFn func(string) string) (*ProgramPageData, error)
}

type LinkClickRepository interface {
	List(ctx context.Context) ([]models.LinkClick, error)
	Create(ctx context.Context, lc models.LinkClick) error
}

type PageViewRepository interface {
	List(ctx context.Context) ([]models.PageView, error)
	Create(ctx context.Context, pv models.PageView) error
}

type LinkRepository interface {
	Delete(ctx context.Context, id int) error
	Create(ctx context.Context, link models.Link) error
	Update(ctx context.Context, link models.Link, id int) error
}

type ExtraSectionRepository interface {
	List(ctx context.Context) ([]models.ExtraSection, error)
	Create(ctx context.Context, section models.ExtraSection) error
	Update(ctx context.Context, section models.ExtraSection, id int) error
	Delete(ctx context.Context, id int) error
}

type ExtraLinkRepository interface {
	List(ctx context.Context) ([]models.ExtraLink, error)
	Create(ctx context.Context, link models.ExtraLink) error
	Update(ctx context.Context, link models.ExtraLink, id int) error
	Delete(ctx context.Context, id int) error
}

type CourseRepository interface {
	Delete(ctx context.Context, id int) error
	DeletePlacement(ctx context.Context, courseID, placementID int) error
	Create(ctx context.Context, course models.Course) error
	GetByID(ctx context.Context, id int) (models.Course, error)
	Update(ctx context.Context, course models.Course, id int) error
}

type ReportRepository interface {
	Delete(ctx context.Context, id int) error
	Create(ctx context.Context, report models.Report) error
	Update(ctx context.Context, status string, id int) error
	List(ctx context.Context, limit int, offset int, q string, status string) ([]models.Report, error)
}

type ContributionRepository interface {
	Delete(ctx context.Context, id int) error
	Update(ctx context.Context, status string, id int) error
	Create(ctx context.Context, contribution models.Contribution) error
	List(ctx context.Context, limit int, offset int, q string, status string) ([]models.Contribution, error)
}

type FeedbackRepository interface {
	Delete(ctx context.Context, id int) error
	Update(ctx context.Context, status string, id int) error
	Create(ctx context.Context, feedback models.Feedback) error
	List(ctx context.Context, limit int, offset int, q string, status string) ([]models.Feedback, error)
}

type ChecklistRepository interface {
	ListApproved(ctx context.Context) ([]models.Checklist, error)
	List(ctx context.Context, limit int, offset int, q string, status string) ([]models.Checklist, error)
	Get(ctx context.Context, id int) (models.Checklist, error)
	Create(ctx context.Context, c models.Checklist) (int, error)
	Update(ctx context.Context, c models.Checklist, id int) error
	Delete(ctx context.Context, id int) error
}

type ServiceRepository interface {
	List(ctx context.Context, limit int, offset int, q string) ([]models.Service, error)
	Get(ctx context.Context, id int) (models.Service, error)
	Create(ctx context.Context, s models.Service) (int, error)
	Update(ctx context.Context, s models.Service, id int) error
	Delete(ctx context.Context, id int) error
	Renew(ctx context.Context, id int) error
	SetStatus(ctx context.Context, id int, status string) error
	FreezeExpired(ctx context.Context) error
	InsertClick(ctx context.Context, click models.ServiceClick) error
	GetClickCount(ctx context.Context, id int) (int, error)
}
