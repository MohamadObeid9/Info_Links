package errs

import "errors"

// Users errors
var (
	ErrUserGuestNotFound = errors.New("guest not found")
	ErrUserNotFound      = errors.New("user not found")
	ErrUserInvalidID     = errors.New("invalid user id")
	ErrUsernameTaken     = errors.New("username already taken")
	ErrUserNameExists    = errors.New("an account with this name already exists")
	ErrUserNumberRange   = errors.New("number must be between 1 and 100")
	ErrUserNameRequired  = errors.New("first and last name are required")
	ErrUserInvalidSort   = errors.New("sort must be name, first_seen, last_seen, visits, clicks, or favorites")
	ErrUserInvalidOrder  = errors.New("order must be asc or desc")
)

// Analytics errors
var (
	ErrAnalyticsInvalidRange        = errors.New("range must be 7, 30, 90, or all")
	ErrAnalyticsInvalidVisitorsSort = errors.New("visitors_sort must be clicks or name")
	ErrAnalyticsInvalidSearchQuery  = errors.New("search query is required")
	ErrAnalyticsInvalidActorKind    = errors.New("kind must be link, extra_link, course, extra_section, service, favorite, search, or device")
	ErrAnalyticsInvalidActorID      = errors.New("invalid actor target id")
)

// Link clicks errors
var (
	ErrLinkClickLinkIDAndExtraLinkIDRequired = errors.New("link id and extra link id are required")
	ErrLinkClickLinkIDAndExtraLinkIDSet      = errors.New("link id and extra link id cannot be set at the same time")
)

// Service errors
var (
	ErrServiceNotFound       = errors.New("service not found")
	ErrServiceInvalidID      = errors.New("invalid service id")
	ErrServiceTitleRequired  = errors.New("service title is required")
	ErrServicePatchEmpty     = errors.New("service update has no fields")
	ErrServiceInvalidStatus  = errors.New("status must be trial, active, or frozen")
	ErrServiceInvalidRenewal = errors.New("renewal duration must be between 1 and 365 days")
)

// Reports Errors
var (
	ErrReportNotFound      = errors.New("report not found")
	ErrReportInvalidID     = errors.New("invalid report id")
	ErrReportInvalidStatus = errors.New("status must be open, resolved, or rejected")
)

// Links Errors
var (
	ErrLinkNotFound            = errors.New("link not found")
	ErrLinkInvalidID           = errors.New("invalid link id")
	ErrLinkURLAndLabelRequired = errors.New("link url and link label are required")
	ErrLinkURLTaken            = errors.New("this course already has that URL")
)

// Extra section errors
var (
	ErrExtraSectionNotFound      = errors.New("extra section not found")
	ErrExtraSectionInvalidID     = errors.New("invalid extra section id")
	ErrExtraSectionTitleRequired = errors.New("extra section title is required")
)

// Extra link errors
var (
	ErrExtraLinkNotFound            = errors.New("extra link not found")
	ErrExtraLinkInvalidID           = errors.New("invalid extra link id")
	ErrExtraLinkURLAndLabelRequired = errors.New("extra link url and label are required")
	ErrExtraLinkInvalidSectionID    = errors.New("extra link invalid section id")
)

// Course Errors
var (
	ErrCourseNotFound            = errors.New("course not found")
	ErrCourseInvalidID           = errors.New("course invalid id")
	ErrCourseInvalidSemestreID   = errors.New("course invalid semestre id")
	ErrCoursePatchEmpty          = errors.New("course invalid update parameters")
	ErrCourseCodeAndNameRequired = errors.New("course code and course name are required")
	ErrCourseAlreadyInSemester   = errors.New("course is already in that semester")
	ErrCourseInvalidPlacementID  = errors.New("course invalid placement id")
	ErrCourseCodeTaken           = errors.New("a course with this code already exists")
)

// Contributions Errors
var (
	ErrContributionNotFound      = errors.New("contribution not found")
	ErrContributionInvalidID     = errors.New("invalid contribution id")
	ErrContributionInvalidStatus = errors.New("status must be pending, approved, or rejected")
)

var (
	ErrChecklistNotFound      = errors.New("checklist not found")
	ErrChecklistInvalidID     = errors.New("invalid checklist id")
	ErrChecklistTitleRequired = errors.New("checklist title is required")
	ErrChecklistTooLong       = errors.New("checklist title, description or an item is too long")
	ErrChecklistInvalidItems  = errors.New("checklist needs 1-30 items, each with text, at most 30 sub-items, and http(s) links")
	ErrChecklistInvalidStatus = errors.New("status must be pending, approved, or rejected")
	ErrChecklistInvalidOrder  = errors.New("checklist order must be between 0 and 9999")
	ErrChecklistPatchEmpty    = errors.New("checklist update has no fields")
)

// Common Errors
var (
	ErrDatabaseDown                 = errors.New("db is down")
	ErrStatusRequired               = errors.New("status is required")
	ErrCourseNameAndLinkUrlRequired = errors.New("course_name and link_url are required")
	ErrInvalidParams                = errors.New("limit should be between 1-100 and offset >= 0")
)

// Feedback Errors
var (
	ErrFeedbackNotFound                  = errors.New("feedback not found")
	ErrFeedbackInvalidID                 = errors.New("invalid feedback id")
	ErrFeedbackInvalidStatus             = errors.New("status must be new, read, or rejected")
	ErrFeedbackInvalidRating             = errors.New("rating should be between 1 and 5")
	ErrFeedbackCategoryAndRatingRequired = errors.New("category and rating are required")
	ErrFeedbackInvalidCategory           = errors.New("category must be one of the following : ui/ux or content or functionality or performance or accessibility")
)
