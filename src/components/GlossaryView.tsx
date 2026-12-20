import { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import type { GlossaryTerm } from '../types';

interface GlossaryViewProps {
  terms: GlossaryTerm[];
  availableTables: string[];
  onSave: (term: {
    id?: number;
    term: string;
    category: string;
    definition: string;
    sqlExpression: string;
    relatedTables: string[];
  }) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
}

const EMPTY_FORM = {
  term: '',
  category: 'Finance',
  definition: '',
  sqlExpression: '',
  relatedTables: '',
};

export function GlossaryView({ terms, availableTables, onSave, onDelete }: GlossaryViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const categories = useMemo(() => {
    const set = new Set(terms.map((t) => t.category));
    return ['All', ...Array.from(set).sort()];
  }, [terms]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return terms.filter((t) => {
      const catOk = categoryFilter === 'All' || t.category === categoryFilter;
      if (!catOk) return false;
      if (!q) return true;
      return (
        t.term.toLowerCase().includes(q) ||
        t.definition.toLowerCase().includes(q) ||
        t.sqlExpression.toLowerCase().includes(q)
      );
    });
  }, [terms, search, categoryFilter]);

  const openAdd = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setError(null);
    setShowForm(true);
  };

  const openEdit = (item: GlossaryTerm) => {
    setEditingId(item.id);
    setForm({
      term: item.term,
      category: item.category,
      definition: item.definition,
      sqlExpression: item.sqlExpression,
      relatedTables: item.relatedTables.join(', '),
    });
    setError(null);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.term.trim() || !form.definition.trim() || !form.sqlExpression.trim()) {
      setError('Term name, definition, and canonical SQL expression are required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({
        id: editingId ?? undefined,
        term: form.term.trim(),
        category: form.category.trim() || 'General',
        definition: form.definition.trim(),
        sqlExpression: form.sqlExpression.trim(),
        relatedTables: form.relatedTables
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setShowForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save glossary term.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Business Logic Glossary
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
            Canonical definitions for company-specific metrics. Relevant entries are automatically retrieved and injected into the prompt context during SQL generation.
          </p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-md transition-colors whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Definition
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/70 rounded-lg overflow-x-auto">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                categoryFilter === cat
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search glossary terms..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
          No business definitions match your current filter.
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800">
          {filtered.map((item) => (
            <article key={item.id} className="p-5 flex flex-col gap-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {item.term}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {item.category}
                    {item.relatedTables.length > 0 ? ` · ${item.relatedTables.join(', ')}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    aria-label={`Edit ${item.term}`}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(item.id)}
                    className="p-1.5 text-slate-500 hover:text-red-600 dark:hover:text-red-400 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    aria-label={`Delete ${item.term}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed max-w-3xl">
                {item.definition}
              </p>

              <pre className="p-3 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md overflow-x-auto text-blue-800 dark:text-blue-300">
                {item.sqlExpression}
              </pre>
            </article>
          ))}
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {editingId ? 'Edit Glossary Term' : 'New Glossary Definition'}
              </h2>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-1.5">
                  <span className="font-medium text-slate-700 dark:text-slate-300">Term Name</span>
                  <input
                    type="text"
                    value={form.term}
                    onChange={(e) => setForm({ ...form, term: e.target.value })}
                    placeholder="e.g., Net Revenue"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="font-medium text-slate-700 dark:text-slate-300">Category</span>
                  <input
                    type="text"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    placeholder="Finance, Growth, Support..."
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                  />
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="font-medium text-slate-700 dark:text-slate-300">Business Definition</span>
                <textarea
                  value={form.definition}
                  onChange={(e) => setForm({ ...form, definition: e.target.value })}
                  rows={3}
                  placeholder="Describe exactly how this business metric is calculated and what records are included or excluded."
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="font-medium text-slate-700 dark:text-slate-300">Canonical SQL Pattern</span>
                <textarea
                  value={form.sqlExpression}
                  onChange={(e) => setForm({ ...form, sqlExpression: e.target.value })}
                  rows={3}
                  placeholder="SUM(COALESCE(o.subtotal, 0) - COALESCE(o.discount_amount, 0))"
                  className="w-full font-mono px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Related Tables (comma separated)
                </span>
                <input
                  type="text"
                  value={form.relatedTables}
                  onChange={(e) => setForm({ ...form, relatedTables: e.target.value })}
                  placeholder={availableTables.slice(0, 3).join(', ')}
                  className="w-full font-mono px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                />
              </label>

              {error && <p className="text-red-600 dark:text-red-400">{error}</p>}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="px-3.5 py-2 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Definition'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
