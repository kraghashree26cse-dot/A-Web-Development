import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Database,
  KeyRound,
  Link2,
  Lock,
  RotateCcw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import type { SchemaMetadataResponse, SchemaTable } from '../types';

interface SchemaSidebarProps {
  schema: SchemaMetadataResponse | null;
  loading: boolean;
  onInsertIdentifier: (text: string) => void;
  onImportDdl: (ddl: string) => Promise<void>;
  onResetSchema: () => Promise<void>;
}

const SAMPLE_CUSTOM_DDL = `CREATE TABLE clinics (
  clinic_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE patients (
  patient_id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT,
  FOREIGN KEY (clinic_id) REFERENCES clinics(clinic_id)
);

CREATE TABLE appointments (
  appointment_id INTEGER PRIMARY KEY,
  patient_id INTEGER NOT NULL,
  visit_date TEXT NOT NULL,
  fee REAL NOT NULL,
  status TEXT NOT NULL,
  FOREIGN KEY (patient_id) REFERENCES patients(patient_id)
);

INSERT INTO clinics VALUES (1, 'Northside Care', 'Seattle', NULL), (2, 'Harbor Clinic', 'Portland', NULL);
INSERT INTO patients VALUES (1, 1, 'Elena Ortiz', 'elena@example.com'), (2, 2, 'Marcus Lee', NULL);
INSERT INTO appointments VALUES (1, 1, '2026-10-04', 180.0, 'completed'), (2, 2, '2026-10-12', 240.0, 'scheduled');`;

export function SchemaSidebar({
  schema,
  loading,
  onInsertIdentifier,
  onImportDdl,
  onResetSchema,
}: SchemaSidebarProps) {
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    customers: true,
    orders: true,
  });
  const [showImport, setShowImport] = useState(false);
  const [ddlText, setDdlText] = useState(SAMPLE_CUSTOM_DDL);
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const filteredTables = useMemo(() => {
    if (!schema) return [];
    const q = search.trim().toLowerCase();
    if (!q) return schema.tables;
    return schema.tables.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.columns.some((c) => c.name.toLowerCase().includes(q)),
    );
  }, [schema, search]);

  const toggleTable = (name: string) => {
    setExpanded((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const handleImportSubmit = async () => {
    setImportError(null);
    setImporting(true);
    try {
      await onImportDdl(ddlText);
      setShowImport(false);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import DDL.');
    } finally {
      setImporting(false);
    }
  };

  const renderTable = (table: SchemaTable) => {
    const isOpen = Boolean(expanded[table.name]);
    return (
      <div
        key={table.name}
        className="border-b border-slate-200/80 dark:border-slate-800/80 last:border-b-0"
      >
        <button
          type="button"
          onClick={() => toggleTable(table.name)}
          className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            {isOpen ? (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}
            <span
              className={`font-mono text-xs font-medium truncate ${
                table.authorized
                  ? 'text-slate-900 dark:text-slate-100'
                  : 'text-slate-400 dark:text-slate-500 line-through'
              }`}
            >
              {table.name}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {!table.authorized ? (
              <Lock className="w-3 h-3 text-amber-600 dark:text-amber-500" aria-label="Restricted by role" />
            ) : (
              <span>{table.rowCount}</span>
            )}
          </div>
        </button>

        {isOpen && (
          <div className="pb-2.5 px-3 bg-slate-50/70 dark:bg-slate-950/30">
            <div className="flex items-center justify-between gap-2 pt-1 pb-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                {table.columns.length} cols
                {table.hasSoftDelete ? ' · soft-delete' : ''}
              </span>
              {table.authorized && (
                <button
                  type="button"
                  onClick={() => onInsertIdentifier(table.name)}
                  className="text-blue-700 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                >
                  Insert
                </button>
              )}
            </div>

            {!table.authorized ? (
              <p className="text-[11px] text-amber-700 dark:text-amber-400 leading-relaxed">
                Restricted for the current RBAC role. Excluded from LLM schema context and blocked on execution.
              </p>
            ) : (
              <ul className="space-y-1">
                {table.columns.map((col) => (
                  <li key={col.name}>
                    <button
                      type="button"
                      onClick={() => onInsertIdentifier(`${table.name}.${col.name}`)}
                      className="w-full flex items-center justify-between gap-2 py-0.5 text-left hover:text-blue-700 dark:hover:text-blue-400 transition-colors cursor-pointer group"
                      title={
                        col.foreignKey
                          ? `Foreign key → ${col.foreignKey.table}.${col.foreignKey.column}`
                          : col.profile
                            ? `${col.profile.nullCount} NULLs (${Math.round(col.profile.nullRatio * 100)}%) · ${col.profile.distinctCount} distinct`
                            : col.name
                      }
                    >
                      <span className="flex items-center gap-1.5 min-w-0 font-mono text-[11px] text-slate-700 dark:text-slate-300 group-hover:text-blue-700 dark:group-hover:text-blue-400">
                        {col.isPrimaryKey ? (
                          <KeyRound className="w-3 h-3 text-amber-600 shrink-0" />
                        ) : col.foreignKey ? (
                          <Link2 className="w-3 h-3 text-blue-600 shrink-0" />
                        ) : (
                          <span className="w-3 shrink-0" />
                        )}
                        <span className="truncate">{col.name}</span>
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500 shrink-0">
                        {col.isPii ? 'PII · ' : ''}
                        {col.type.toLowerCase()}
                        {col.profile && col.profile.nullRatio > 0
                          ? ` · ${Math.round(col.profile.nullRatio * 100)}%∅`
                          : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="w-full lg:w-[272px] shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col overflow-hidden lg:max-h-[calc(100vh-148px)]">
      <div className="px-3.5 py-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <Database className="w-3.5 h-3.5 text-slate-500" />
            <span>Schema Explorer</span>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {schema ? `${schema.authorizedTables}/${schema.totalTables} allowed` : '...'}
          </span>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter tables or columns..."
            aria-label="Filter schema tables or columns"
            className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="p-4 space-y-2.5">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-7 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
            ))}
          </div>
        ) : filteredTables.length === 0 ? (
          <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
            No matching tables or columns.
          </div>
        ) : (
          filteredTables.map(renderTable)
        )}
      </div>

      <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setImportError(null);
            setShowImport(true);
          }}
          className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          Import DDL
        </button>

        {schema?.isCustomSchema && (
          <button
            type="button"
            onClick={onResetSchema}
            className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            title="Restore default SaaS & Commerce schema"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        )}
      </div>

      {showImport && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Import Custom SQL DDL Schema
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Paste CREATE TABLE, CREATE INDEX, and optional INSERT seed statements to test against your own schema.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowImport(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <textarea
                value={ddlText}
                onChange={(e) => setDdlText(e.target.value)}
                rows={12}
                className="w-full font-mono text-xs p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
              />
              {importError && (
                <p className="text-xs text-red-600 dark:text-red-400">{importError}</p>
              )}
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowImport(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleImportSubmit}
                  disabled={importing}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50 cursor-pointer"
                >
                  {importing ? 'Loading Schema...' : 'Load Schema'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
