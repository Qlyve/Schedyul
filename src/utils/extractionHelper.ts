export interface ExtractionScriptConfig {
  /**
   * User-supplied paginated search API URL template from their own browser Network tab.
   * Must contain {{QUERY}} and {{PAGE}} placeholders, e.g.:
   * https://portal.example.edu/api/classes?search={{QUERY}}&page={{PAGE}}
   */
  endpointTemplate: string;
  /** Target course codes to query (only these courses are fetched). */
  courseCodes: string[];
  /** Polite delay between HTTP requests in milliseconds (min 300ms). */
  delayMs?: number;
  /** Safety cap on pages per course query (1..50). */
  maxPagesPerCourse?: number;
  /** Optional term_id or extra query string already embedded in endpointTemplate. */
  downloadFilename?: string;
}

export function parseCourseCodeList(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const token of raw.split(/[\n,;]+/)) {
    const normalized = token.trim().replace(/\s+/g, ' ').toUpperCase();
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }
  return result;
}

/**
 * Generates a polite, read-only, user-triggered browser console snippet for extracting ONLY
 * the user's listed courses while already logged into their portal session.
 * Contains zero hardcoded institutional URLs or credentials.
 */
export function buildTargetedExtractionSnippet(config: ExtractionScriptConfig): string {
  const template =
    config.endpointTemplate.trim() ||
    'https://your-portal.example/api/classes?search={{QUERY}}&page={{PAGE}}';
  const codes = config.courseCodes
    .map((c) => c.trim().replace(/\s+/g, ' ').toUpperCase())
    .filter(Boolean);
  const delayMs = Math.max(300, Math.min(5000, Math.round(config.delayMs ?? 700)));
  const maxPages = Math.max(1, Math.min(50, Math.round(config.maxPagesPerCourse ?? 15)));
  const filename =
    config.downloadFilename?.trim().replace(/[^a-zA-Z0-9._-]/g, '-') ||
    'schedyul-extracted.json';

  const serializedCodes = JSON.stringify(codes, null, 2);
  const serializedTemplate = JSON.stringify(template);
  const serializedFilename = JSON.stringify(filename);

  return `// Schedyul Polite Targeted Course Exporter (Read-Only, Active Session Only)
// Run this in your browser DevTools Console ONLY while logged into your own portal tab.
(async () => {
  const ENDPOINT_TEMPLATE = ${serializedTemplate};
  const TARGET_COURSES = ${serializedCodes};
  const DELAY_MS = ${delayMs};
  const MAX_PAGES_PER_COURSE = ${maxPages};
  const DOWNLOAD_FILENAME = ${serializedFilename};

  if (!TARGET_COURSES.length) {
    console.warn('[Schedyul] Add at least one course code to TARGET_COURSES first.');
    return;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const byId = new Map();
  let requestsSent = 0;

  for (const code of TARGET_COURSES) {
    for (let page = 1; page <= MAX_PAGES_PER_COURSE; page++) {
      const url = ENDPOINT_TEMPLATE
        .replace('{{QUERY}}', encodeURIComponent(code))
        .replace('{{PAGE}}', String(page));

      console.info(\`[Schedyul] Fetching "\${code}" (page \${page})...\`);
      const res = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' } });
      requestsSent += 1;

      if (res.status === 401 || res.status === 403 || res.status === 429) {
        console.error(\`[Schedyul] Stopped safely due to HTTP \${res.status}. Please retry later.\`);
        break;
      }
      if (!res.ok) {
        console.warn(\`[Schedyul] HTTP \${res.status} for "\${code}" page \${page}; skipping remaining pages.\`);
        break;
      }

      const json = await res.json();
      const pageObj = json && json.classes ? json.classes : json;
      const rows = Array.isArray(pageObj && pageObj.data) ? pageObj.data : Array.isArray(json) ? json : [];

      for (const row of rows) {
        if (row && typeof row.id !== 'undefined') {
          byId.set(row.id, row);
        }
      }

      const lastPage = Number(pageObj && pageObj.last_page) || page;
      if (page >= lastPage || rows.length === 0) break;
      await sleep(DELAY_MS);
    }
    await sleep(DELAY_MS);
  }

  const combined = {
    classes: {
      current_page: 1,
      last_page: 1,
      total: byId.size,
      data: Array.from(byId.values()),
    },
  };

  const blob = new Blob([JSON.stringify(combined, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = DOWNLOAD_FILENAME;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(link.href);

  console.info(\`[Schedyul] Done! Exported \${byId.size} unique class records in \${requestsSent} polite requests.\`);
})();`;
}
