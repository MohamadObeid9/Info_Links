// Command seed-activity fills local Postgres with Lebanese uni-student personas,
// campus community services, and realistic site usage (visits, clicks, favorites,
// searches, inbox, service opens).
//
// Local DSN only, same guard as cmd/seed. Pass -replace to wipe previous demo
// registered students and services (plus cascaded activity) before inserting.
package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"flag"
	"fmt"
	"math/rand"
	"net/url"
	"os"
	"strings"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
)

const defaultLocalDSN = "postgres://postgres:postgres@localhost:5432/infolinks?sslmode=disable"

var firstNames = []string{
	"karim", "layla", "rami", "nour", "jad", "maya", "elie", "sara", "hassan", "zeina",
	"omar", "rana", "georges", "mira", "ali", "yasmina", "tony", "carla", "marwan", "hiba",
	"samer", "nadine", "fadi", "rima", "charbel", "lynn", "pierre", "joelle", "ahmad", "diala",
	"walid", "tania", "bassam", "rita", "nabil", "sally", "ziad", "lara", "fouad", "yara",
	"ghassan", "christina", "mark", "paula", "ibrahim", "nancy", "rayan", "jessica",
}

var lastNames = []string{
	"khoury", "haddad", "mansour", "saad", "nassar", "daher", "farah", "elias", "kassem", "rahme",
	"aoun", "chamoun", "habib", "sleiman", "tannous", "bazzi", "hamdan", "saliba", "ghanem", "obeid",
	"baroudi", "fares", "melki", "abou", "sfeir", "nakhle", "khairallah", "yazbeck", "matar", "sabbagh",
}

var searchQueries = []string{
	"java", "reseaux", "algorithme", "base de donnees", "uml", "anglais",
	"projet", "td", "examen", "drive", "telegram", "glg", "nfa", "math",
	"architecture", "web", "python", "systeme", "securite", "stage",
}

var reportNotes = []string{
	"link is dead, 404",
	"drive asks for access",
	"wrong course folder",
	"telegram invite expired",
	"empty classroom",
}

var feedbackNotes = []string{
	"search is fire, keep going",
	"add more L3 links please",
	"dark mode on phone is hard to read",
	"favorites save me every semester",
	"can we pin exam drives?",
}

var contribNotes = []string{
	"[Type: drive] [Content: td] midterm pack",
	"[Type: telegram] [Content: cours] group for this course",
	"[Type: drive] [Content: exams] past finals",
	"[Type: classroom] session recordings",
}

type linkRef struct {
	ID        int
	CourseID  int
	ProgramID int
}

type extraRef struct {
	ID int
}

type courseRef struct {
	ID   int
	Name string
	Code string
}

func main() {
	dsn := flag.String("dsn", defaultLocalDSN, "Postgres connection string")
	allowRemote := flag.Bool("allow-remote", false, "allow a non-localhost DSN (dangerous)")
	replace := flag.Bool("replace", false, "delete previously seeded demo students before inserting")
	ifEmpty := flag.Bool("if-empty", false, "do nothing when demo students and community services are already loaded")
	count := flag.Int("count", 48, "number of registered students to create")
	days := flag.Int("days", 75, "how far back activity should spread")
	seed := flag.Int64("seed", 20251219, "RNG seed for reproducible personas")
	flag.Parse()

	if err := run(*dsn, *allowRemote, *replace, *ifEmpty, *count, *days, *seed); err != nil {
		fmt.Fprintf(os.Stderr, "seed-activity: %v\n", err)
		os.Exit(1)
	}
}

func run(dsn string, allowRemote, replace, ifEmpty bool, count, days int, seed int64) error {
	if err := guardDSN(dsn, allowRemote); err != nil {
		return err
	}
	if count < 1 || count > 200 {
		return fmt.Errorf("count must be between 1 and 200")
	}
	if days < 7 || days > 365 {
		return fmt.Errorf("days must be between 7 and 365")
	}

	db, err := sql.Open("pgx", dsn)
	if err != nil {
		return fmt.Errorf("open database: %w", err)
	}
	defer func() { _ = db.Close() }()

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		return fmt.Errorf("ping database: %w", err)
	}

	courses, err := loadCourses(ctx, db)
	if err != nil {
		return err
	}
	links, err := loadLinks(ctx, db)
	if err != nil {
		return err
	}
	extras, err := loadExtraLinks(ctx, db)
	if err != nil {
		return err
	}
	if len(courses) == 0 || len(links) == 0 {
		return fmt.Errorf("no courses/links found; run `make seed` first")
	}

	if ifEmpty {
		studentsN, servicesN, err := demoCounts(ctx, db)
		if err != nil {
			return err
		}
		if studentsN >= 8 && servicesN > 0 {
			fmt.Printf("seed-activity skipped: %d students and %d services already present\n", studentsN, servicesN)
			return nil
		}
	}

	if replace {
		n, err := wipeDemoStudents(ctx, db)
		if err != nil {
			return err
		}
		fmt.Printf("replaced: deleted %d previous demo students\n", n)
	}

	svcN, err := wipeServices(ctx, db)
	if err != nil {
		return err
	}
	if svcN > 0 {
		fmt.Printf("refreshed community services (removed %d)\n", svcN)
	}

	rng := rand.New(rand.NewSource(seed))
	students, err := insertStudents(ctx, db, rng, count)
	if err != nil {
		return err
	}

	services, err := insertServices(ctx, db, rng, students)
	if err != nil {
		return err
	}

	stats, err := simulateActivity(ctx, db, rng, students, courses, links, extras, services, days)
	if err != nil {
		return err
	}

	fmt.Printf("seeded %d Lebanese uni students + %d community services over the last %d days\n",
		len(students), len(services), days)
	fmt.Printf("  page_views=%d link_clicks=%d service_clicks=%d favorites=%d searches=%d\n",
		stats.views, stats.clicks, stats.serviceClicks, stats.favorites, stats.searches)
	fmt.Printf("  reports=%d contributions=%d feedback=%d browse=%d pwa=%d\n",
		stats.reports, stats.contribs, stats.feedback, stats.browse, stats.pwa)
	fmt.Printf("  sample logins: %s\n", sampleLogins(students, 5))
	return nil
}

func guardDSN(dsn string, allowRemote bool) error {
	u, err := url.Parse(dsn)
	if err != nil {
		return fmt.Errorf("parse dsn: %w", err)
	}
	host := u.Hostname()
	local := host == "localhost" || host == "127.0.0.1" || host == "db"
	if local {
		return nil
	}
	if !allowRemote {
		return fmt.Errorf("dsn host %q is not localhost; pass -allow-remote if you really want to seed %s", host, host)
	}
	fmt.Fprintf(os.Stderr, "warning: seeding remote host %s\n", host)
	return nil
}

type student struct {
	ID        int
	FirstName string
	LastName  string
	Number    int
	Device    string
	Lang      string
}

func demoCounts(ctx context.Context, db *sql.DB) (students, services int, err error) {
	if err = db.QueryRowContext(ctx, `SELECT count(*) FROM users WHERE is_guest = false`).Scan(&students); err != nil {
		return 0, 0, fmt.Errorf("count students: %w", err)
	}
	if err = db.QueryRowContext(ctx, `SELECT count(*) FROM services`).Scan(&services); err != nil {
		return 0, 0, fmt.Errorf("count services: %w", err)
	}
	return students, services, nil
}

func wipeDemoStudents(ctx context.Context, db *sql.DB) (int64, error) {
	// Wipe all registered users so analytics stay clean for local demos.
	// Guests are left alone.
	res, err := db.ExecContext(ctx, `DELETE FROM users WHERE is_guest = false`)
	if err != nil {
		return 0, fmt.Errorf("delete registered users: %w", err)
	}
	return res.RowsAffected()
}

func wipeServices(ctx context.Context, db *sql.DB) (int64, error) {
	res, err := db.ExecContext(ctx, `DELETE FROM services`)
	if err != nil {
		return 0, fmt.Errorf("delete services: %w", err)
	}
	return res.RowsAffected()
}

type serviceRef struct {
	ID    int
	Title string
	URL   string
}

type serviceSeed struct {
	Title       string
	OwnerName   string
	Category    string
	Emoji       string
	Description string
	Phone       string
	URL         string
	Links       []map[string]string
	Status      string
	Trial       bool
	DaysLeft    int
	Order       int
}

func demoServices() []serviceSeed {
	return []serviceSeed{
		{
			Title: "Java & Algo tutoring", OwnerName: "Karim Haddad", Category: "tutoring", Emoji: "📚",
			Description: "L1–L2 Java, algo, and TD walkthroughs. WhatsApp for slots — Hamra / online.",
			Phone:       "+961 71 234 567", URL: "https://t.me/cnam_java_help",
			Links:  []map[string]string{{"label": "Telegram", "url": "https://t.me/cnam_java_help"}, {"label": "WhatsApp", "url": "https://wa.me/96171234567"}},
			Status: "active", Trial: false, DaysLeft: 45, Order: 10,
		},
		{
			Title: "Canva & poster design", OwnerName: "Maya Khoury", Category: "design", Emoji: "🎨",
			Description: "Club posters, CV polish, and pitch decks. Student prices, 48h turnaround.",
			Phone:       "+961 76 111 222", URL: "https://instagram.com/maya.designs.lb",
			Links:  []map[string]string{{"label": "Instagram", "url": "https://instagram.com/maya.designs.lb"}},
			Status: "active", Trial: false, DaysLeft: 60, Order: 20,
		},
		{
			Title: "Manoushe night runs", OwnerName: "Elie Saad", Category: "food", Emoji: "🥙",
			Description: "Batch orders from the corner bakery during late study sessions. Cash on delivery around campus.",
			Phone:       "+961 03 555 818", URL: "https://t.me/manoushe_runs",
			Links:  []map[string]string{{"label": "Order on Telegram", "url": "https://t.me/manoushe_runs"}},
			Status: "active", Trial: false, DaysLeft: 30, Order: 30,
		},
		{
			Title: "Print & bind near CNAM", OwnerName: "Nadine Farah", Category: "print", Emoji: "🖨️",
			Description: "TD packs, rapports, and plastic covers. Same-day if you send before 4pm.",
			Phone:       "+961 01 234 890", URL: "https://wa.me/96101234890",
			Links:  []map[string]string{{"label": "WhatsApp", "url": "https://wa.me/96101234890"}},
			Status: "active", Trial: false, DaysLeft: 90, Order: 40,
		},
		{
			Title: "English oral coaching", OwnerName: "Sara Mansour", Category: "tutoring", Emoji: "🗣️",
			Description: "Presentation practice and oral exam drills for L2/L3. Soft correction, not grammar hell.",
			Phone:       "+961 78 900 112", URL: "https://t.me/sara_english_cnam",
			Links:  []map[string]string{{"label": "Telegram", "url": "https://t.me/sara_english_cnam"}},
			Status: "trial", Trial: true, DaysLeft: 12, Order: 50,
		},
		{
			Title: "Second-hand textbooks", OwnerName: "Rami Obeid", Category: "books", Emoji: "📖",
			Description: "GLG / NFA books and old exam packs. Meet at the stairs after class.",
			Phone:       "+961 70 444 221", URL: "https://t.me/cnam_books_swap",
			Links:  []map[string]string{{"label": "Browse Telegram", "url": "https://t.me/cnam_books_swap"}},
			Status: "active", Trial: false, DaysLeft: 50, Order: 60,
		},
		{
			Title: "Laptop repair & SSD upgrades", OwnerName: "Hassan Nassar", Category: "tech", Emoji: "💻",
			Description: "Thermal paste, RAM, Ubuntu dual-boot. Honest quotes — I study here too.",
			Phone:       "+961 81 333 909", URL: "https://wa.me/96181333909",
			Links:  []map[string]string{{"label": "WhatsApp", "url": "https://wa.me/96181333909"}},
			Status: "active", Trial: false, DaysLeft: 40, Order: 70,
		},
		{
			Title: "Photography for clubs", OwnerName: "Lynn Aoun", Category: "media", Emoji: "📷",
			Description: "Event coverage and headshots for student clubs. Lightroom edits included.",
			Phone:       "+961 79 212 343", URL: "https://instagram.com/lynn.shoots.lb",
			Links:  []map[string]string{{"label": "Portfolio", "url": "https://instagram.com/lynn.shoots.lb"}},
			Status: "trial", Trial: true, DaysLeft: 8, Order: 80,
		},
		{
			Title: "Resume & LinkedIn clinic", OwnerName: "Georges Melki", Category: "career", Emoji: "🧾",
			Description: "30-min review for internships in Beirut tech. Bring your draft PDF.",
			Phone:       "+961 71 777 040", URL: "https://t.me/georges_cv_clinic",
			Links:  []map[string]string{{"label": "Book a slot", "url": "https://t.me/georges_cv_clinic"}},
			Status: "active", Trial: false, DaysLeft: 35, Order: 90,
		},
		{
			Title: "Frozen — old note shop", OwnerName: "Old Notes LB", Category: "books", Emoji: "🧊",
			Description: "Was selling scanned notes; paused until next semester.",
			Phone:       "", URL: "https://t.me/old_notes_paused",
			Links:  []map[string]string{},
			Status: "frozen", Trial: false, DaysLeft: -5, Order: 100,
		},
	}
}

func insertServices(ctx context.Context, db *sql.DB, rng *rand.Rand, students []student) ([]serviceRef, error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	now := time.Now()
	out := make([]serviceRef, 0, len(demoServices()))
	for i, s := range demoServices() {
		owner := s.OwnerName
		// Occasionally attribute ownership to a seeded student name.
		if len(students) > 0 && rng.Float64() < 0.35 {
			st := students[rng.Intn(len(students))]
			owner = strings.ToUpper(st.FirstName[:1]) + st.FirstName[1:] + " " + strings.ToUpper(st.LastName[:1]) + st.LastName[1:]
		}
		linksJSON, err := json.Marshal(s.Links)
		if err != nil {
			return nil, err
		}
		started := now.AddDate(0, 0, -(10 + rng.Intn(40)))
		expires := now.AddDate(0, 0, s.DaysLeft)
		if s.DaysLeft < 0 {
			expires = now.AddDate(0, 0, s.DaysLeft)
		}
		var id int
		err = tx.QueryRowContext(ctx, `
			INSERT INTO services (
				title, owner_name, category, emoji, description, phone, url, links,
				status, trial, started_at, expires_at, display_order, created_at, updated_at
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$14,$14)
			RETURNING id`,
			s.Title, owner, s.Category, s.Emoji, s.Description, nullIfEmpty(s.Phone), nullIfEmpty(s.URL),
			string(linksJSON), s.Status, s.Trial, started, expires, s.Order, started,
		).Scan(&id)
		if err != nil {
			return nil, fmt.Errorf("insert service[%d] %q: %w", i, s.Title, err)
		}
		out = append(out, serviceRef{ID: id, Title: s.Title, URL: s.URL})
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return out, nil
}

func nullIfEmpty(s string) any {
	if strings.TrimSpace(s) == "" {
		return nil
	}
	return s
}

func insertStudents(ctx context.Context, db *sql.DB, rng *rand.Rand, count int) ([]student, error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	used := map[string]struct{}{}
	out := make([]student, 0, count)
	langs := []string{"eng", "fr", "ar"}
	themes := []string{"system", "light", "dark"}

	for len(out) < count {
		first := firstNames[rng.Intn(len(firstNames))]
		last := lastNames[rng.Intn(len(lastNames))]
		number := 1 + rng.Intn(100)
		key := fmt.Sprintf("%s|%s|%d", first, last, number)
		if _, ok := used[key]; ok {
			continue
		}
		used[key] = struct{}{}

		createdDaysAgo := rng.Intn(90)
		createdAt := time.Now().AddDate(0, 0, -createdDaysAgo).Add(-time.Duration(rng.Intn(14)) * time.Hour)
		device := "phone"
		if rng.Float64() < 0.42 {
			device = "laptop"
		}
		lang := langs[rng.Intn(len(langs))]
		// Bias: most Lebanese CS students default eng/fr.
		if rng.Float64() < 0.55 {
			lang = "eng"
		} else if rng.Float64() < 0.7 {
			lang = "fr"
		}
		theme := themes[rng.Intn(len(themes))]

		var id int
		err := tx.QueryRowContext(ctx, `
			INSERT INTO users (first_name, last_name, number, is_guest, prefered_lang, prefered_theme, created_at, last_seen_at)
			VALUES ($1, $2, $3, false, $4, $5, $6, $6)
			RETURNING id`,
			first, last, number, lang, theme, createdAt,
		).Scan(&id)
		if err != nil {
			if strings.Contains(err.Error(), "users_unique_username") {
				continue
			}
			return nil, fmt.Errorf("insert user %s %s #%d: %w", first, last, number, err)
		}
		out = append(out, student{
			ID: id, FirstName: first, LastName: last, Number: number,
			Device: device, Lang: lang,
		})
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return out, nil
}

func loadCourses(ctx context.Context, db *sql.DB) ([]courseRef, error) {
	rows, err := db.QueryContext(ctx, `SELECT id, name, COALESCE(code, '') FROM courses ORDER BY id`)
	if err != nil {
		return nil, fmt.Errorf("load courses: %w", err)
	}
	defer func() { _ = rows.Close() }()
	var out []courseRef
	for rows.Next() {
		var c courseRef
		if err := rows.Scan(&c.ID, &c.Name, &c.Code); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func loadLinks(ctx context.Context, db *sql.DB) ([]linkRef, error) {
	rows, err := db.QueryContext(ctx, `
		SELECT DISTINCT ON (l.id)
			l.id, l.course_id, COALESCE(y.program_id, 0)
		FROM links l
		LEFT JOIN course_placements cp ON cp.course_id = l.course_id
		LEFT JOIN semesters s ON s.id = cp.semester_id
		LEFT JOIN years y ON y.id = s.year_id
		WHERE l.course_id IS NOT NULL
		ORDER BY l.id, cp.id NULLS LAST`)
	if err != nil {
		return nil, fmt.Errorf("load links: %w", err)
	}
	defer func() { _ = rows.Close() }()
	var out []linkRef
	for rows.Next() {
		var l linkRef
		if err := rows.Scan(&l.ID, &l.CourseID, &l.ProgramID); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

func loadExtraLinks(ctx context.Context, db *sql.DB) ([]extraRef, error) {
	rows, err := db.QueryContext(ctx, `SELECT id FROM extra_links ORDER BY id`)
	if err != nil {
		return nil, fmt.Errorf("load extra_links: %w", err)
	}
	defer func() { _ = rows.Close() }()
	var out []extraRef
	for rows.Next() {
		var e extraRef
		if err := rows.Scan(&e.ID); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

type activityStats struct {
	views, clicks, serviceClicks, favorites, searches int
	reports, contribs, feedback                       int
	browse, pwa                                       int
}

func simulateActivity(
	ctx context.Context,
	db *sql.DB,
	rng *rand.Rand,
	students []student,
	courses []courseRef,
	links []linkRef,
	extras []extraRef,
	services []serviceRef,
	days int,
) (activityStats, error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return activityStats{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var stats activityStats
	now := time.Now()

	for _, st := range students {
		// Activity intensity: a few lurkers, a fat middle, a few addicts.
		roll := rng.Float64()
		visitDays := 4 + rng.Intn(10)
		clicksPerVisit := 1 + rng.Intn(3)
		switch {
		case roll < 0.15:
			visitDays = 1 + rng.Intn(3)
			clicksPerVisit = rng.Intn(2)
		case roll > 0.85:
			visitDays = 18 + rng.Intn(20)
			clicksPerVisit = 2 + rng.Intn(5)
		}

		favCount := rng.Intn(4)
		if roll > 0.7 {
			favCount = 2 + rng.Intn(6)
		}
		favs := pickCourses(rng, courses, favCount)
		if len(favs) > 0 {
			ids := make([]int, len(favs))
			for i, c := range favs {
				ids[i] = c.ID
				if _, err := tx.ExecContext(ctx, `
					INSERT INTO favorite_events (user_id, course_id, action, created_at)
					VALUES ($1, $2, 'added', $3)`,
					st.ID, c.ID, now.AddDate(0, 0, -rng.Intn(days)).Add(-time.Duration(rng.Intn(20))*time.Hour),
				); err != nil {
					return stats, fmt.Errorf("favorite_events: %w", err)
				}
				stats.favorites++
			}
			if _, err := tx.ExecContext(ctx, `
				UPDATE users SET favorite_course_ids = $2 WHERE id = $1`,
				st.ID, intArray(ids),
			); err != nil {
				return stats, fmt.Errorf("update favorites: %w", err)
			}
		}

		lastSeen := now.AddDate(0, 0, -rng.Intn(3))
		for i := 0; i < visitDays; i++ {
			dayOffset := rng.Intn(days)
			// Bias toward evenings + late night (Lebanese uni life).
			hour := 9 + rng.Intn(14)
			if rng.Float64() < 0.55 {
				hour = 18 + rng.Intn(6)
			}
			at := now.AddDate(0, 0, -dayOffset).
				Truncate(24 * time.Hour).
				Add(time.Duration(hour)*time.Hour + time.Duration(rng.Intn(50))*time.Minute)
			if at.After(now) {
				at = now.Add(-time.Duration(rng.Intn(90)) * time.Minute)
			}
			if at.After(lastSeen) {
				lastSeen = at
			}

			device := st.Device
			if rng.Float64() < 0.12 {
				if device == "phone" {
					device = "laptop"
				} else {
					device = "phone"
				}
			}

			page := "home"
			if rng.Float64() < 0.25 {
				page = "extra"
			} else if rng.Float64() < 0.15 {
				page = "community"
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO page_views (user_id, page, visited_at, device_type)
				VALUES ($1, $2, $3, $4)`, st.ID, page, at, device); err != nil {
				return stats, fmt.Errorf("page_views: %w", err)
			}
			stats.views++

			if rng.Float64() < 0.55 {
				step := "year"
				if rng.Float64() < 0.5 {
					step = "list"
				}
				if _, err := tx.ExecContext(ctx, `
					INSERT INTO browse_events (user_id, step, created_at)
					VALUES ($1, $2, $3)`, st.ID, step, at.Add(2*time.Minute)); err != nil {
					return stats, fmt.Errorf("browse_events: %w", err)
				}
				stats.browse++
			}

			if rng.Float64() < 0.35 {
				q := searchQueries[rng.Intn(len(searchQueries))]
				if rng.Float64() < 0.25 && len(favs) > 0 {
					q = strings.ToLower(favs[rng.Intn(len(favs))].Code)
					if q == "" {
						q = strings.ToLower(favs[rng.Intn(len(favs))].Name)
					}
				}
				if _, err := tx.ExecContext(ctx, `
					INSERT INTO search_events (user_id, query, created_at)
					VALUES ($1, $2, $3)`, st.ID, q, at.Add(time.Duration(1+rng.Intn(8))*time.Minute)); err != nil {
					return stats, fmt.Errorf("search_events: %w", err)
				}
				stats.searches++
			}

			nClicks := clicksPerVisit
			if rng.Float64() < 0.2 {
				nClicks = 0
			}
			for c := 0; c < nClicks; c++ {
				clickAt := at.Add(time.Duration(3+rng.Intn(40)) * time.Minute)
				if len(extras) > 0 && rng.Float64() < 0.18 {
					ex := extras[rng.Intn(len(extras))]
					if _, err := tx.ExecContext(ctx, `
						INSERT INTO link_clicks (extra_link_id, user_id, clicked_at)
						VALUES ($1, $2, $3)`, ex.ID, st.ID, clickAt); err != nil {
						return stats, fmt.Errorf("extra link_clicks: %w", err)
					}
				} else {
					link := links[rng.Intn(len(links))]
					var prog any
					if link.ProgramID > 0 {
						prog = link.ProgramID
					}
					if _, err := tx.ExecContext(ctx, `
						INSERT INTO link_clicks (link_id, user_id, program_id, clicked_at)
						VALUES ($1, $2, $3, $4)`, link.ID, st.ID, prog, clickAt); err != nil {
						return stats, fmt.Errorf("link_clicks: %w", err)
					}
				}
				stats.clicks++
			}

			// Community tab opens — skip frozen-looking ones less often by picking any.
			if len(services) > 0 && rng.Float64() < 0.28 {
				svc := services[rng.Intn(len(services))]
				clickAt := at.Add(time.Duration(5+rng.Intn(25)) * time.Minute)
				ctxLabel := "community"
				if rng.Float64() < 0.2 {
					ctxLabel = "home"
				}
				target := "card"
				clickedURL := svc.URL
				if clickedURL != "" && rng.Float64() < 0.55 {
					target = "primary"
				}
				if _, err := tx.ExecContext(ctx, `
					INSERT INTO service_clicks (service_id, user_id, page_context, link_target, clicked_url, clicked_at, device_type)
					VALUES ($1, $2, $3, $4, $5, $6, $7)`,
					svc.ID, st.ID, ctxLabel, target, nullIfEmpty(clickedURL), clickAt, device,
				); err != nil {
					return stats, fmt.Errorf("service_clicks: %w", err)
				}
				stats.serviceClicks++
			}
		}

		if _, err := tx.ExecContext(ctx, `UPDATE users SET last_seen_at = $2 WHERE id = $1`, st.ID, lastSeen); err != nil {
			return stats, err
		}

		// A minority installs the PWA.
		if rng.Float64() < 0.22 {
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO pwa_install_events (user_id, created_at, device_type)
				VALUES ($1, $2, $3)`,
				st.ID, now.AddDate(0, 0, -rng.Intn(days)), st.Device,
			); err != nil {
				return stats, fmt.Errorf("pwa_install_events: %w", err)
			}
			stats.pwa++
		}

		// Sparse inbox noise so admin queues look alive.
		if rng.Float64() < 0.12 {
			course := courses[rng.Intn(len(courses))]
			linkURL := "https://drive.google.com/drive/folders/demo"
			if len(links) > 0 {
				// keep URL-ish without joining for speed
				linkURL = fmt.Sprintf("https://t.me/+demo%d", links[rng.Intn(len(links))].ID)
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO reports (course_name, link_url, description, status, created_at, user_id)
				VALUES ($1, $2, $3, $4, $5, $6)`,
				course.Name, linkURL, reportNotes[rng.Intn(len(reportNotes))],
				pickStatus(rng, []string{"open", "open", "resolved", "rejected"}),
				now.AddDate(0, 0, -rng.Intn(days)), st.ID,
			); err != nil {
				return stats, fmt.Errorf("reports: %w", err)
			}
			stats.reports++
		}
		if rng.Float64() < 0.1 {
			course := courses[rng.Intn(len(courses))]
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO contributions (course_name, link_url, note, status, created_at, user_id)
				VALUES ($1, $2, $3, $4, $5, $6)`,
				course.Name,
				fmt.Sprintf("https://drive.google.com/drive/folders/contrib%d", course.ID),
				contribNotes[rng.Intn(len(contribNotes))],
				pickStatus(rng, []string{"pending", "pending", "approved", "rejected"}),
				now.AddDate(0, 0, -rng.Intn(days)), st.ID,
			); err != nil {
				return stats, fmt.Errorf("contributions: %w", err)
			}
			stats.contribs++
		}
		if rng.Float64() < 0.18 {
			cats := []string{"ui/ux", "content", "functionality", "performance", "accessibility"}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO feedback (category, rating, message, status, created_at, updated_at, user_id)
				VALUES ($1, $2, $3, $4, $5, $5, $6)`,
				cats[rng.Intn(len(cats))],
				3+rng.Intn(3),
				feedbackNotes[rng.Intn(len(feedbackNotes))],
				pickStatus(rng, []string{"new", "new", "read", "rejected"}),
				now.AddDate(0, 0, -rng.Intn(days)), st.ID,
			); err != nil {
				return stats, fmt.Errorf("feedback: %w", err)
			}
			stats.feedback++
		}
	}

	if err := tx.Commit(); err != nil {
		return stats, err
	}
	return stats, nil
}

func pickCourses(rng *rand.Rand, courses []courseRef, n int) []courseRef {
	if n <= 0 || len(courses) == 0 {
		return nil
	}
	if n > len(courses) {
		n = len(courses)
	}
	perm := rng.Perm(len(courses))
	out := make([]courseRef, 0, n)
	for i := 0; i < n; i++ {
		out = append(out, courses[perm[i]])
	}
	return out
}

func pickStatus(rng *rand.Rand, options []string) string {
	return options[rng.Intn(len(options))]
}

func intArray(ids []int) string {
	if len(ids) == 0 {
		return "{}"
	}
	parts := make([]string, len(ids))
	for i, id := range ids {
		parts[i] = fmt.Sprintf("%d", id)
	}
	return "{" + strings.Join(parts, ",") + "}"
}

func sampleLogins(students []student, n int) string {
	if n > len(students) {
		n = len(students)
	}
	parts := make([]string, 0, n)
	for i := 0; i < n; i++ {
		s := students[i]
		parts = append(parts, fmt.Sprintf("%s %s #%d", s.FirstName, s.LastName, s.Number))
	}
	return strings.Join(parts, " · ")
}
