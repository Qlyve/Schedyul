# Schedyul

An offline-first, **Zero-Data (BYOD)** university course extractor, constraint-based schedule generator, and Plan A/B/C backup toolkit built with TypeScript, React 19, Vite, and Tailwind CSS.

## Privacy Guarantee (Zero-Data BYOD)
- **Zero private university data is stored in this repository.**
- All imported course JSON files and saved plans stay strictly local inside your own browser (`IndexedDB`) and never leave your device.
- Export portable `.schedyul.json` snapshots whenever you want to back up your workspace or privately share a filtered catalog with classmates.
- Automated tests and the built-in **"Load Sample Catalog"** button use 100% synthetic mock courses (`CS 101`, `PHYS 10`, `LANG 10`, `PE 12`, `STAT 20`, `HIST 99`).

## Key Features
1. **Batch Importer & Targeted Extraction Guide:**
   - Merge multi-page paginated JSON responses, deduplicate class IDs, filter by your course watchlist, and automatically bundle coupled Lecture + Lab sections while preserving standalone lectures and non-academic activity courses.
   - Built-in **Extraction Guide** generates a polite, rate-limited DevTools snippet locally in your browser so you can pull only your ~40 target courses from your own logged-in portal session.
2. **Spacious Workspace & Section Inspector:**
   - Independently **collapsible Left (Courses) and Right (Rules) sidebars** with slim icon rails so your Mon–Sat timetable gets maximum screen space.
   - Department filter chips (`All` / `My Basket` + subject pills) for effortless navigation across 40+ courses.
   - Dedicated **Section Inspector Drawer** grouping coupled labs under their parent lecture, with activity filter pills, day/open/COI filters, hover ghost preview on the grid, and one-click **Pin** / **Exclude** controls.
3. **Rule-Driven Web Worker Solver & Panic Swaps:**
   - Equivalence-class grouping (`timeSignature`) + 6-day bitmask collision checks + MRV backtracking running in a Web Worker.
   - Configurable hard rules (earliest/latest hours, academic-only max labs/day, no back-to-back labs, blocked days/lunch breaks, consent exclusion + mandatory COI warnings, non-blocking prerequisite reminders, extensible daily load & course-pair rules) plus single-rule relaxation diagnostics when 0 schedules match.
   - **Plan A / B / C Backup Deck** with visual diffs against Plan A and a **"Section Closed!"** minimal-diff panic-swap drawer.
4. **One-Click Exports & Offline PWA:**
   - Export active plans as **`.ics` calendar** (Google/Apple/Outlook), high-DPI **PNG timetable snapshot**, **copy-paste enrollment section-code sheet**, or **`.schedyul.json`** backup.
   - Installable offline PWA (`manifest.webmanifest` + Service Worker) that works even without internet once loaded.

## Local Development
```bash
npm install
npm run dev
npm test
npm run typecheck
npm run build
```

## Deploying to GitHub Pages
This repository includes `.github/workflows/deploy.yml`, which automatically runs typechecks, Vitest tests, builds `dist/`, and publishes to GitHub Pages on every push to `main`.

To enable live hosting on your repository:
1. Open your GitHub repository → **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Push to `main` (or manually run the **Verify and Deploy to GitHub Pages** workflow under **Actions**).
