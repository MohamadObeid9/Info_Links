package repository

// User Queries
const (
	// favorite_course_ids travels as JSON text so it can be decoded without an array driver.
	userColumns = `id, COALESCE(first_name, ''), COALESCE(last_name, ''), COALESCE(number, 0), is_guest, COALESCE(array_to_json(favorite_course_ids)::text, '[]'), created_at, last_seen_at, prefered_lang, prefered_theme`

	insertNewGuestQuery = `INSERT INTO users (is_guest) VALUES (true) RETURNING id`
	insertNewUserQuery  = `INSERT INTO users (first_name,last_name,number,is_guest) VALUES ($1,$2,$3,false) RETURNING ` + userColumns
	claimGuestQuery     = `UPDATE users SET first_name = $1, last_name = $2, number = $3, is_guest = false, last_seen_at = now() WHERE id = $4 AND is_guest = true RETURNING ` + userColumns

	getUserByIDQuery          = `SELECT ` + userColumns + ` FROM users WHERE id = $1`
	getUserByCredentialsQuery = `SELECT ` + userColumns + ` FROM users WHERE first_name = $1 AND last_name = $2 AND number = $3 AND is_guest = false`
	nameExistsQuery           = `SELECT EXISTS(SELECT 1 FROM users WHERE first_name = $1 AND last_name = $2 AND is_guest = false)`

	// Exact program from the click row (alias lc), e.g. " - AISL".
	linkClickProgramSuffixSQL = `COALESCE((
			SELECT ' - ' || CASE
				WHEN lower(pr.name) LIKE '%aisl%' THEN 'AISL'
				WHEN lower(pr.name) LIKE '%irsm%' THEN 'IRSM'
				WHEN lower(pr.name) LIKE '%licence%' OR lower(pr.name) LIKE '%license%' THEN 'License'
				ELSE NULLIF(trim(regexp_replace(pr.name, '^master[[:space:]]+', '', 'i')), '')
			END
			FROM programs pr
			WHERE pr.id = lc.program_id
		), '')`

	// Sign-in cannot claim the guest row (that name already belongs to a student),
	// so activity is moved across and the empty guest is deleted.
	lockGuestForAdoptQuery        = `SELECT id FROM users WHERE id = $1 AND is_guest = true FOR UPDATE`
	reassignPageViewsQuery        = `UPDATE page_views SET user_id = $2 WHERE user_id = $1`
	reassignLinkClicksQuery       = `UPDATE link_clicks SET user_id = $2 WHERE user_id = $1`
	reassignReportsQuery          = `UPDATE reports SET user_id = $2 WHERE user_id = $1`
	reassignContributionsQuery    = `UPDATE contributions SET user_id = $2 WHERE user_id = $1`
	reassignFeedbackQuery         = `UPDATE feedback SET user_id = $2 WHERE user_id = $1`
	reassignFavoriteEventsQuery   = `UPDATE favorite_events SET user_id = $2 WHERE user_id = $1`
	reassignSearchEventsQuery     = `UPDATE search_events SET user_id = $2 WHERE user_id = $1`
	reassignBrowseEventsQuery     = `UPDATE browse_events SET user_id = $2 WHERE user_id = $1`
	reassignServiceClicksQuery    = `UPDATE service_clicks SET user_id = $2 WHERE user_id = $1`
	reassignPwaInstallEventsQuery = `UPDATE pwa_install_events SET user_id = $2 WHERE user_id = $1`
	deleteGuestQuery              = `DELETE FROM users WHERE id = $1 AND is_guest = true`
	// Cascades page_views / search / browse for those guests; registered rows are untouched.
	deleteStaleGuestsQuery = `DELETE FROM users WHERE is_guest = true AND last_seen_at < $1`
	// Admin delete: only registered students. Related analytics cascade; reports /
	// contributions / feedback keep the row and SET NULL on user_id.
	deleteStudentsQuery = `DELETE FROM users WHERE is_guest = false AND id IN (%s)`
	touchLastSeenQuery  = `UPDATE users SET last_seen_at = now() WHERE id = $1`
)

// Favorites Queries
const (
	addFavoriteQuery         = `UPDATE users SET favorite_course_ids = array_append(favorite_course_ids, $2), last_seen_at = now() WHERE id = $1 AND NOT (favorite_course_ids @> ARRAY[$2::integer])`
	removeFavoriteQuery      = `UPDATE users SET favorite_course_ids = array_remove(favorite_course_ids, $2), last_seen_at = now() WHERE id = $1 AND favorite_course_ids @> ARRAY[$2::integer]`
	insertFavoriteEventQuery = `INSERT INTO favorite_events (user_id,course_id,action) VALUES ($1,$2,$3)`
)

// Admin Students Queries
const (
	studentColumns = `u.id, COALESCE(u.first_name, ''), COALESCE(u.last_name, ''), COALESCE(u.number, 0), u.created_at, u.last_seen_at,
		       (SELECT COUNT(*) FROM page_views pv WHERE pv.user_id = u.id) AS visit_count,
		       (SELECT COUNT(*) FROM link_clicks lc WHERE lc.user_id = u.id) AS click_count,
		       COALESCE(cardinality(u.favorite_course_ids), 0) AS favorite_count`

	listStudentsBaseQuery = `SELECT ` + studentColumns + ` FROM users u WHERE u.is_guest = false`
	listStudentsLimitSQL  = ` LIMIT `

	// serviceClickTargetLabelSQL picks a display label from stored target or clicked URL.
	serviceClickTargetLabelSQL = `COALESCE(
		NULLIF(NULLIF(NULLIF(trim(sc.link_target), ''), 'contact'), 'link'),
		CASE
			WHEN COALESCE(sc.clicked_url, '') ~* '(^whatsapp:|wa\.me|api\.whatsapp\.com)' THEN 'WhatsApp'
			WHEN COALESCE(sc.clicked_url, '') ~* '(t\.me|telegram\.me)' THEN 'Telegram'
			WHEN COALESCE(sc.clicked_url, '') ~* '^https?://' THEN 'website'
			ELSE NULL
		END,
		CASE
			WHEN COALESCE(s.phone, '') <> '' AND COALESCE(s.url, '') = ''
			     AND COALESCE(jsonb_array_length(COALESCE(s.links, '[]'::jsonb)), 0) = 0 THEN 'WhatsApp'
			WHEN COALESCE(s.url, '') <> '' AND COALESCE(s.phone, '') = '' THEN 'website'
			ELSE 'service'
		END
	)`

	// listUserTimelineQuery merges every activity table into one chronological feed.
	// device_type is set on page_views and service_clicks; other event types return ''.
	listUserTimelineQuery = `
		SELECT type, at, summary, ref_id, device_type FROM (
			SELECT 'visit' AS type, pv.visited_at AS at,
			       'visited ' || COALESCE(pv.page, 'home')
			           || CASE WHEN pv.device_type IN ('phone', 'laptop')
			                   THEN ' from ' || pv.device_type ELSE '' END AS summary,
			       pv.id AS ref_id,
			       COALESCE(pv.device_type, '') AS device_type
			FROM page_views pv WHERE pv.user_id = $1
			UNION ALL
			SELECT 'link_click', lc.clicked_at,
			       CASE
			           WHEN lc.extra_link_id IS NOT NULL THEN
			               'opened ' || COALESCE(NULLIF(trim(el.label), ''), initcap(COALESCE(el.type, '')), 'a link')
			                   || COALESCE(' in ' || es.title, '')
			           ELSE
			               'opened ' || COALESCE(l.label, 'a link')
			                   || COALESCE(' in ' || co.name, '')
			                   || CASE
			                          WHEN lc.program_id IS NOT NULL THEN ` + linkClickProgramSuffixSQL + `
			                          ELSE ''
			                      END
			       END,
			       lc.id, ''
			FROM link_clicks lc
			LEFT JOIN links l ON l.id = lc.link_id
			LEFT JOIN courses co ON co.id = l.course_id
			LEFT JOIN extra_links el ON el.id = lc.extra_link_id
			LEFT JOIN extra_sections es ON es.id = el.section_id
			WHERE lc.user_id = $1
			UNION ALL
			SELECT 'report', r.created_at,
			       'reported a link in ' || r.course_name, r.id, ''
			FROM reports r WHERE r.user_id = $1
			UNION ALL
			SELECT 'contribution', c.created_at,
			       'suggested a link for ' || c.course_name, c.id, ''
			FROM contributions c WHERE c.user_id = $1
			UNION ALL
			SELECT 'feedback', f.created_at,
			       'sent ' || f.category || ' feedback rated ' || f.rating || '/5', f.id, ''
			FROM feedback f WHERE f.user_id = $1
			UNION ALL
			SELECT CASE WHEN fe.action = 'added' THEN 'favorite_added' ELSE 'favorite_removed' END,
			       fe.created_at,
			       CASE WHEN fe.action = 'added'
			            THEN 'added ' || co.name || ' to favorites'
			            ELSE 'removed ' || co.name || ' from favorites' END,
			       fe.id, ''
			FROM favorite_events fe
			JOIN courses co ON co.id = fe.course_id
			WHERE fe.user_id = $1
			UNION ALL
			SELECT 'service_click', sc.clicked_at,
			       'opened ' || ` + serviceClickTargetLabelSQL + `
			           || ' on ' || COALESCE(s.title, 'a service'),
			       sc.id, COALESCE(sc.device_type, '')
			FROM service_clicks sc
			LEFT JOIN services s ON s.id = sc.service_id
			WHERE sc.user_id = $1
			UNION ALL
			SELECT 'search', se.created_at,
			       'searched for "' || se.query || '"',
			       se.id, ''
			FROM search_events se WHERE se.user_id = $1
			UNION ALL
			SELECT 'pwa_install', pie.created_at,
			       'installed Info Links as an app'
			           || CASE WHEN pie.device_type IN ('phone', 'laptop')
			                   THEN ' on ' || pie.device_type ELSE '' END,
			       pie.id, COALESCE(pie.device_type, '')
			FROM pwa_install_events pie WHERE pie.user_id = $1
		) timeline
		ORDER BY at DESC
		LIMIT $2 OFFSET $3`

	getLastDeviceTypeQuery = `SELECT device_type FROM page_views WHERE user_id = $1 AND device_type IS NOT NULL ORDER BY visited_at DESC LIMIT 1`
)

// Admin Analytics Queries
const (
	analyticsCountsQuery = `
		SELECT
			(SELECT COUNT(*) FROM users WHERE is_guest = false),
			(SELECT COUNT(*) FROM users WHERE is_guest = false AND created_at >= now() - interval '7 days'),
			(SELECT COUNT(*) FROM users WHERE is_guest = false AND created_at >= now() - interval '30 days'),
			(SELECT COUNT(*) FROM users WHERE is_guest = false AND created_at >= now() - interval '90 days'),
			(SELECT COUNT(DISTINCT uid) FROM (
				SELECT user_id AS uid FROM page_views
				WHERE user_id IS NOT NULL AND visited_at >= date_trunc('day', now())
				UNION
				SELECT user_id AS uid FROM link_clicks
				WHERE user_id IS NOT NULL AND clicked_at >= date_trunc('day', now())
				UNION
				SELECT user_id AS uid FROM search_events
				WHERE user_id IS NOT NULL AND created_at >= date_trunc('day', now())
			) active_today),
			(SELECT COUNT(*) FROM link_clicks WHERE clicked_at >= date_trunc('day', now())),
			(SELECT COUNT(DISTINCT user_id) FROM page_views WHERE user_id IS NOT NULL AND visited_at >= date_trunc('day', now()) AND device_type = 'phone'),
			(SELECT COUNT(DISTINCT user_id) FROM page_views WHERE user_id IS NOT NULL AND visited_at >= date_trunc('day', now()) AND device_type = 'laptop'),
			(SELECT COUNT(*) FROM (
				SELECT user_id FROM page_views
				WHERE user_id IS NOT NULL AND visited_at >= date_trunc('day', now()) AND device_type IS NOT NULL
				GROUP BY user_id HAVING COUNT(DISTINCT device_type) > 1
			) both_today),
			(SELECT COUNT(DISTINCT user_id) FROM page_views WHERE user_id IS NOT NULL AND visited_at >= now() - make_interval(days => $1)),
			(SELECT COUNT(*) FROM link_clicks WHERE clicked_at >= now() - make_interval(days => $1)),
			(SELECT COUNT(DISTINCT user_id) FROM link_clicks WHERE user_id IS NOT NULL AND clicked_at >= now() - make_interval(days => $1)),
			(SELECT COUNT(DISTINCT user_id) FROM page_views WHERE user_id IS NOT NULL AND visited_at >= now() - make_interval(days => $1 * 2) AND visited_at < now() - make_interval(days => $1)),
			(SELECT COUNT(*) FROM link_clicks WHERE clicked_at >= now() - make_interval(days => $1 * 2) AND clicked_at < now() - make_interval(days => $1)),
			(SELECT COUNT(DISTINCT user_id) FROM page_views WHERE user_id IS NOT NULL AND visited_at >= now() - make_interval(days => $1) AND device_type = 'phone'),
			(SELECT COUNT(DISTINCT user_id) FROM page_views WHERE user_id IS NOT NULL AND visited_at >= now() - make_interval(days => $1) AND device_type = 'laptop'),
			(SELECT COUNT(*) FROM (
				SELECT user_id FROM page_views
				WHERE user_id IS NOT NULL AND visited_at >= now() - make_interval(days => $1) AND device_type IS NOT NULL
				GROUP BY user_id HAVING COUNT(DISTINCT device_type) > 1
			) both_range),
			(SELECT COUNT(*) FROM users WHERE is_guest = false AND created_at >= now() - make_interval(days => $1 * 2) AND created_at < now() - make_interval(days => $1)),
			(SELECT COUNT(*) FROM reports WHERE status = 'open'),
			(SELECT COUNT(*) FROM contributions WHERE status = 'pending'),
			(SELECT COUNT(*) FROM feedback WHERE status = 'new'),
			(SELECT COUNT(DISTINCT u.id) FROM users u
				WHERE u.is_guest = false
				AND (
					EXISTS (
						SELECT 1 FROM page_views pv
						WHERE pv.user_id = u.id AND pv.visited_at >= now() - make_interval(days => $1)
					)
					OR EXISTS (
						SELECT 1 FROM link_clicks lc
						WHERE lc.user_id = u.id AND lc.clicked_at >= now() - make_interval(days => $1)
					)
				)),
			(SELECT COUNT(DISTINCT (user_id, date_trunc('day', visited_at))) FROM page_views WHERE user_id IS NOT NULL),
			(SELECT COUNT(*) FROM links),
			(SELECT COUNT(*) FROM extra_links),
			(SELECT COUNT(*) FROM courses c WHERE EXISTS (SELECT 1 FROM links l WHERE l.course_id = c.id))
				+ (SELECT COUNT(*) FROM extra_sections es WHERE EXISTS (SELECT 1 FROM extra_links el WHERE el.section_id = es.id)),
			(SELECT COUNT(*) FROM courses) + (SELECT COUNT(*) FROM extra_sections),
			(SELECT COUNT(DISTINCT user_id) FROM page_views WHERE user_id IS NOT NULL AND visited_at >= date_trunc('day', now())),
			(SELECT COUNT(DISTINCT (user_id, date_trunc('day', visited_at))) FROM page_views
				WHERE user_id IS NOT NULL
				  AND visited_at >= date_trunc('day', now()) - make_interval(days => $1 - 1)),
			(SELECT COUNT(DISTINCT (user_id, date_trunc('day', visited_at))) FROM page_views
				WHERE user_id IS NOT NULL
				  AND visited_at >= date_trunc('day', now()) - make_interval(days => $1 * 2 - 1)
				  AND visited_at < date_trunc('day', now()) - make_interval(days => $1 - 1))`

	// Days==0 all-time: no day cutoffs; prev_* are literal 0 (UI shows —).
	analyticsCountsAllTimeQuery = `
		SELECT
			(SELECT COUNT(*) FROM users WHERE is_guest = false),
			(SELECT COUNT(*) FROM users WHERE is_guest = false AND created_at >= now() - interval '7 days'),
			(SELECT COUNT(*) FROM users WHERE is_guest = false AND created_at >= now() - interval '30 days'),
			(SELECT COUNT(*) FROM users WHERE is_guest = false AND created_at >= now() - interval '90 days'),
			(SELECT COUNT(DISTINCT uid) FROM (
				SELECT user_id AS uid FROM page_views
				WHERE user_id IS NOT NULL AND visited_at >= date_trunc('day', now())
				UNION
				SELECT user_id AS uid FROM link_clicks
				WHERE user_id IS NOT NULL AND clicked_at >= date_trunc('day', now())
				UNION
				SELECT user_id AS uid FROM search_events
				WHERE user_id IS NOT NULL AND created_at >= date_trunc('day', now())
			) active_today),
			(SELECT COUNT(*) FROM link_clicks WHERE clicked_at >= date_trunc('day', now())),
			(SELECT COUNT(DISTINCT user_id) FROM page_views WHERE user_id IS NOT NULL AND visited_at >= date_trunc('day', now()) AND device_type = 'phone'),
			(SELECT COUNT(DISTINCT user_id) FROM page_views WHERE user_id IS NOT NULL AND visited_at >= date_trunc('day', now()) AND device_type = 'laptop'),
			(SELECT COUNT(*) FROM (
				SELECT user_id FROM page_views
				WHERE user_id IS NOT NULL AND visited_at >= date_trunc('day', now()) AND device_type IS NOT NULL
				GROUP BY user_id HAVING COUNT(DISTINCT device_type) > 1
			) both_today),
			(SELECT COUNT(DISTINCT user_id) FROM page_views WHERE user_id IS NOT NULL),
			(SELECT COUNT(*) FROM link_clicks),
			(SELECT COUNT(DISTINCT user_id) FROM link_clicks WHERE user_id IS NOT NULL),
			0,
			0,
			(SELECT COUNT(DISTINCT user_id) FROM page_views WHERE user_id IS NOT NULL AND device_type = 'phone'),
			(SELECT COUNT(DISTINCT user_id) FROM page_views WHERE user_id IS NOT NULL AND device_type = 'laptop'),
			(SELECT COUNT(*) FROM (
				SELECT user_id FROM page_views
				WHERE user_id IS NOT NULL AND device_type IS NOT NULL
				GROUP BY user_id HAVING COUNT(DISTINCT device_type) > 1
			) both_range),
			0,
			(SELECT COUNT(*) FROM reports WHERE status = 'open'),
			(SELECT COUNT(*) FROM contributions WHERE status = 'pending'),
			(SELECT COUNT(*) FROM feedback WHERE status = 'new'),
			(SELECT COUNT(DISTINCT u.id) FROM users u
				WHERE u.is_guest = false
				AND (
					EXISTS (
						SELECT 1 FROM page_views pv WHERE pv.user_id = u.id
					)
					OR EXISTS (
						SELECT 1 FROM link_clicks lc WHERE lc.user_id = u.id
					)
				)),
			(SELECT COUNT(DISTINCT (user_id, date_trunc('day', visited_at))) FROM page_views WHERE user_id IS NOT NULL),
			(SELECT COUNT(*) FROM links),
			(SELECT COUNT(*) FROM extra_links),
			(SELECT COUNT(*) FROM courses c WHERE EXISTS (SELECT 1 FROM links l WHERE l.course_id = c.id))
				+ (SELECT COUNT(*) FROM extra_sections es WHERE EXISTS (SELECT 1 FROM extra_links el WHERE el.section_id = es.id)),
			(SELECT COUNT(*) FROM courses) + (SELECT COUNT(*) FROM extra_sections),
			(SELECT COUNT(DISTINCT user_id) FROM page_views WHERE user_id IS NOT NULL AND visited_at >= date_trunc('day', now())),
			(SELECT COUNT(DISTINCT (user_id, date_trunc('day', visited_at))) FROM page_views WHERE user_id IS NOT NULL),
			0`

	analyticsDailyUniqueVisitsQuery = `
		SELECT to_char(date_trunc('day', visited_at), 'YYYY-MM-DD') AS day, COUNT(DISTINCT user_id)
		FROM page_views
		WHERE user_id IS NOT NULL
		  AND visited_at >= date_trunc('day', now()) - make_interval(days => $1 - 1)
		GROUP BY day
		ORDER BY day ASC`

	// Each week is the sum of once-per-user-per-day counts, capped at ~104 weeks.
	analyticsWeeklyUniqueVisitsQuery = `
		SELECT to_char(date_trunc('week', visited_at), 'YYYY-MM-DD') AS day,
		       COUNT(DISTINCT (user_id, date_trunc('day', visited_at)))
		FROM page_views
		WHERE visited_at >= date_trunc('week', now()) - interval '103 weeks'
		GROUP BY day
		ORDER BY day ASC`

	analyticsTopLinksQuery = `
		SELECT link_id, extra_link_id, COUNT(*) AS clicks
		FROM link_clicks
		WHERE clicked_at >= now() - make_interval(days => $1)
		GROUP BY link_id, extra_link_id
		ORDER BY clicks DESC
		LIMIT 50`

	analyticsTopLinksAllTimeQuery = `
		SELECT link_id, extra_link_id, COUNT(*) AS clicks
		FROM link_clicks
		GROUP BY link_id, extra_link_id
		ORDER BY clicks DESC
		LIMIT 50`

	analyticsTopUsersQuery = `
		SELECT u.id, COALESCE(u.first_name, ''), COALESCE(u.last_name, ''), COALESCE(u.number, 0), COUNT(lc.id) AS clicks
		FROM link_clicks lc
		JOIN users u ON u.id = lc.user_id
		WHERE lc.clicked_at >= now() - make_interval(days => $1)
		GROUP BY u.id, u.first_name, u.last_name, u.number
		ORDER BY clicks DESC, u.first_name ASC
		LIMIT 50`

	analyticsTopUsersAllTimeQuery = `
		SELECT u.id, COALESCE(u.first_name, ''), COALESCE(u.last_name, ''), COALESCE(u.number, 0), COUNT(lc.id) AS clicks
		FROM link_clicks lc
		JOIN users u ON u.id = lc.user_id
		GROUP BY u.id, u.first_name, u.last_name, u.number
		ORDER BY clicks DESC, u.first_name ASC
		LIMIT 50`

	analyticsTopLinksTodayQuery = `
		SELECT link_id, extra_link_id, COUNT(*) AS clicks
		FROM link_clicks
		WHERE clicked_at >= date_trunc('day', now())
		GROUP BY link_id, extra_link_id
		ORDER BY clicks DESC
		LIMIT 50`

	analyticsDailyRosterQuery = `
		WITH days AS (
			SELECT generate_series(
				date_trunc('day', now()) - make_interval(days => $1 - 1),
				date_trunc('day', now()),
				interval '1 day'
			) AS day
		)
		SELECT to_char(d.day, 'YYYY-MM-DD'),
		       COUNT(u.id)
		FROM days d
		LEFT JOIN users u ON u.is_guest = false AND u.created_at < d.day + interval '1 day'
		GROUP BY d.day
		ORDER BY d.day ASC`

	analyticsWeeklyRosterQuery = `
		WITH weeks AS (
			SELECT generate_series(
				date_trunc('week', now()) - interval '103 weeks',
				date_trunc('week', now()),
				interval '1 week'
			) AS day
		)
		SELECT to_char(w.day, 'YYYY-MM-DD'),
		       COUNT(u.id)
		FROM weeks w
		LEFT JOIN users u ON u.is_guest = false AND u.created_at < w.day + interval '1 week'
		GROUP BY w.day
		ORDER BY w.day ASC`

	// Counts today's student activity (timeline events) except home page visits.
	analyticsUserActivityTodayCountSQL = `(
		SELECT COUNT(*)::bigint FROM (
			SELECT lc.id FROM link_clicks lc
			WHERE lc.user_id = u.id AND lc.clicked_at >= date_trunc('day', now())
			UNION ALL
			SELECT sc.id FROM service_clicks sc
			WHERE sc.user_id = u.id AND sc.clicked_at >= date_trunc('day', now())
			UNION ALL
			SELECT r.id FROM reports r
			WHERE r.user_id = u.id AND r.created_at >= date_trunc('day', now())
			UNION ALL
			SELECT c.id FROM contributions c
			WHERE c.user_id = u.id AND c.created_at >= date_trunc('day', now())
			UNION ALL
			SELECT f.id FROM feedback f
			WHERE f.user_id = u.id AND f.created_at >= date_trunc('day', now())
			UNION ALL
			SELECT fe.id FROM favorite_events fe
			WHERE fe.user_id = u.id AND fe.created_at >= date_trunc('day', now())
			UNION ALL
			SELECT se.id FROM search_events se
			WHERE se.user_id = u.id AND se.created_at >= date_trunc('day', now())
			UNION ALL
			SELECT pie.id FROM pwa_install_events pie
			WHERE pie.user_id = u.id AND pie.created_at >= date_trunc('day', now())
			UNION ALL
			SELECT pv.id FROM page_views pv
			WHERE pv.user_id = u.id AND pv.visited_at >= date_trunc('day', now())
			  AND lower(COALESCE(pv.page, 'home')) <> 'home'
		) activity_today
	)`

	// A visitor is anyone with a page view or meaningful activity today. Link opens are
	// gated behind signup, so a click without a page_views row still means the
	// person was on the site (e.g. visit POST failed or session was re-bootstrapped).
	// Searches and PWA installs count too — a student who only does those still "visited" today.
	analyticsVisitorsTodayPresenceSQL = `
		EXISTS (SELECT 1 FROM page_views pv WHERE pv.user_id = u.id AND pv.visited_at >= date_trunc('day', now()))
		OR EXISTS (SELECT 1 FROM link_clicks lc WHERE lc.user_id = u.id AND lc.clicked_at >= date_trunc('day', now()))
		OR EXISTS (SELECT 1 FROM service_clicks sc WHERE sc.user_id = u.id AND sc.clicked_at >= date_trunc('day', now()))
		OR EXISTS (SELECT 1 FROM reports r WHERE r.user_id = u.id AND r.created_at >= date_trunc('day', now()))
		OR EXISTS (SELECT 1 FROM contributions c WHERE c.user_id = u.id AND c.created_at >= date_trunc('day', now()))
		OR EXISTS (SELECT 1 FROM feedback f WHERE f.user_id = u.id AND f.created_at >= date_trunc('day', now()))
		OR EXISTS (SELECT 1 FROM favorite_events fe WHERE fe.user_id = u.id AND fe.created_at >= date_trunc('day', now()))
		OR EXISTS (SELECT 1 FROM search_events se WHERE se.user_id = u.id AND se.created_at >= date_trunc('day', now()))
		OR EXISTS (SELECT 1 FROM pwa_install_events pie WHERE pie.user_id = u.id AND pie.created_at >= date_trunc('day', now()))`

	analyticsVisitorsTodayByClicksQuery = `
		SELECT u.id, COALESCE(u.first_name, ''), COALESCE(u.last_name, ''), COALESCE(u.number, 0),
		       ` + analyticsUserActivityTodayCountSQL + ` AS clicks
		FROM users u
		WHERE ` + analyticsVisitorsTodayPresenceSQL + `
		ORDER BY clicks DESC, u.first_name ASC, u.last_name ASC, u.id ASC
		LIMIT $1 OFFSET $2`

	analyticsVisitorsTodayByNameQuery = `
		SELECT u.id, COALESCE(u.first_name, ''), COALESCE(u.last_name, ''), COALESCE(u.number, 0),
		       ` + analyticsUserActivityTodayCountSQL + ` AS clicks
		FROM users u
		WHERE ` + analyticsVisitorsTodayPresenceSQL + `
		ORDER BY u.first_name ASC, u.last_name ASC, u.id ASC
		LIMIT $1 OFFSET $2`

	analyticsNewStudentsTodayQuery = `
		SELECT u.id, COALESCE(u.first_name, ''), COALESCE(u.last_name, ''), COALESCE(u.number, 0), 0
		FROM users u
		WHERE u.is_guest = false AND u.created_at >= date_trunc('day', now())
		ORDER BY u.created_at DESC, u.id DESC
		LIMIT 50`

	analyticsTopCoursesQuery = `
		SELECT id, name, code, clicks, program_name FROM (
			SELECT c.id, c.name, c.code, COUNT(*)::int AS clicks, COALESCE((
				SELECT string_agg(DISTINCT pr.name, ' · ' ORDER BY pr.name)
				FROM course_placements pl
				JOIN semesters s ON s.id = pl.semester_id
				JOIN years y ON y.id = s.year_id
				JOIN programs pr ON pr.id = y.program_id
				WHERE pl.course_id = c.id
			), '') AS program_name
			FROM link_clicks lc
			JOIN links l ON l.id = lc.link_id
			JOIN courses c ON c.id = l.course_id
			WHERE lc.clicked_at >= now() - make_interval(days => $1)
			GROUP BY c.id, c.name, c.code
			UNION ALL
			SELECT es.id, es.title, 'extra', COUNT(*)::int, 'Extra'
			FROM link_clicks lc
			JOIN extra_links el ON el.id = lc.extra_link_id
			JOIN extra_sections es ON es.id = el.section_id
			WHERE lc.clicked_at >= now() - make_interval(days => $1)
			GROUP BY es.id, es.title
		) ranked
		ORDER BY clicks DESC, name ASC
		LIMIT 50`

	analyticsTopCoursesAllTimeQuery = `
		SELECT id, name, code, clicks, program_name FROM (
			SELECT c.id, c.name, c.code, COUNT(*)::int AS clicks, COALESCE((
				SELECT string_agg(DISTINCT pr.name, ' · ' ORDER BY pr.name)
				FROM course_placements pl
				JOIN semesters s ON s.id = pl.semester_id
				JOIN years y ON y.id = s.year_id
				JOIN programs pr ON pr.id = y.program_id
				WHERE pl.course_id = c.id
			), '') AS program_name
			FROM link_clicks lc
			JOIN links l ON l.id = lc.link_id
			JOIN courses c ON c.id = l.course_id
			GROUP BY c.id, c.name, c.code
			UNION ALL
			SELECT es.id, es.title, 'extra', COUNT(*)::int, 'Extra'
			FROM link_clicks lc
			JOIN extra_links el ON el.id = lc.extra_link_id
			JOIN extra_sections es ON es.id = el.section_id
			GROUP BY es.id, es.title
		) ranked
		ORDER BY clicks DESC, name ASC
		LIMIT 50`

	analyticsTopServicesQuery = `
		SELECT s.id, s.title, COALESCE(s.category, ''), COUNT(*)::int
		FROM service_clicks sc
		JOIN services s ON s.id = sc.service_id
		WHERE sc.clicked_at >= now() - make_interval(days => $1)
		GROUP BY s.id, s.title, s.category
		ORDER BY COUNT(*) DESC, s.title ASC
		LIMIT 50`

	analyticsTopServicesAllTimeQuery = `
		SELECT s.id, s.title, COALESCE(s.category, ''), COUNT(*)::int
		FROM service_clicks sc
		JOIN services s ON s.id = sc.service_id
		GROUP BY s.id, s.title, s.category
		ORDER BY COUNT(*) DESC, s.title ASC
		LIMIT 50`

	analyticsZeroClickCoursesQuery = `
		SELECT id, name, code, 0, program_name FROM (
			SELECT c.id, c.name, c.code, COALESCE((
				SELECT string_agg(DISTINCT pr.name, ' · ' ORDER BY pr.name)
				FROM course_placements pl
				JOIN semesters s ON s.id = pl.semester_id
				JOIN years y ON y.id = s.year_id
				JOIN programs pr ON pr.id = y.program_id
				WHERE pl.course_id = c.id
			), '') AS program_name
			FROM courses c
			WHERE EXISTS (SELECT 1 FROM links l WHERE l.course_id = c.id)
			  AND NOT EXISTS (
				SELECT 1 FROM links l
				JOIN link_clicks lc ON lc.link_id = l.id AND lc.clicked_at >= now() - make_interval(days => $1)
				WHERE l.course_id = c.id
			  )
			UNION ALL
			SELECT es.id, es.title, 'extra', 'Extra'
			FROM extra_sections es
			WHERE EXISTS (SELECT 1 FROM extra_links el WHERE el.section_id = es.id)
			  AND NOT EXISTS (
				SELECT 1 FROM extra_links el
				JOIN link_clicks lc ON lc.extra_link_id = el.id AND lc.clicked_at >= now() - make_interval(days => $1)
				WHERE el.section_id = es.id
			  )
		) gaps
		ORDER BY name ASC
		LIMIT 50`

	analyticsZeroClickCoursesAllTimeQuery = `
		SELECT id, name, code, 0, program_name FROM (
			SELECT c.id, c.name, c.code, COALESCE((
				SELECT string_agg(DISTINCT pr.name, ' · ' ORDER BY pr.name)
				FROM course_placements pl
				JOIN semesters s ON s.id = pl.semester_id
				JOIN years y ON y.id = s.year_id
				JOIN programs pr ON pr.id = y.program_id
				WHERE pl.course_id = c.id
			), '') AS program_name
			FROM courses c
			WHERE EXISTS (SELECT 1 FROM links l WHERE l.course_id = c.id)
			  AND NOT EXISTS (
				SELECT 1 FROM links l
				JOIN link_clicks lc ON lc.link_id = l.id
				WHERE l.course_id = c.id
			  )
			UNION ALL
			SELECT es.id, es.title, 'extra', 'Extra'
			FROM extra_sections es
			WHERE EXISTS (SELECT 1 FROM extra_links el WHERE el.section_id = es.id)
			  AND NOT EXISTS (
				SELECT 1 FROM extra_links el
				JOIN link_clicks lc ON lc.extra_link_id = el.id
				WHERE el.section_id = es.id
			  )
		) gaps
		ORDER BY name ASC
		LIMIT 50`

	analyticsZeroClickServicesQuery = `
		SELECT s.id, s.title, COALESCE(s.category, ''), 0
		FROM services s
		WHERE s.status <> 'frozen'
		  AND NOT EXISTS (
			SELECT 1 FROM service_clicks sc
			WHERE sc.service_id = s.id AND sc.clicked_at >= now() - make_interval(days => $1)
		  )
		ORDER BY s.title ASC
		LIMIT 50`

	analyticsZeroClickServicesAllTimeQuery = `
		SELECT s.id, s.title, COALESCE(s.category, ''), 0
		FROM services s
		WHERE s.status <> 'frozen'
		  AND NOT EXISTS (
			SELECT 1 FROM service_clicks sc WHERE sc.service_id = s.id
		  )
		ORDER BY s.title ASC
		LIMIT 50`

	analyticsZeroClickLinksQuery = `
		SELECT kind, id, label, course_name, program_name FROM (
			SELECT 'link'::text AS kind, l.id, COALESCE(l.label, 'Link') AS label, c.name AS course_name,
			       COALESCE((
				SELECT string_agg(DISTINCT pr.name, ' · ' ORDER BY pr.name)
				FROM course_placements pl
				JOIN semesters s ON s.id = pl.semester_id
				JOIN years y ON y.id = s.year_id
				JOIN programs pr ON pr.id = y.program_id
				WHERE pl.course_id = c.id
			       ), '') AS program_name
			FROM links l
			JOIN courses c ON c.id = l.course_id
			WHERE NOT EXISTS (
				SELECT 1 FROM link_clicks lc
				WHERE lc.link_id = l.id AND lc.clicked_at >= now() - make_interval(days => $1)
			)
			UNION ALL
			SELECT 'extra_link', el.id, COALESCE(el.label, 'Link'), es.title, ''
			FROM extra_links el
			JOIN extra_sections es ON es.id = el.section_id
			WHERE NOT EXISTS (
				SELECT 1 FROM link_clicks lc
				WHERE lc.extra_link_id = el.id AND lc.clicked_at >= now() - make_interval(days => $1)
			)
		) gaps
		ORDER BY course_name ASC, label ASC
		LIMIT 50`

	analyticsZeroClickLinksAllTimeQuery = `
		SELECT kind, id, label, course_name, program_name FROM (
			SELECT 'link'::text AS kind, l.id, COALESCE(l.label, 'Link') AS label, c.name AS course_name,
			       COALESCE((
				SELECT string_agg(DISTINCT pr.name, ' · ' ORDER BY pr.name)
				FROM course_placements pl
				JOIN semesters s ON s.id = pl.semester_id
				JOIN years y ON y.id = s.year_id
				JOIN programs pr ON pr.id = y.program_id
				WHERE pl.course_id = c.id
			       ), '') AS program_name
			FROM links l
			JOIN courses c ON c.id = l.course_id
			WHERE NOT EXISTS (
				SELECT 1 FROM link_clicks lc WHERE lc.link_id = l.id
			)
			UNION ALL
			SELECT 'extra_link', el.id, COALESCE(el.label, 'Link'), es.title, ''
			FROM extra_links el
			JOIN extra_sections es ON es.id = el.section_id
			WHERE NOT EXISTS (
				SELECT 1 FROM link_clicks lc WHERE lc.extra_link_id = el.id
			)
		) gaps
		ORDER BY course_name ASC, label ASC
		LIMIT 50`

	analyticsTopFavoritesQuery = `
		SELECT c.id, c.name, c.code, COUNT(*)::int, COALESCE((
			SELECT string_agg(DISTINCT pr.name, ' · ' ORDER BY pr.name)
			FROM course_placements pl
			JOIN semesters s ON s.id = pl.semester_id
			JOIN years y ON y.id = s.year_id
			JOIN programs pr ON pr.id = y.program_id
			WHERE pl.course_id = c.id
		), '')
		FROM users u
		CROSS JOIN LATERAL unnest(u.favorite_course_ids) AS cid
		JOIN courses c ON c.id = cid
		WHERE u.is_guest = false
		GROUP BY c.id, c.name, c.code
		ORDER BY COUNT(*) DESC, c.name ASC
		LIMIT 50`

	analyticsVisitHeatmapQuery = `
		SELECT EXTRACT(DOW FROM visited_at)::int, EXTRACT(HOUR FROM visited_at)::int, COUNT(*)::int
		FROM page_views
		WHERE visited_at >= now() - make_interval(days => $1)
		GROUP BY 1, 2`

	analyticsVisitHeatmapAllTimeQuery = `
		SELECT EXTRACT(DOW FROM visited_at)::int, EXTRACT(HOUR FROM visited_at)::int, COUNT(*)::int
		FROM page_views
		GROUP BY 1, 2`

	analyticsClickHeatmapQuery = `
		SELECT EXTRACT(DOW FROM clicked_at)::int, EXTRACT(HOUR FROM clicked_at)::int, COUNT(*)::int
		FROM link_clicks
		WHERE clicked_at >= now() - make_interval(days => $1)
		GROUP BY 1, 2`

	analyticsClickHeatmapAllTimeQuery = `
		SELECT EXTRACT(DOW FROM clicked_at)::int, EXTRACT(HOUR FROM clicked_at)::int, COUNT(*)::int
		FROM link_clicks
		GROUP BY 1, 2`

	analyticsSearchTermsQuery = `
		SELECT query, COUNT(*)::int
		FROM search_events
		WHERE created_at >= now() - make_interval(days => $1)
		GROUP BY query
		ORDER BY COUNT(*) DESC, query ASC
		LIMIT 50`

	analyticsSearchTermsAllTimeQuery = `
		SELECT query, COUNT(*)::int
		FROM search_events
		GROUP BY query
		ORDER BY COUNT(*) DESC, query ASC
		LIMIT 50`

	// Actor breakdowns: who interacted, with per-person counts (multi-clicks included).
	analyticsActorsLinkQuery = `
		SELECT u.id, COALESCE(u.first_name, ''), COALESCE(u.last_name, ''), COALESCE(u.number, 0), COUNT(*)::int
		FROM link_clicks lc
		JOIN users u ON u.id = lc.user_id
		WHERE lc.link_id = $1 AND lc.clicked_at >= $2
		GROUP BY u.id, u.first_name, u.last_name, u.number
		ORDER BY COUNT(*) DESC, u.first_name ASC, u.last_name ASC, u.id ASC
		LIMIT 100`

	analyticsActorsExtraLinkQuery = `
		SELECT u.id, COALESCE(u.first_name, ''), COALESCE(u.last_name, ''), COALESCE(u.number, 0), COUNT(*)::int
		FROM link_clicks lc
		JOIN users u ON u.id = lc.user_id
		WHERE lc.extra_link_id = $1 AND lc.clicked_at >= $2
		GROUP BY u.id, u.first_name, u.last_name, u.number
		ORDER BY COUNT(*) DESC, u.first_name ASC, u.last_name ASC, u.id ASC
		LIMIT 100`

	analyticsActorsCourseQuery = `
		SELECT u.id, COALESCE(u.first_name, ''), COALESCE(u.last_name, ''), COALESCE(u.number, 0), COUNT(*)::int
		FROM link_clicks lc
		JOIN links l ON l.id = lc.link_id
		JOIN users u ON u.id = lc.user_id
		WHERE l.course_id = $1 AND lc.clicked_at >= $2
		GROUP BY u.id, u.first_name, u.last_name, u.number
		ORDER BY COUNT(*) DESC, u.first_name ASC, u.last_name ASC, u.id ASC
		LIMIT 100`

	analyticsActorsExtraSectionQuery = `
		SELECT u.id, COALESCE(u.first_name, ''), COALESCE(u.last_name, ''), COALESCE(u.number, 0), COUNT(*)::int
		FROM link_clicks lc
		JOIN extra_links el ON el.id = lc.extra_link_id
		JOIN users u ON u.id = lc.user_id
		WHERE el.section_id = $1 AND lc.clicked_at >= $2
		GROUP BY u.id, u.first_name, u.last_name, u.number
		ORDER BY COUNT(*) DESC, u.first_name ASC, u.last_name ASC, u.id ASC
		LIMIT 100`

	analyticsActorsServiceQuery = `
		SELECT u.id, COALESCE(u.first_name, ''), COALESCE(u.last_name, ''), COALESCE(u.number, 0), COUNT(*)::int
		FROM service_clicks sc
		JOIN users u ON u.id = sc.user_id
		WHERE sc.service_id = $1 AND sc.clicked_at >= $2
		GROUP BY u.id, u.first_name, u.last_name, u.number
		ORDER BY COUNT(*) DESC, u.first_name ASC, u.last_name ASC, u.id ASC
		LIMIT 100`

	analyticsActorsFavoriteQuery = `
		SELECT u.id, COALESCE(u.first_name, ''), COALESCE(u.last_name, ''), COALESCE(u.number, 0), 1
		FROM users u
		WHERE u.is_guest = false AND u.favorite_course_ids @> ARRAY[$1::integer]
		ORDER BY u.first_name ASC, u.last_name ASC, u.id ASC
		LIMIT 100`

	analyticsActorsSearchQuery = `
		SELECT u.id, COALESCE(u.first_name, ''), COALESCE(u.last_name, ''), COALESCE(u.number, 0), COUNT(*)::int
		FROM search_events se
		JOIN users u ON u.id = se.user_id
		WHERE se.query = $1 AND se.created_at >= $2
		GROUP BY u.id, u.first_name, u.last_name, u.number
		ORDER BY COUNT(*) DESC, u.first_name ASC, u.last_name ASC, u.id ASC
		LIMIT 100`

	analyticsActorsDeviceQuery = `
		SELECT u.id, COALESCE(u.first_name, ''), COALESCE(u.last_name, ''), COALESCE(u.number, 0), 1
		FROM users u
		WHERE EXISTS (
			SELECT 1 FROM page_views pv
			WHERE pv.user_id = u.id
			  AND pv.visited_at >= $2
			  AND pv.device_type = $1
		)
		ORDER BY u.first_name ASC, u.last_name ASC, u.id ASC
		LIMIT 100`

	analyticsActorsDeviceBothQuery = `
		SELECT u.id, COALESCE(u.first_name, ''), COALESCE(u.last_name, ''), COALESCE(u.number, 0), 1
		FROM users u
		WHERE (
			SELECT COUNT(DISTINCT pv.device_type)
			FROM page_views pv
			WHERE pv.user_id = u.id
			  AND pv.visited_at >= $1
			  AND pv.device_type IS NOT NULL
		) > 1
		ORDER BY u.first_name ASC, u.last_name ASC, u.id ASC
		LIMIT 100`

	insertSearchEventQuery = `
		WITH updated AS (
			UPDATE search_events
			SET query = $2, created_at = now()
			WHERE id = (
				SELECT id FROM search_events
				WHERE user_id = $1
				  AND created_at >= now() - interval '30 seconds'
				  AND ($2 LIKE query || '%' OR query LIKE $2 || '%')
				ORDER BY created_at DESC
				LIMIT 1
			)
			RETURNING id
		)
		INSERT INTO search_events (user_id, query)
		SELECT $1, $2
		WHERE NOT EXISTS (SELECT 1 FROM updated)`

	insertPwaInstallEventQuery = `
		WITH touch AS (UPDATE users SET last_seen_at = now() WHERE id = $1)
		INSERT INTO pwa_install_events (user_id, device_type)
		VALUES ($1, $2)`
)

// Page Views Queries
const (
	// One statement keeps the visit row and the last_seen_at touch atomic.
	insertPageViewQuery = `WITH visit AS (INSERT INTO page_views (page,user_id,device_type) VALUES ($1,$2,$3)) UPDATE users SET last_seen_at = now() WHERE id = $2`
	GetPageViewQuery    = `SELECT id, page, visited_at FROM page_views ORDER BY visited_at DESC LIMIT 500`
)

// Link Clicks Queries
const (
	insertLinkClickQuery = `WITH click AS (INSERT INTO link_clicks (link_id,extra_link_id,user_id,program_id) VALUES ($1,$2,$3,$4)) UPDATE users SET last_seen_at = now() WHERE id = $3`
	GetLinkClickQuery    = `SELECT id, link_id, extra_link_id, clicked_at FROM link_clicks ORDER BY clicked_at DESC LIMIT 500`
)

// Courses Queries
const (
	getCourseByIDQuery      = `SELECT id, name, code, is_optional FROM courses WHERE id = $1`
	deleteCourseQuery       = `DELETE FROM courses WHERE id = $1`
	updateCourseQuery       = `UPDATE courses SET name = $1, code = $2 WHERE id = $3`
	findCourseIDByCodeQuery = `
		SELECT id FROM courses
		WHERE lower(trim(code)) = lower(trim($1))
		LIMIT 1`
	insertCanonicalCourseQuery = `INSERT INTO courses (name, code, is_optional) VALUES ($1, $2, false) RETURNING id`
	insertCoursePlacementQuery = `
		INSERT INTO course_placements (course_id, semester_id, display_order, is_optional)
		VALUES ($1, $2, $3, $4)`
	updateCoursePlacementQuery = `
		UPDATE course_placements SET semester_id = $1, display_order = $2
		WHERE id = $3 AND course_id = $4`
	updateCoursePlacementOptionalQuery = `
		UPDATE course_placements SET is_optional = $1
		WHERE id = $2 AND course_id = $3`
	deleteCoursePlacementQuery = `DELETE FROM course_placements WHERE id = $1 AND course_id = $2`
	deleteOrphanCourseQuery    = `
		DELETE FROM courses c
		WHERE c.id = $1
		  AND NOT EXISTS (SELECT 1 FROM course_placements p WHERE p.course_id = c.id)`
)

// Links Queries
const (
	deleteLinkQuery = `DELETE FROM links WHERE id = $1`
	updateLinkQuery = `UPDATE links SET type = $1, url = $2, label = $3, note = $4, content_type = $5 WHERE id = $6`
	insertLinkQuery = `INSERT INTO links (course_id, type, url, label, note, content_type, display_order) VALUES ($1, $2, $3, $4, $5, $6, $7)`
)

// Extra sections queries
const (
	listExtraSectionsQuery         = `SELECT id, title, icon, display_order FROM extra_sections ORDER BY display_order ASC`
	insertExtraSectionQuery        = `INSERT INTO extra_sections (title, icon, display_order) VALUES ($1, $2, $3)`
	updateExtraSectionQuery        = `UPDATE extra_sections SET title = $1, icon = $2 WHERE id = $3`
	deleteExtraSectionQuery        = `DELETE FROM extra_sections WHERE id = $1`
	deleteExtraLinksBySectionQuery = `DELETE FROM extra_links WHERE section_id = $1`
)

// Extra links queries
const (
	listExtraLinksQuery  = `SELECT id, section_id, type, url, label, note, content_type, display_order FROM extra_links ORDER BY display_order ASC`
	insertExtraLinkQuery = `INSERT INTO extra_links (section_id, type, url, label, note, content_type, display_order) VALUES ($1, $2, $3, $4, $5, $6, $7)`
	updateExtraLinkQuery = `UPDATE extra_links SET type = $1, url = $2, label = $3, note = $4, content_type = $5 WHERE id = $6`
	deleteExtraLinkQuery = `DELETE FROM extra_links WHERE id = $1`
)

// Feedbacks Queries
const (
	deleteFeedbackQuery = `DELETE FROM feedback WHERE id = $1`
	updateFeedbackQuery = `UPDATE feedback SET status = $1 WHERE id = $2`
	insertFeedbackQuery = `INSERT INTO feedback (category, rating, message, user_id) VALUES ($1, $2, $3, $4)`

	listFeedbackBaseQuery        = `SELECT id, category, rating, message, status, created_at, user_id FROM feedback`
	listFeedbackNoFilterQuery    = listFeedbackBaseQuery + ` ORDER BY created_at DESC LIMIT $1 OFFSET $2`
	listFeedbackWithStatusQuery  = listFeedbackBaseQuery + ` WHERE status = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`
	listFeedbackWithQQuery       = listFeedbackBaseQuery + ` WHERE (category ILIKE $1 OR message ILIKE $1) ORDER BY created_at DESC LIMIT $2 OFFSET $3`
	listFeedbackWithQStatusQuery = listFeedbackBaseQuery + ` WHERE (category ILIKE $1 OR message ILIKE $1) AND status = $2 ORDER BY created_at DESC LIMIT $3 OFFSET $4`
)

// Reports Queries
const (
	deleteReportQuery = `DELETE FROM reports WHERE id = $1`
	updateReportQuery = `UPDATE reports SET status = $1 WHERE id = $2`
	insertReportQuery = `INSERT INTO reports (course_name, link_url, description, user_id) VALUES ($1, $2, $3, $4)`

	listReportsBaseQuery        = `SELECT id, course_name, link_url, description, status, created_at, user_id FROM reports`
	listReportsNoFilterQuery    = listReportsBaseQuery + ` ORDER BY created_at DESC LIMIT $1 OFFSET $2`
	listReportsWithStatusQuery  = listReportsBaseQuery + ` WHERE status = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`
	listReportsWithQQuery       = listReportsBaseQuery + ` WHERE (course_name ILIKE $1 OR description ILIKE $1 OR link_url ILIKE $1) ORDER BY created_at DESC LIMIT $2 OFFSET $3`
	listReportsWithQStatusQuery = listReportsBaseQuery + ` WHERE (course_name ILIKE $1 OR description ILIKE $1 OR link_url ILIKE $1) AND status = $2 ORDER BY created_at DESC LIMIT $3 OFFSET $4`
)

// Contributions Queries
const (
	deleteContributionQuery = `DELETE FROM contributions WHERE id = $1`
	updateContributionQuery = `UPDATE contributions SET status = $1 WHERE id = $2`
	insertContributionQuery = `INSERT INTO contributions (course_name, link_url, note, user_id) VALUES ($1, $2, $3, $4)`

	listContributionsBaseQuery        = `SELECT id, course_name, link_url, note, status, created_at, user_id FROM contributions`
	listContributionsNoFilterQuery    = listContributionsBaseQuery + ` ORDER BY created_at DESC LIMIT $1 OFFSET $2`
	listContributionsWithStatusQuery  = listContributionsBaseQuery + ` WHERE status = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`
	listContributionsWithQQuery       = listContributionsBaseQuery + ` WHERE (course_name ILIKE $1 OR link_url ILIKE $1 OR note ILIKE $1 ) ORDER BY created_at DESC LIMIT $2 OFFSET $3`
	listContributionsWithQStatusQuery = listContributionsBaseQuery + ` WHERE (course_name ILIKE $1 OR link_url ILIKE $1 OR note ILIKE $1) AND status = $2 ORDER BY created_at DESC LIMIT $3 OFFSET $4`
)

// SEO Queries
const (
	getSEOCoursePlacementsQuery = `
		SELECT c.id, c.name, c.code, pl.is_optional,
		       p.id, p.name, y.name, s.name
		FROM courses c
		JOIN course_placements pl ON pl.course_id = c.id
		JOIN semesters s ON pl.semester_id = s.id
		JOIN years y ON s.year_id = y.id
		JOIN programs p ON y.program_id = p.id
		WHERE LOWER(TRIM(c.code)) = LOWER(TRIM($1))
		ORDER BY p.display_order, y.display_order, s.display_order, pl.display_order`

	listSEOLinksByCourseIDsQuery = `
		SELECT l.id, l.label, l.url, COALESCE(l.note, ''),
		       COALESCE(l.content_type, ''), COALESCE(l.type, '')
		FROM links l
		WHERE l.course_id IN (%s)
		ORDER BY l.display_order ASC`

	listSEOCourseCodesForSitemapQuery = `
		SELECT DISTINCT LOWER(TRIM(code))
		FROM courses
		WHERE code IS NOT NULL AND TRIM(code) <> ''
		ORDER BY 1`

	listSEOProgramsQuery = `SELECT id, name FROM programs ORDER BY display_order ASC`

	listSEOCoursesIndexQuery = `
		SELECT DISTINCT ON (LOWER(TRIM(c.code)))
		       LOWER(TRIM(c.code)), c.name, p.name
		FROM courses c
		JOIN course_placements pl ON pl.course_id = c.id
		JOIN semesters s ON pl.semester_id = s.id
		JOIN years y ON s.year_id = y.id
		JOIN programs p ON y.program_id = p.id
		WHERE c.code IS NOT NULL AND TRIM(c.code) <> ''
		ORDER BY LOWER(TRIM(c.code)), p.display_order, pl.display_order`

	listSEOProgramCoursesQuery = `
		SELECT DISTINCT ON (LOWER(TRIM(c.code))) LOWER(TRIM(c.code)), c.name
		FROM courses c
		JOIN course_placements pl ON pl.course_id = c.id
		JOIN semesters s ON pl.semester_id = s.id
		JOIN years y ON s.year_id = y.id
		WHERE y.program_id = $1 AND c.code IS NOT NULL AND TRIM(c.code) <> ''
		ORDER BY LOWER(TRIM(c.code)), pl.display_order`
)

// Contents Queries
const (
	getContentQuery = `
	WITH content AS (
		SELECT
			(SELECT COALESCE(json_agg(y ORDER BY display_order ASC), '[]') FROM years y) as years,
			(SELECT COALESCE(json_agg(c ORDER BY c.display_order ASC), '[]') FROM (
				SELECT c.id, pl.id AS placement_id, pl.semester_id, c.name, c.code, pl.is_optional, pl.display_order
				FROM course_placements pl
				JOIN courses c ON c.id = pl.course_id
			) c) as courses,
			(SELECT COALESCE(json_agg(p ORDER BY display_order ASC), '[]') FROM programs p) as programs,
			(SELECT COALESCE(json_agg(s ORDER BY display_order ASC), '[]') FROM semesters s) as semesters,
		(SELECT COALESCE(json_agg(el ORDER BY display_order ASC), '[]') FROM extra_links el) as extra_links,
		(SELECT COALESCE(json_agg(ex ORDER BY display_order ASC), '[]') FROM extra_sections ex) as extra_sections,
		(SELECT COALESCE(json_agg(l ORDER BY display_order ASC), '[]') FROM links l WHERE course_id IS NOT NULL) as links,
		(SELECT COALESCE(json_agg(s ORDER BY display_order ASC), '[]') FROM (
			SELECT id, title, owner_name, category, emoji, description, logo_url, phone, url, links, status, trial, started_at, expires_at, display_order
			FROM services
			WHERE status IN ('active', 'trial') AND expires_at > now()
		) s) as services
	)
	SELECT json_build_object(
		'years', years,
		'links', links,
		'courses', courses,
		'programs', programs,
		'semesters', semesters,
		'extra_links', extra_links,
		'extra_sections', extra_sections,
		'services', services
	) FROM content;
    `
)

// Service Queries
const (
	serviceColumns = `s.id, s.title, s.owner_name, s.category, s.emoji, COALESCE(s.description, ''), COALESCE(s.logo_url, ''), COALESCE(s.phone, ''), COALESCE(s.url, ''), s.links, s.status, s.trial, s.started_at, s.expires_at, s.display_order, s.created_at, s.updated_at`

	listServicesWithClicksQuery = `
		SELECT ` + serviceColumns + `, COALESCE(c.clicks, 0) AS clicks
		FROM services s
		LEFT JOIN (SELECT service_id, COUNT(*) AS clicks FROM service_clicks GROUP BY service_id) c ON c.service_id = s.id`

	listServicesSearchWhere = ` WHERE s.title ILIKE $1 OR s.owner_name ILIKE $2 OR s.description ILIKE $1`

	getServiceByIDQuery = `SELECT ` + serviceColumns + ` FROM services s WHERE s.id = $1`

	insertServiceQuery = `
		INSERT INTO services (title, owner_name, category, emoji, description, logo_url, phone, url, links, status, trial, started_at, expires_at, display_order)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
		RETURNING id`

	updateServiceQuery = `
		UPDATE services SET
			title = $1,
			owner_name = $2,
			category = $3,
			emoji = $4,
			description = $5,
			logo_url = $6,
			phone = $7,
			url = $8,
			links = $9,
			status = $10,
			trial = $11,
			started_at = $12,
			expires_at = $13,
			display_order = $14,
			updated_at = now()
		WHERE id = $15`

	deleteServiceQuery = `DELETE FROM services WHERE id = $1`

	renewServiceQuery = `
		UPDATE services SET
			started_at = expires_at,
			expires_at = expires_at + interval '1 month',
			status = 'active',
			trial = false,
			updated_at = now()
		WHERE id = $1`

	freezeExpiredServicesQuery = `
		UPDATE services SET status = 'frozen', updated_at = now()
		WHERE expires_at <= now() AND status IN ('trial', 'active')`

	setServiceStatusQuery = `UPDATE services SET status = $1, updated_at = now() WHERE id = $2`

	insertServiceClickQuery = `WITH click AS (INSERT INTO service_clicks (service_id, user_id, page_context, link_target, clicked_url, device_type) VALUES ($1, $2, $3, $4, $5, $6)) UPDATE users SET last_seen_at = now() WHERE id = $2`

	countServiceClicksQuery = `SELECT COUNT(*) FROM service_clicks WHERE service_id = $1`
)

const (
	checklistColumns = `c.id, c.title, c.description, c.items, c.status, c.display_order, COALESCE(c.user_id, 0), c.created_at, c.updated_at`

	listApprovedChecklistsQuery = `SELECT ` + checklistColumns + ` FROM checklists c WHERE c.status = 'approved' ORDER BY c.display_order ASC, c.id ASC`

	listChecklistsBaseQuery        = `SELECT ` + checklistColumns + ` FROM checklists c`
	listChecklistsSearchWhere      = `(c.title ILIKE $1 OR c.description ILIKE $1 OR EXISTS (SELECT 1 FROM jsonb_path_query(c.items, 'strict $.** ? (@.type() == "string")') AS v(val) WHERE v.val #>> '{}' ILIKE $1))`
	listChecklistsOrder            = ` ORDER BY c.created_at DESC, c.id DESC`
	listChecklistsNoFilterQuery    = listChecklistsBaseQuery + listChecklistsOrder + ` LIMIT $1 OFFSET $2`
	listChecklistsWithStatusQuery  = listChecklistsBaseQuery + ` WHERE c.status = $1` + listChecklistsOrder + ` LIMIT $2 OFFSET $3`
	listChecklistsWithQQuery       = listChecklistsBaseQuery + ` WHERE ` + listChecklistsSearchWhere + listChecklistsOrder + ` LIMIT $2 OFFSET $3`
	listChecklistsWithQStatusQuery = listChecklistsBaseQuery + ` WHERE ` + listChecklistsSearchWhere + ` AND c.status = $2` + listChecklistsOrder + ` LIMIT $3 OFFSET $4`

	getChecklistByIDQuery = `SELECT ` + checklistColumns + ` FROM checklists c WHERE c.id = $1`

	insertChecklistQuery = `
		INSERT INTO checklists (title, description, items, status, display_order, user_id)
		VALUES ($1, $2, $3, $4, $5, $6)
		RETURNING id`

	updateChecklistQuery = `
		UPDATE checklists SET
			title = $1,
			description = $2,
			items = $3,
			status = $4,
			display_order = $5,
			updated_at = now()
		WHERE id = $6`

	deleteChecklistQuery = `DELETE FROM checklists WHERE id = $1`
)
