# Local Python Course Extractor (`extract_courses.py`)

This standalone local script fetches **only the courses you list** from your configured paginated portal API (using your own logged-in session) and compiles them into **one single `.json` file** you can drag-and-drop into Schedyul or share privately with classmates.

> **Privacy Note:** Your config file (`data/private/extractor.config.json`), browser session (`.browser_session/`), and output file (`data/private/compiled_courses.json`) are all gitignored and will **never** be committed to GitHub.

## 1. Install Dependencies (One-Time)
```bash
pip install -r scripts/requirements.txt
playwright install chromium
```

## 2. Create Your Private Local Config
Copy `scripts/extractor.config.example.json` to `data/private/extractor.config.json` and fill in:
- `portal_url` — the login page URL of your portal
- `api_base_url` — the API URL prefix used by your portal backend
- `classes_endpoint` — the paginated classes GET endpoint
- `extra_params.term_id` — the target semester/term ID
- `courses` — the list of ~40 course codes you want to extract (e.g. `["CS 101", "PHYS 10", ...]`)

*(Tip: `exact_course_match: true` is enabled by default so searching a short code like `CS 1` won't accidentally pull `CS 10` or `CS 123`.)*

## 3. Run the Extractor
```bash
python scripts/extract_courses.py
```
1. A visible Chromium window opens to your portal so you can sign in normally.
2. The moment your session's Bearer token is detected, the browser closes and the script politely fetches each requested course page-by-page.
3. All deduplicated results are compiled into **`data/private/compiled_courses.json`**.

### Useful CLI Options
- Override courses from a text file (one course per line):
  ```bash
  python scripts/extract_courses.py --courses-file data/private/my_courses.txt
  ```
- Override courses inline:
  ```bash
  python scripts/extract_courses.py --courses "CS 101, PHYS 10, PE 12"
  ```
- Skip browser launch if you already have a Bearer token:
  ```bash
  python scripts/extract_courses.py --token "YOUR_TOKEN"
  ```

## 4. Drop Into Schedyul
Open Schedyul (local or GitHub Pages) and **drag and drop `data/private/compiled_courses.json`** directly onto the workspace—or send that single JSON file to your classmates so they can drop it in too!
