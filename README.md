# Schedyul

An offline-first, **Zero-Data (BYOD)** university course extractor, constraint-based schedule generator, and multi-plan backup toolkit built with TypeScript, React, Vite, and Tailwind CSS.

## Privacy Guarantee
- **Zero private course data is stored in this repository.**
- All course JSON files you import live strictly inside your own browser (`IndexedDB`) and never leave your device.
- Export `.schedyul.json` snapshots locally if you want to share filtered catalogs or backup plans privately with classmates.
- Test suites under `tests/fixtures/` use 100% synthetic/anonymized mock courses (`CS 101`, `LANG 10`, `PE 12`, etc.).

## Core Capabilities (Planned Phases 1–4)
1. **Selective Course Extractor & Batch Importer:** Merge multi-page JSON responses, deduplicate class IDs, filter by your course watchlist, and automatically bundle coupled Lecture + Lab sections while preserving standalone lectures and non-academic activities.
2. **Rule-Driven Schedule Solver:** Configure hard rules (earliest/latest hours, max academic labs per day, blocked days/lunch breaks, consent exclusion, locked/blacklisted sections, activity filters) plus extensible daily load & course-pairing preferences.
3. **Multi-Plan Backup Deck & Panic Swap:** Keep Plan A / Plan B / Plan C side by side, compare visual diffs, and instantly find the closest replacement schedule if a section closes during enrollment.
4. **Offline PWA & Exports:** Export `.ics` calendars, PNG timetable cards, enrollment section code lists, and JSON backups.

## Local Development
```bash
npm install
npm run dev
npm test
npm run build
```
