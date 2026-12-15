# frontend-cahier

The "Cahiers" redesign of the Info Links student pages. Each program is a notebook on a shelf, the pages are Seyès grid paper with a red margin, and access notes like "mail l jem3a" are handwritten in red next to each link. English, French and Arabic (right to left), light and dark, installable as an app.

It replaces the student pages only. The admin panel stays in `frontend/`.

## How the server uses it

When `frontend-cahier/dist` is built, the Go server (`internal/api/router.go`):

- serves `frontend-cahier/dist/index.html` for `/`, `/tips`, `/checklists`, `/report-submit`, `/feedback` and `/about`;
- keeps serving `frontend/dist/index.html` for `/admin` and `/admin-gate`;
- looks for static files in `frontend-cahier/dist` first, then in `frontend/dist`, so the admin panel's assets still load.

Without `frontend-cahier/dist`, everything is served from `frontend/` exactly as before. The Docker image builds both.

## Run it

Start the Go server on port 8080 (see the root README), then:

```bash
cd frontend-cahier
npm ci
npm run dev        # http://localhost:5173, proxies /api and the SEO routes to :8080
npm test           # vitest, uses ../db/test-data.json
npm run build      # dist/, then the Go server on :8080 serves it
```

`npm run icons` redraws the app icons in `public/icons/`.

## API

It uses the existing endpoints:

- `GET /api/content`, `GET /api/services`
- `POST /api/users/guest`, `POST /api/users/register`, `POST /api/users/login`, `GET /api/users/me`
- `POST` and `DELETE /api/users/me/favorites/{id}`
- `POST /api/reports`, `POST /api/contributions` (in the admin panel's `[Type:…] [Content:…]` note format), `POST /api/feedback`
- `POST /api/page_views`, `/api/link_clicks`, `/api/service_clicks`, `/api/search_events`

Two sections appear only when their endpoint answers:

- **Companies**: `GET /api/companies` and `POST /api/companies {name, url, specialisation, location, description}`. The backend doesn't have them yet.
- **Checklists**: `GET /api/checklists` and `POST /api/checklists`, added in the checklists PR.

## Layout

```
src/
  core/     api, data (catalog from /api/content), router, search, session, state, i18n, html
  views/    directory, sections, checklists, forms, parts
  ui/       shell (masthead, tabs, footer), auth, links, modal, suggest, toast, focus
  i18n/     en, fr, ar
  styles/   tokens, base, layout, components, directory, motion
public/icons/
scripts/make-icons.mjs
```

## Notes

- The service worker is `/sw.js` for the whole site. Visitors who still have the current frontend's service worker see the old pages once more; the new one takes over on their next visit.
- Inside the admin panel, its own links (Home, About) still open the current frontend's pages until the page is reloaded.
- `/about` opens the course list.
- Link addresses are never in the page for guests: signing in reveals them, and every link opens through a confirmation that shows the real address.
