import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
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
  onImportJson: (jsonTexts: string[], options?: ImportOptions) => ImportReport;
  onLoadSampleCatalog: () => ImportReport;
  onClearCatalog: () => void;
  lastReport: ImportReport | null;
  courseCount: number;
}

export function BatchImporter({
  isOpen,
  onClose,
  onImportJson,
  onLoadSampleCatalog,
  onClearCatalog,
  lastReport,
  courseCount,
}: BatchImporterProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [lastFileNames, setLastFileNames] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const processFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setLocalError(null);
    try {
      const texts = await Promise.all(files.map((file) => file.text()));
      onImportJson(texts, {});
      setLastFileNames(files.map((f) => f.name));
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to import JSON file(s).');
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    void processFiles(files);
    e.target.value = '';
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    void processFiles(files);
  };

  const handleLoadSample = () => {
    setLocalError(null);
    setLastFileNames([]);
    onLoadSampleCatalog();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Import Course Catalog"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-2xl border border-slate-700/80 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Database className="h-5 w-5 text-indigo-400" />
            <div>
              <h2 className="text-base font-semibold">Import Course Catalog</h2>
              <p className="text-xs text-slate-400">
                Drop your compiled course <code>.json</code> file—everything stays offline in
                your browser.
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

        {/* Body */}
        <div className="p-6 space-y-5">
          {/* Primary Drag & Drop Zone */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            aria-label="Drop JSON file here or click to browse"
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`cursor-pointer rounded-2xl border-2 border-dashed p-10 text-center transition-all space-y-3 ${
              isDragging
                ? 'border-indigo-400 bg-indigo-500/15 scale-[1.01]'
                : 'border-slate-700 bg-slate-950/60 hover:border-indigo-500/60 hover:bg-slate-950'
            }`}
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/15 border border-indigo-400/30 text-indigo-300">
              <FileUp className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-100">
                {isDragging
                  ? 'Release to import JSON file'
                  : 'Drop your .json file here, or click to browse'}
              </p>
              <p className="text-xs text-slate-400">
                Supports single compiled catalog files from{' '}
                <code className="text-slate-300">extract_courses.py</code> or multiple raw
                JSON pages.
              </p>
            </div>
            <input
              ref={fileInputRef}
              id="catalog-json-files"
              type="file"
              aria-label="Upload course JSON file"
              multiple
              accept=".json,application/json"
              onChange={handleFileChange}
              className="sr-only"
            />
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

          {/* Compact Import Summary */}
          {lastReport && (
            <div
              aria-label="Import report summary"
              className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 px-4 py-3 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-emerald-300">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4" />
                  Catalog Imported
                </span>
                {lastFileNames.length > 0 && (
                  <span className="truncate text-[11px] font-normal text-emerald-200/80">
                    {lastFileNames.join(', ')}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-300">
                <strong className="text-emerald-300">{lastReport.importedCourses}</strong>{' '}
                courses ·{' '}
                <strong className="text-indigo-300">{lastReport.importedBundles}</strong>{' '}
                sections
                {lastReport.duplicatesMerged > 0
                  ? ` · ${lastReport.duplicatesMerged} duplicates merged`
                  : ''}
                {lastReport.skippedInactive > 0
                  ? ` · ${lastReport.skippedInactive} inactive skipped`
                  : ''}
              </p>
            </div>
          )}

          {/* Secondary Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-800 pt-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleLoadSample}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/25 transition-colors"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Load Sample Catalog
              </button>

              {courseCount > 0 && (
                <button
                  type="button"
                  onClick={onClearCatalog}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-950/50 hover:border-rose-500/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear ({courseCount})
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-slate-800 border border-slate-700 px-4 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
