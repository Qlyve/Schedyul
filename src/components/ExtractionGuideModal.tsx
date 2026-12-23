import { useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  FileJson,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import {
  buildTargetedExtractionSnippet,
  parseCourseCodeList,
} from '../utils/extractionHelper.ts';

export interface ExtractionGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialWatchlist?: string[];
  onOpenImporter?: () => void;
}

export function ExtractionGuideModal({
  isOpen,
  onClose,
  initialWatchlist = [],
  onOpenImporter,
}: ExtractionGuideModalProps) {
  const [activeTab, setActiveTab] = useState<'script' | 'manual'>('script');
  const [endpointTemplate, setEndpointTemplate] = useState(
    'https://your-portal.example/api/classes?search={{QUERY}}&page={{PAGE}}',
  );
  const [coursesInput, setCoursesInput] = useState(() =>
    initialWatchlist.length > 0
      ? initialWatchlist.join(', ')
      : 'CS 101, PHYS 10, LANG 10, PE 12',
  );
  const [delayMs, setDelayMs] = useState(700);
  const [maxPages, setMaxPages] = useState(15);
  const [copied, setCopied] = useState(false);

  const parsedCodes = useMemo(() => parseCourseCodeList(coursesInput), [coursesInput]);

  const generatedSnippet = useMemo(
    () =>
      buildTargetedExtractionSnippet({
        endpointTemplate,
        courseCodes: parsedCodes,
        delayMs,
        maxPagesPerCourse: maxPages,
      }),
    [endpointTemplate, parsedCodes, delayMs, maxPages],
  );

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(generatedSnippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable in restricted contexts; textarea remains selectable
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Course Extraction Assistant"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-700/80 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/95 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Terminal className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="text-base font-semibold">Targeted Course Extraction Guide</h2>
              <p className="text-xs text-slate-400">
                Export only your target courses (~40 subjects) cleanly from your own logged-in
                portal session.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close extraction guide"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex items-center gap-2 border-b border-slate-800 bg-slate-950/60 px-6 py-2.5">
          <button
            type="button"
            onClick={() => setActiveTab('script')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'script'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            Polite Batch Exporter (For ~40 Courses)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('manual')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'manual'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <FileJson className="h-3.5 w-3.5" />
            Manual Network-Tab Copy (Zero Scripts)
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {/* Privacy / Responsible Use Banner */}
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3.5 text-emerald-200">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
            <div className="space-y-0.5 leading-relaxed">
              <p className="font-semibold">Local-Only &amp; Polite by Design</p>
              <p className="text-[11px] text-emerald-200/80">
                Your portal URL and downloaded JSON stay strictly on your own device and are
                never uploaded or saved to GitHub. The generated snippet only runs when you
                manually paste it into DevTools inside your already logged-in tab, includes a
                rate-limit delay between pages, and stops immediately on any auth or rate-limit
                status.
              </p>
            </div>
          </div>

          {activeTab === 'script' ? (
            <div className="space-y-4">
              {/* Step 1: Endpoint URL */}
              <div className="space-y-1.5">
                <label
                  htmlFor="extract-endpoint"
                  className="block font-semibold uppercase tracking-wider text-[11px] text-slate-300"
                >
                  1. Your Portal Search API URL Template (from DevTools Network Tab)
                </label>
                <input
                  id="extract-endpoint"
                  type="text"
                  value={endpointTemplate}
                  onChange={(e) => setEndpointTemplate(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
                <p className="text-[11px] text-slate-400">
                  In your portal&apos;s Network tab, right-click the class-search GET request →{' '}
                  <strong>Copy URL</strong>, paste it above, and replace the search text with{' '}
                  <code className="rounded bg-slate-800 px-1 text-indigo-300">{'{{QUERY}}'}</code>{' '}
                  and the page number with{' '}
                  <code className="rounded bg-slate-800 px-1 text-indigo-300">{'{{PAGE}}'}</code>.
                </p>
              </div>

              {/* Step 2: Target Course List */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="extract-courses"
                    className="block font-semibold uppercase tracking-wider text-[11px] text-slate-300"
                  >
                    2. Target Courses to Extract ({parsedCodes.length} courses)
                  </label>
                  <span className="text-[11px] text-slate-400">
                    Comma or newline separated
                  </span>
                </div>
                <textarea
                  id="extract-courses"
                  rows={3}
                  value={coursesInput}
                  onChange={(e) => setCoursesInput(e.target.value)}
                  placeholder="CS 101, PHYS 10, LANG 10, PE 12"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {/* Step 3: Throttle Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="extract-delay"
                    className="block font-semibold uppercase tracking-wider text-[11px] text-slate-300"
                  >
                    Delay Between Requests (ms, min 300)
                  </label>
                  <input
                    id="extract-delay"
                    type="number"
                    min={300}
                    max={5000}
                    step={100}
                    value={delayMs}
                    onChange={(e) => setDelayMs(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="extract-max-pages"
                    className="block font-semibold uppercase tracking-wider text-[11px] text-slate-300"
                  >
                    Max Pages Per Course (Safety Cap)
                  </label>
                  <input
                    id="extract-max-pages"
                    type="number"
                    min={1}
                    max={50}
                    value={maxPages}
                    onChange={(e) => setMaxPages(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
              </div>

              {/* Generated Console Snippet */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold uppercase tracking-wider text-[11px] text-slate-300">
                    3. Copy &amp; Run in Your Logged-In Portal Console (F12 → Console)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        Copied!
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy Snippet
                      </>
                    )}
                  </button>
                </div>
                <pre className="max-h-56 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-3.5 font-mono text-[11px] text-slate-200 leading-relaxed">
                  {generatedSnippet}
                </pre>
                <p className="text-[11px] text-slate-400">
                  When finished, your browser automatically downloads{' '}
                  <code className="rounded bg-slate-800 px-1 text-emerald-300">
                    schedyul-extracted.json
                  </code>{' '}
                  containing only those {parsedCodes.length} courses. Drop that file into{' '}
                  <strong>Import Catalog</strong>!
                </p>
              </div>
            </div>
          ) : (
            <ol className="space-y-3 list-decimal pl-5 text-slate-200 leading-relaxed">
              <li>
                Log in to your university portal and open <strong>DevTools → Network → Fetch/XHR</strong>.
              </li>
              <li>
                Search for one of your target courses (this typically returns only 1–5 pages
                instead of the entire catalog).
              </li>
              <li>
                Click each class-search GET request, open the <strong>Response</strong> tab, and
                copy the JSON.
              </li>
              <li>
                Open <strong>Import Catalog</strong> in Schedyul and paste multiple JSON pages
                back-to-back (or upload multiple saved <code>.json</code> files at once)—Schedyul
                automatically splits, merges, deduplicates IDs, and links Lecture + Lab pairs.
              </li>
            </ol>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-800 bg-slate-900/95 px-6 py-3.5">
          <span className="text-[11px] text-slate-400">
            Zero private URLs or catalog files are ever stored in Schedyul&apos;s repository.
          </span>
          <div className="flex items-center gap-2">
            {onOpenImporter && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenImporter();
                }}
                className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Open Batch Importer
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
