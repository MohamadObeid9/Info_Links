# Frontend redesign entry: "Cahiers"

**Live preview: https://infolinks.rachadghanem.com** (also at https://infolinks-redesign.vercel.app)

A redesign of the public student pages for the frontend redesign competition, built from the brief and the `infolinks-backup-2026-12-04.json` dataset.

- Each program is a notebook on a shelf, with a saturated cover and its name label. The other sections (Extra, Community, Companies, Checklists, Tips, My courses) are thinner notebooks.
- Pages are Seyès grid paper with a red margin, and each semester's number is written big in it. Access notes like "mail l jem3a" are handwritten in red next to the link, so students see them before they click.
- English, French and Arabic (right to left), light and dark themes, installable as an app, and the course list works offline after the first visit.
- It talks to the same API as the current site (`/api/content`, the student sign-in, favorites, reports, contributions, feedback and checklists), so it can run on the existing Go backend. The admin panel is not touched.
- On a static host (like the preview above) it falls back to the dataset, with sample data for Community and Companies, and sign-ins and submissions stay in the browser.
