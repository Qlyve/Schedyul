import { Calendar, ShieldCheck, Layers, Sliders } from 'lucide-react';

export default function App() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="border-b border-slate-800 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
            <Calendar className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">Schedyul</h1>
            <p className="text-xs text-slate-400">
              Offline-First BYOD Course Scheduler &amp; Multi-Plan Toolkit
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 text-xs font-medium text-emerald-300">
          <ShieldCheck className="h-3.5 w-3.5" />
          100% Local Data
        </span>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-12 space-y-6">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 space-y-4">
          <p className="text-xs uppercase tracking-widest text-indigo-400 font-semibold">
            Phase 0 Scaffold Ready
          </p>
          <h2 className="text-2xl font-bold tracking-tight">
            Shared contracts locked. Ready for parallel implementation.
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            No real university data is stored in this repository. Import your own paginated
            JSON course snapshots locally in the browser, configure scheduling rules, and
            generate ranked backup plans for enrollment day.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-2">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
            <h3 className="font-semibold text-sm">Track A: Extractor &amp; Store</h3>
            <p className="text-xs text-slate-400">
              Multi-page JSON merge, watchlist filter, LEC+LAB linking, and IndexedDB storage.
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-2">
            <Sliders className="h-5 w-5 text-indigo-400" />
            <h3 className="font-semibold text-sm">Track B: Constraint Solver</h3>
            <p className="text-xs text-slate-400">
              Bitmask conflict detection, academic lab caps, consent warnings, and panic swaps.
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-2">
            <Layers className="h-5 w-5 text-amber-400" />
            <h3 className="font-semibold text-sm">Track C: Timetable &amp; Plans</h3>
            <p className="text-xs text-slate-400">
              Interactive Mon–Sat grid, rule presets, and Plan A/B/C comparison deck.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
