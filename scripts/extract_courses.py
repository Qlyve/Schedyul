#!/usr/bin/env python3
"""
Schedyul Local Course Extractor
-------------------------------
Read-only, polite course exporter that:
1. Opens a normal visible browser window so YOU can sign in to your configured
   portal and captures your session's Bearer token (or accepts --token / env).
2. Fetches paginated class listings ONLY for the course codes you specify.
3. Deduplicates all records and compiles them into one clean `.json` file you can
   drag-and-drop directly into Schedyul or privately share with classmates.

Zero portal URLs, tokens, or real course codes are hardcoded here—all private
settings live in a gitignored config file (`data/private/extractor.config.json`).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from pathlib import Path
from typing import Any

DEFAULT_CONFIG_PATH = Path("data/private/extractor.config.json")
MIN_DELAY_SECONDS = 0.5


def normalize_course_code(raw: str) -> str:
    """Normalize course codes by collapsing whitespace and uppercasing."""
    return re.sub(r"\s+", " ", (raw or "").strip()).upper()


def parse_course_list(raw: str) -> list[str]:
    """Split comma/newline/semicolon-separated course codes into a unique ordered list."""
    seen: set[str] = set()
    result: list[str] = []
    for token in re.split(r"[\n,;]+", raw):
        norm = normalize_course_code(token)
        if norm and norm not in seen:
            seen.add(norm)
            result.append(norm)
    return result


def load_config(config_path: Path) -> dict[str, Any]:
    if not config_path.exists():
        raise FileNotFoundError(
            f"Config file not found at '{config_path}'.\n"
            f"Copy 'scripts/extractor.config.example.json' to '{config_path}' "
            f"and fill in your portal URL, term_id, and target courses."
        )
    with config_path.open("r", encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, dict):
        raise ValueError("Extractor config must be a JSON object.")
    return data


def capture_bearer_token(
    portal_url: str,
    api_base_url: str,
    session_dir: Path,
    timeout_seconds: int = 120,
) -> str | None:
    """
    Opens a standard visible Chromium browser so the user can sign in normally,
    and reads the Authorization: Bearer token sent by the portal to `api_base_url`.
    """
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        raise RuntimeError(
            "Playwright is not installed. Run:\n"
            "  pip install -r scripts/requirements.txt\n"
            "  playwright install chromium"
        ) from exc

    session_dir.mkdir(parents=True, exist_ok=True)
    token: str | None = None
    api_prefix = api_base_url.rstrip("/").lower()

    print(f"Launching browser at {portal_url} ...")
    print("Log in normally in the opened window; it will close once your token is detected.")

    with sync_playwright() as p:
        context = p.chromium.launch_persistent_context(
            user_data_dir=str(session_dir),
            headless=False,
        )
        page = context.pages[0] if context.pages else context.new_page()

        def on_request(request: Any) -> None:
            nonlocal token
            if token is not None:
                return
            if api_prefix in request.url.lower():
                auth_header = request.headers.get("authorization", "")
                if auth_header.startswith("Bearer "):
                    candidate = auth_header[len("Bearer ") :].strip()
                    if candidate:
                        token = candidate

        page.on("request", on_request)
        page.goto(portal_url, wait_until="domcontentloaded")

        deadline = time.monotonic() + max(10, timeout_seconds)
        while token is None and time.monotonic() < deadline:
            page.wait_for_timeout(500)

        context.close()

    return token


def extract_courses(
    *,
    classes_endpoint: str,
    query_param: str,
    extra_params: dict[str, Any],
    courses: list[str],
    token: str,
    exact_course_match: bool = True,
    delay_seconds: float = 0.8,
    max_pages_per_course: int = 30,
    on_token_expired: Any = None,
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """Fetch all paginated records for the requested courses and deduplicate by class id."""
    try:
        import requests
    except ImportError as exc:
        raise RuntimeError(
            "The 'requests' library is not installed. Run: pip install -r scripts/requirements.txt"
        ) from exc

    delay = max(MIN_DELAY_SECONDS, float(delay_seconds))
    max_pages = max(1, min(100, int(max_pages_per_course)))

    session = requests.Session()
    session.headers.update(
        {
            "Accept": "application/json, text/plain, */*",
            "Authorization": f"Bearer {token}",
        }
    )

    records_by_id: dict[Any, dict[str, Any]] = {}
    per_course_counts: dict[str, int] = {code: 0 for code in courses}
    refreshed_once = False

    for course_code in courses:
        target_norm = normalize_course_code(course_code)
        course_ids: set[Any] = set()
        page = 1

        while page <= max_pages:
            params: dict[str, str] = {
                str(k): str(v) for k, v in extra_params.items() if v is not None
            }
            params[query_param] = target_norm
            params["page"] = str(page)

            print(f"  Fetching {target_norm} (page {page})...")
            response = session.get(classes_endpoint, params=params, timeout=20)

            if response.status_code == 401 and on_token_expired and not refreshed_once:
                print("  Token expired (HTTP 401). Opening browser to refresh token once...")
                new_token = on_token_expired()
                if not new_token:
                    raise RuntimeError("Failed to refresh expired Bearer token.")
                session.headers["Authorization"] = f"Bearer {new_token}"
                refreshed_once = True
                continue

            if response.status_code in (401, 403, 429):
                raise RuntimeError(
                    f"Stopped safely on HTTP {response.status_code} while requesting {target_norm} page {page}."
                )

            if not response.ok:
                print(
                    f"  Warning: HTTP {response.status_code} for {target_norm} page {page}; skipping rest of course."
                )
                break

            payload = response.json()
            page_obj = payload.get("classes") if isinstance(payload, dict) and "classes" in payload else payload
            rows = (
                page_obj.get("data", [])
                if isinstance(page_obj, dict)
                else (payload if isinstance(payload, list) else [])
            )

            if not isinstance(rows, list) or len(rows) == 0:
                break

            for row in rows:
                if not isinstance(row, dict) or "id" not in row:
                    continue
                row_code = normalize_course_code(
                    row.get("course_code") or (row.get("course") or {}).get("course_code", "")
                )
                if exact_course_match and row_code != target_norm:
                    continue
                row_id = row["id"]
                records_by_id[row_id] = row
                course_ids.add(row_id)

            last_page = int(page_obj.get("last_page") or page) if isinstance(page_obj, dict) else page
            if page >= last_page:
                break

            page += 1
            time.sleep(delay)

        per_course_counts[target_norm] = len(course_ids)
        time.sleep(delay)

    compiled_rows = sorted(
        records_by_id.values(),
        key=lambda r: (
            normalize_course_code(
                r.get("course_code") or (r.get("course") or {}).get("course_code", "")
            ),
            str(r.get("section") or ""),
            int(r.get("id") or 0),
        ),
    )
    return compiled_rows, per_course_counts


def write_compiled_catalog(records: list[dict[str, Any]], output_path: Path) -> None:
    """Write a single compiled JSON file compatible with Schedyul's file dropzone."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    envelope = {
        "classes": {
            "current_page": 1,
            "last_page": 1,
            "per_page": len(records),
            "total": len(records),
            "data": records,
        }
    }
    with output_path.open("w", encoding="utf-8") as f:
        json.dump(envelope, f, ensure_ascii=False, indent=2)


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Extract targeted courses into one shareable JSON file for Schedyul."
    )
    parser.add_argument(
        "--config",
        type=Path,
        default=DEFAULT_CONFIG_PATH,
        help=f"Path to private extractor config JSON (default: {DEFAULT_CONFIG_PATH}).",
    )
    parser.add_argument(
        "--courses",
        type=str,
        default="",
        help='Override courses list, e.g. "CS 101, PHYS 10, PE 12".',
    )
    parser.add_argument(
        "--courses-file",
        type=Path,
        default=None,
        help="Optional text file with one course code per line (overrides config courses).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Override compiled output JSON path.",
    )
    parser.add_argument(
        "--token",
        type=str,
        default="",
        help="Optional Bearer token (or set PORTAL_BEARER_TOKEN env var to skip browser login).",
    )
    parser.add_argument(
        "--include-prefix-matches",
        action="store_true",
        help="Keep partial course-code matches returned by LIKE queries instead of exact matches only.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_arg_parser().parse_args(argv)
    config = load_config(args.config)

    portal_url = str(config.get("portal_url") or "").strip()
    api_base_url = str(config.get("api_base_url") or "").strip()
    classes_endpoint = str(config.get("classes_endpoint") or "").strip()
    query_param = str(config.get("query_param") or "course_code_like").strip()
    extra_params = config.get("extra_params") or {}
    delay_seconds = float(config.get("delay_seconds", 0.8))
    max_pages = int(config.get("max_pages_per_course", 30))
    login_timeout = int(config.get("login_timeout_seconds", 120))
    session_dir = Path(str(config.get("session_dir") or ".browser_session"))
    output_path = args.output or Path(
        str(config.get("output_file") or "data/private/compiled_courses.json")
    )

    if not classes_endpoint:
        raise ValueError("Config is missing 'classes_endpoint'.")

    if args.courses_file:
        raw_courses = args.courses_file.read_text(encoding="utf-8")
        courses = parse_course_list(raw_courses)
    elif args.courses.strip():
        courses = parse_course_list(args.courses)
    else:
        raw_cfg_courses = config.get("courses") or []
        courses = parse_course_list("\n".join(str(c) for c in raw_cfg_courses))

    if not courses:
        raise ValueError("No target courses provided in config or CLI arguments.")

    exact_match = (
        False
        if args.include_prefix_matches
        else bool(config.get("exact_course_match", True))
    )

    token = args.token.strip() or os.environ.get("PORTAL_BEARER_TOKEN", "").strip()

    def refresh_token() -> str | None:
        if not portal_url or not api_base_url:
            raise ValueError(
                "Config must set 'portal_url' and 'api_base_url' for browser token capture."
            )
        return capture_bearer_token(
            portal_url=portal_url,
            api_base_url=api_base_url,
            session_dir=session_dir,
            timeout_seconds=login_timeout,
        )

    if not token:
        token = refresh_token() or ""
        if not token:
            print("Failed to detect a Bearer token before timeout.", file=sys.stderr)
            return 1
        print("Bearer token captured from your active session.")

    print(f"\nExtracting {len(courses)} course(s) (exact_match={exact_match})...")
    records, per_course_counts = extract_courses(
        classes_endpoint=classes_endpoint,
        query_param=query_param,
        extra_params=extra_params,
        courses=courses,
        token=token,
        exact_course_match=exact_match,
        delay_seconds=delay_seconds,
        max_pages_per_course=max_pages,
        on_token_expired=refresh_token,
    )

    write_compiled_catalog(records, output_path)
    size_kb = output_path.stat().st_size / 1024

    print("\n--- Extraction Summary ---")
    for code, count in per_course_counts.items():
        status = f"{count} section(s)" if count > 0 else "0 sections (check code/term_id)"
        print(f"  {code:<14} {status}")
    print(f"\nCompiled {len(records)} unique class record(s) -> {output_path} ({size_kb:.1f} KB)")
    print("Drop this file straight into Schedyul or share it privately with classmates!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
