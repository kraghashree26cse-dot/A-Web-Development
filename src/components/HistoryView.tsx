import { useMemo, useState } from 'react';
import { ArrowUpRight, Search, Trash2 } from 'lucide-react';
import type { QueryHistoryEntry } from '../types';

interface HistoryViewProps {
  history: QueryHistoryEntry[];
  onRestore: (entry: QueryHistoryEntry) => void;
  onClear: () => Promise<void>;
}

export function HistoryView({ history, onRestore, onClear }: HistoryViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'generated' | 'blocked' | 'error'>('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return history.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return item.prompt.toLowerCase().includes(q) || item.sql.toLowerCase().includes(q);
    });
  }, [history, search, statusFilter]);

  const statusColor = (status: QueryHistoryEntry['status']) => {
    switch (status) {
      case 'success':
        return 'text-emerald-700 dark:text-emerald-400';
      case 'blocked':
      case 'error':
        return 'text-red-600 dark:text-red-400';
      default:
        return 'text-slate-600 dark:text-slate-400';
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Query History
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Audit trail of generated, executed, auto-corrected, and policy-blocked queries.
          </p>
        </div>

        {history.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear History
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/70 rounded-lg">
          {(['all', 'success', 'generated', 'blocked', 'error'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                statusFilter === status
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {status}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search prompts or SQL..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
          {history.length === 0
            ? 'No queries logged yet. Run or generate a query in the Studio to build history.'
            : 'No history records match your filter.'}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800">
          {filtered.map((entry) => (
            <article key={entry.id} className="p-5 space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {entry.prompt}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    <span className={`font-semibold capitalize ${statusColor(entry.status)}`}>
                      {entry.status}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span className="uppercase font-mono">{entry.dialect}</span>
                    <span aria-hidden="true"> · </span>
                    <span>Role: {entry.role}</span>
                    {entry.rowCount !== null && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span>{entry.rowCount} rows</span>
                      </>
                    )}
                    {entry.durationMs !== null && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span>{entry.durationMs} ms</span>
                      </>
                    )}
                    {entry.selfCorrected && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span className="text-amber-700 dark:text-amber-400">Auto-corrected</span>
                      </>
                    )}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onRestore(entry)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md whitespace-nowrap cursor-pointer"
                >
                  Restore
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {entry.errorMessage && (
                <p className="text-xs text-red-600 dark:text-red-400">{entry.errorMessage}</p>
              )}

              <pre className="p-3 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md overflow-x-auto text-slate-700 dark:text-slate-300">
                {entry.sql}
              </pre>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
