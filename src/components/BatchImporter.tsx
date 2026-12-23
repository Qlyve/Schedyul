import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FileUp,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { ImportOptions, ImportReport } from '../types/index.ts';

export interface BatchImporterProps {
  isOpen: boolean;
  onClose: () => void;
  onImportJson: (jsonTexts: string[], options: ImportOptions) => ImportReport;
  onLoadSampleCatalog: () => ImportReport;
  onClearCatalog: () => void;
  lastReport: ImportReport | null;
  existingWatchlist: string[];
  courseCount: number;
}

/**
 * Splits a textarea that may contain either a single JSON payload or multiple
 * concatenated JSON objects (e.g. Page 1 + Page 2 pasted back-to-back).
 */
function splitJsonPayloads(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      // Check if it's an array of paginated wrappers [{ classes: ... }, ...]
      const looksLikePageWrapperArray =
        parsed.length > 0 &&
        parsed.every(
          (item) =>
            item !== null &&
            typeof item === 'object' &&
            ('classes' in item || 'data' in item),
        );
      if (looksLikePageWrapperArray) {
        return parsed.map((item) => JSON.stringify(item));
      }
    }
    return [trimmed];
  } catch {
    // Fall through to balanced-brace splitting for multi-page paste
  }

  const chunks: string[] = [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  let start = -1;

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        chunks.push(trimmed.slice(start, i + 1));
        start = -1;
      }
    }
  }

  return chunks.length > 0 ? chunks : [trimmed];
}

function parseWatchlistInput(raw: string): string[] {
  return raw
    .split(/[\n,;]+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

export function BatchImporter({
  isOpen,
  onClose,
  onImportJson,
  onLoadSampleCatalog,
  onClearCatalog,
  lastReport,
  existingWatchlist,
  courseCount,
}: BatchImporterProps) {
  const [jsonText, setJsonText] = useState('');
  const [watchlistText, setWatchlistText] = useState(() => existingWatchlist.join(', '));
  const [allowPrefixMatch, setAllowPrefixMatch] = useState(false);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [uploadedFileNames, setUploadedFileNames] = useState<string[]>([]);
  const [uploadedPayloads, setUploadedPayloads] = useState<string[]>([]);

  const serializedWatchlist = existingWatchlist.join(', ');
  const prevIsOpenRef = useRef(isOpen);
  const prevWatchlistRef = useRef(serializedWatchlist);

  useEffect(() => {
    const becameOpen = isOpen && !prevIsOpenRef.current;
    const watchlistChanged = serializedWatchlist !== prevWatchlistRef.current;
    prevIsOpenRef.current = isOpen;
    prevWatchlistRef.current = serializedWatchlist;

    if (becameOpen || watchlistChanged) {
      setWatchlistText(serializedWatchlist);
    }
  }, [isOpen, serializedWatchlist]);

  if (!isOpen) return null;

  const buildImportOptions = (): ImportOptions => {
    const tokens = parseWatchlistInput(watchlistText);
    return {
      watchlist: tokens.length > 0 ? tokens : existingWatchlist.length > 0 ? [] : undefined,
      allowPrefixMatch,
      includeInactive,
    };
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setLocalError(null);

    try {
      const texts = await Promise.all(files.map((file) => file.text()));
      setUploadedFileNames(files.map((f) => f.name));
      setUploadedPayloads(texts);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not read selected files.');
    }
  };

  const handleImportSubmit = () => {
    setLocalError(null);
    const pastedChunks = splitJsonPayloads(jsonText);
    const allTexts = [...uploadedPayloads.flatMap(splitJsonPayloads), ...pastedChunks];

    if (allTexts.length === 0) {
      setLocalError('Paste JSON text or upload one or more .json files first.');
      return;
    }

    try {
      onImportJson(allTexts, buildImportOptions());
      setJsonText('');
      setUploadedPayloads([]);
      setUploadedFileNames([]);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Import failed.');
    }
  };

  const handleLoadSample = () => {
    setLocalError(null);
    onLoadSampleCatalog();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Import Course Catalog"
    >
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-700/80 bg-slate-900 text-slate-100 shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-800 bg-slate-900/95 px-6 py-4 backdrop-blur">
          <div className="flex items-center gap-2.5">
            <Database className="h-5 w-5 text-indigo-400" />
            <div>
              <h2 className="text-base font-semibold">Batch Catalog Importer</h2>
              <p className="text-xs text-slate-400">
                Paste paginated JSON responses or upload multiple .json snapshots locally.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close importer"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Quick Sample Loader Banner */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3">
            <div className="space-y-0.5">
              <p className="text-sm font-medium text-indigo-200">
                Try with Synthetic Sample Catalog
              </p>
              <p className="text-xs text-indigo-300/80">
                Loads synthetic fixtures (CS 101, PHYS 10, LANG 10, PE 12, STAT 20, HIST 99)
                — zero real institutional data.
              </p>
            </div>
            <button
              type="button"
              onClick={handleLoadSample}
              className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors"
            >
              <Sparkles className="h-4 w-4" />
              Load Sample Catalog
            </button>
          </div>

          {/* Multi-file JSON upload */}
          <div className="space-y-2">
            <label
              htmlFor="catalog-json-files"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-300"
            >
              Upload Paginated .json Files
            </label>
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-slate-700 bg-slate-950/60 p-3">
              <FileUp className="h-4 w-4 text-slate-400 shrink-0" />
              <input
                id="catalog-json-files"
                type="file"
                multiple
                accept=".json,application/json"
                onChange={handleFileChange}
                className="text-xs text-slate-300 file:mr-3 file:rounded-md file:border-0 file:bg-slate-800 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-200 hover:file:bg-slate-700"
              />
              {uploadedFileNames.length > 0 && (
                <span className="text-xs text-emerald-300">
                  {uploadedFileNames.length} file(s) staged: {uploadedFileNames.join(', ')}
                </span>
              )}
            </div>
          </div>

          {/* Multi-page JSON paste */}
          <div className="space-y-2">
            <label
              htmlFor="catalog-json-paste"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-300"
            >
              Paste Paginated JSON Payload(s)
            </label>
            <textarea
              id="catalog-json-paste"
              rows={6}
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              placeholder='{"classes":{"current_page":1,"data":[...]}}'
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-200 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {/* Watchlist & Import Options */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="import-watchlist"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-300"
              >
                Watchlist Filter (Optional)
              </label>
              <textarea
                id="import-watchlist"
                rows={2}
                value={watchlistText}
                onChange={(e) => setWatchlistText(e.target.value)}
                placeholder="CS 101, PHYS 10, PE 12"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
              />
              <p className="text-[11px] text-slate-400">
                Comma or newline separated course codes. Leave blank to import all active courses.
              </p>
            </div>

            <div className="space-y-2.5 pt-1">
              <span className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
                Import Flags
              </span>
              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowPrefixMatch}
                  onChange={(e) => setAllowPrefixMatch(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-indigo-500"
                />
                <span>Allow prefix match on watchlist (e.g., CS matches CS 101)</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeInactive}
                  onChange={(e) => setIncludeInactive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-indigo-500"
                />
                <span>Include inactive / cancelled sections</span>
              </label>
            </div>
          </div>

          {localError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
              <span>{localError}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
            <div className="flex items-center gap-2">
              {courseCount > 0 && (
                <button
                  type="button"
                  onClick={onClearCatalog}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-950/50 hover:border-rose-500/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear Catalog ({courseCount})
                </button>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Done
              </button>
              <button
                type="button"
                onClick={handleImportSubmit}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors"
              >
                Merge &amp; Import JSON
              </button>
            </div>
          </div>

          {/* Import Report Summary */}
          {lastReport && (
            <div
              aria-label="Import report summary"
              className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4 space-y-3"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                <span>Last Import Report</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 text-center">
                <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2">
                  <div className="text-base font-bold text-slate-100">
                    {lastReport.pagesProcessed}
                  </div>
                  <div className="text-[11px] text-slate-400">Pages</div>
                </div>
                <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2">
                  <div className="text-base font-bold text-emerald-300">
                    {lastReport.importedCourses}
                  </div>
                  <div className="text-[11px] text-slate-400">Courses</div>
                </div>
                <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2">
                  <div className="text-base font-bold text-indigo-300">
                    {lastReport.importedBundles}
                  </div>
                  <div className="text-[11px] text-slate-400">Sections</div>
                </div>
                <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2">
                  <div className="text-base font-bold text-slate-200">
                    {lastReport.duplicatesMerged}
                  </div>
                  <div className="text-[11px] text-slate-400">Merged Dups</div>
                </div>
                <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2">
                  <div className="text-base font-bold text-amber-300">
                    {lastReport.skippedInactive}
                  </div>
                  <div className="text-[11px] text-slate-400">Skipped Inactive</div>
                </div>
                <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2">
                  <div className="text-base font-bold text-slate-300">
                    {lastReport.skippedByWatchlist}
                  </div>
                  <div className="text-[11px] text-slate-400">Filtered Watchlist</div>
                </div>
              </div>
              {lastReport.warnings.length > 0 && (
                <div className="space-y-1 text-xs text-amber-300">
                  <p className="font-medium">Warnings:</p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {lastReport.warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
