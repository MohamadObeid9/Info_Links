# Frontend redesign: "Cahiers"

**Live preview: https://infolinks.rachadghanem.com** (also at https://infolinks-redesign.vercel.app). The preview runs on a static host with a copy of the data; the code in this repo talks to the real API.

The redesign of the public student pages, the winning entry of the frontend redesign competition. The code is in [`frontend-cahier/`](../frontend-cahier/README.md).

- Each program is a notebook on a shelf, with a saturated cover and its name label. The other sections (Extra, Community, Companies, Checklists, Tips, My courses) are thinner notebooks.
- Pages are Seyès grid paper with a red margin, and each semester's number is written big in it. Access notes like "mail l jem3a" are handwritten in red next to the link, so students see them before they click.
- English, French and Arabic (right to left), light and dark themes, installable as an app.

## What changes on the site

- The student pages (`/`, `/tips`, `/checklists`, `/report-submit`, `/feedback`, `/about`) are served from `frontend-cahier/dist`.
- `/admin` and `/admin-gate` keep the current admin panel from `frontend/`, untouched.
- The SEO pages (`/course/...`, `/program/...`, `/courses`, the sitemap) are unchanged.
- The Docker image and CI build and test both frontends. Without `frontend-cahier/dist`, the server serves `frontend/` everywhere, as before.

It uses the existing API: content, services, the student sign-in, favorites, reports, contributions, feedback and the analytics events. Companies and Checklists show up once their endpoints exist (see [`frontend-cahier/README.md`](../frontend-cahier/README.md#api)).
