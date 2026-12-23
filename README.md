# Schedyul

An offline-first, **Zero-Data (BYOD)** university course extractor, constraint-based schedule generator, and Plan A/B/C backup toolkit built with TypeScript, React 19, Vite, and Tailwind CSS.

## Privacy Guarantee (Zero-Data BYOD)
- **Zero private university data is stored in this repository.**
- All imported course JSON files and saved plans stay strictly local inside your own browser (`IndexedDB`) and never leave your device.
- Export portable `.schedyul.json` snapshots (or share your compiled course `.json` privately) with classmates without needing any backend server.
- Automated tests and the built-in **"Load Sample Catalog"** button use 100% synthetic mock courses (`CS 101`, `PHYS 10`, `LANG 10`, `PE 12`, `STAT 20`, `HIST 99`).

## Key Features
1. **Local Python Course Extractor (`scripts/extract_courses.py`):**
   - Run locally against your own logged-in portal session (config kept private in gitignored `data/private/extractor.config.json`) to pull only your target courses and compile them into one shareable `.json` file. See [scripts/README.md](scripts/README.md).
2. **One-Drop Catalog Importer:**
   - Drag and drop your compiled `.json` file straight into Schedyul—automatically parses `class_dates[]`, bundles coupled Lecture + Lab sections, handles standalone lectures and non-academic activity courses, deduplicates IDs, and skips inactive sections.
3. **Spacious Workspace & Section Inspector:**
   - Independently **collapsible Left (Courses) and Right (Rules) sidebars** with slim icon rails so your Mon–Sat timetable gets maximum screen space.
   - Department filter chips (`All Catalog` / `My Basket` + subject pills) for navigating 40+ courses easily.
   - Dedicated **Section Inspector Drawer** grouping coupled labs under their parent lecture, with activity filter pills, day/open/COI filters, hover ghost preview on the grid, and one-click **Pin** / **Exclude** controls.
4. **Ranked Priority Order & Rule Engine (Web Worker):**
   - **Hierarchical Priority Order (#1, #2, #3...):** Rank your most-wanted course LEC/LAB sections or preferred time windows in order—Priority #1 dominates lower ranks without blocking valid backups when dreams clash.
   - Hard constraints (earliest/latest hours, academic-only max labs/day, no back-to-back labs, blocked days/lunch windows, consent exclusion + mandatory COI warnings, non-blocking prerequisite reminders) plus single-rule relaxation diagnostics when 0 schedules match.
   - **Plan A / B / C Backup Deck** with visual diffs against Plan A and a **"Section Closed!"** minimal-diff panic-swap drawer.
5. **One-Click Exports & Offline PWA:**
   - Export active plans as **`.ics` calendar** (Google/Apple/Outlook), high-DPI **PNG timetable snapshot**, **copy-paste enrollment section-code sheet**, or **`.schedyul.json`** backup.
   - Installable offline PWA (`manifest.webmanifest` + Service Worker).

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
