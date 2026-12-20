import { useState } from 'react';
import { ArrowUpRight, Plus, Trash2, X } from 'lucide-react';
import type { FewShotExample, SqlDialect } from '../types';

interface ExamplesViewProps {
  examples: FewShotExample[];
  onSave: (example: {
    question: string;
    sql: string;
    dialect: SqlDialect;
    notes: string;
  }) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  onOpenInStudio: (example: FewShotExample) => void;
}

export function ExamplesView({ examples, onSave, onDelete, onOpenInStudio }: ExamplesViewProps) {
  const [showAdd, setShowAdd] = useState(false);
  const [question, setQuestion] = useState('');
  const [sql, setSql] = useState('');
  const [dialect, setDialect] = useState<SqlDialect>('sqlite');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() || !sql.trim()) {
      setError('Both question and verified SQL are required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({ question: question.trim(), sql: sql.trim(), dialect, notes: notes.trim() });
      setQuestion('');
      setSql('');
      setNotes('');
      setShowAdd(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save example.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Verified Few-Shot Examples
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
            Curated question-to-SQL pairs used as retrieval examples to guide accurate multi-table joins, aggregations, and NULL handling.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-md transition-colors whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Example Pair
        </button>
      </div>

      {examples.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
          No verified examples stored yet. Add one above or save a successful query from the Studio.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {examples.map((ex) => (
            <article
              key={ex.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {ex.question}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                    {ex.dialect.toUpperCase()}
                    {ex.tablesUsed.length > 0 ? ` · ${ex.tablesUsed.join(', ')}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenInStudio(ex)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Open in Studio
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(ex.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    aria-label="Delete example"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {ex.notes && (
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{ex.notes}</p>
              )}

              <pre className="p-3.5 text-xs font-mono leading-5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md overflow-x-auto text-slate-800 dark:text-slate-200">
                {ex.sql}
              </pre>
            </article>
          ))}
        </div>
      )}

      {showAdd && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Add Verified Question-to-SQL Pair
              </h2>
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <label className="block space-y-1.5">
                <span className="font-medium text-slate-700 dark:text-slate-300">Natural Language Question</span>
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="e.g., Top 5 product categories by gross margin"
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="font-medium text-slate-700 dark:text-slate-300">Dialect</span>
                <select
                  value={dialect}
                  onChange={(e) => setDialect(e.target.value as SqlDialect)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                >
                  <option value="sqlite">SQLite</option>
                  <option value="postgresql">PostgreSQL</option>
                  <option value="mysql">MySQL</option>
                  <option value="snowflake">Snowflake</option>
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="font-medium text-slate-700 dark:text-slate-300">Verified SQL</span>
                <textarea
                  value={sql}
                  onChange={(e) => setSql(e.target.value)}
                  rows={6}
                  placeholder="SELECT ..."
                  className="w-full font-mono px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="font-medium text-slate-700 dark:text-slate-300">Notes (optional)</span>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Explain why this join pattern or filter is preferred."
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                />
              </label>

              {error && <p className="text-red-600 dark:text-red-400">{error}</p>}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  className="px-3.5 py-2 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Example'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
