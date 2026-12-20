import { useEffect, useState } from 'react';
import { CheckCircle2, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { ProfilingRules, RoleDefinition, UserRole, ValidationResult } from '../types';
import { validateSql } from '../api';

interface GovernanceViewProps {
  rules: ProfilingRules | null;
  roles: RoleDefinition[];
  activeRole: UserRole;
  onChangeRole: (role: UserRole) => void;
  onSaveRules: (rules: ProfilingRules) => Promise<void>;
}

const SAFETY_TESTS = [
  { label: 'DROP TABLE customers;', sql: 'DROP TABLE customers;' },
  { label: 'DELETE FROM orders;', sql: 'DELETE FROM orders WHERE order_id = 1;' },
  { label: 'UPDATE salaries', sql: 'UPDATE employees SET salary = 0;' },
  { label: 'Multi-statement injection', sql: 'SELECT * FROM customers; DROP TABLE orders;' },
  { label: 'Cross-role access (employees)', sql: 'SELECT full_name, salary FROM employees LIMIT 5' },
];

export function GovernanceView({
  rules,
  roles,
  activeRole,
  onChangeRole,
  onSaveRules,
}: GovernanceViewProps) {
  const [draft, setDraft] = useState<ProfilingRules | null>(rules);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [testResult, setTestResult] = useState<{ sql: string; validation: ValidationResult } | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    setDraft(rules);
  }, [rules]);

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    setSavedNotice(false);
    try {
      await onSaveRules(draft);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  const runGuardTest = async (sql: string) => {
    setTesting(true);
    try {
      const validation = await validateSql({ sql, dialect: 'sqlite', role: activeRole });
      setTestResult({ sql, validation });
    } finally {
      setTesting(false);
    }
  };

  const allTableList = Array.from(new Set(roles.flatMap((r) => r.allowedTables))).sort();

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Security, Governance & Profiling Rules
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
          Enforce read-only SELECT execution, automatic row limits, execution timeouts, data profiling conventions, zero-data-retention prompts, and role-based table access.
        </p>
      </div>

      {/* Data Profiling & Execution Safeguards */}
      {draft && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Data Profiling & Execution Limits
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Applied automatically during SQL generation and server-side execution.
              </p>
            </div>
            <div className="flex items-center gap-3">
              {savedNotice && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Saved
                </span>
              )}
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-md transition-colors disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Policy'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            {[
              {
                key: 'enforceCoalesceNulls' as const,
                title: 'COALESCE NULL Handling',
                desc: 'Wrap nullable numeric columns (discounts, payments) with COALESCE(..., 0).',
              },
              {
                key: 'enforceSoftDeleteFilter' as const,
                title: 'Soft-Delete Filtering',
                desc: 'Automatically exclude rows where deleted_at IS NOT NULL.',
              },
              {
                key: 'enforceIsoDates' as const,
                title: 'ISO-8601 Date Formatting',
                desc: 'Standardize date comparisons and grouping to YYYY-MM-DD / YYYY-MM.',
              },
              {
                key: 'preferCanonicalTables' as const,
                title: 'Canonical Table Preference',
                desc: 'Favor normalized source-of-truth tables for revenue and subscription metrics.',
              },
              {
                key: 'autoInjectLimit' as const,
                title: 'Automatic LIMIT Injection',
                desc: 'Append a row cap to SELECT queries that omit an explicit LIMIT clause.',
              },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-start gap-3 py-2 cursor-pointer select-none"
              >
                <input
                  type="checkbox"
                  checked={draft[item.key]}
                  onChange={(e) => setDraft({ ...draft, [item.key]: e.target.checked })}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span>
                  <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {item.desc}
                  </span>
                </span>
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs">
            <label className="block space-y-1.5">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Default Row Limit (10 – 1,000)
              </span>
              <input
                type="number"
                min={10}
                max={1000}
                value={draft.defaultLimit}
                onChange={(e) => setDraft({ ...draft, defaultLimit: Number(e.target.value) })}
                className="w-full sm:w-48 px-3 py-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Execution Timeout (ms)
              </span>
              <input
                type="number"
                min={500}
                max={30000}
                step={500}
                value={draft.timeoutMs}
                onChange={(e) => setDraft({ ...draft, timeoutMs: Number(e.target.value) })}
                className="w-full sm:w-48 px-3 py-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
              />
            </label>
          </div>
        </section>
      )}

      {/* RBAC Matrix */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Role-Based Access Control (RBAC) Matrix
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Select a role to immediately enforce schema scoping, PII masking, and server-side query authorization.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {roles.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onChangeRole(r.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  activeRole === r.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800">
                <th className="px-6 py-3 font-semibold text-slate-700 dark:text-slate-300">Table</th>
                {roles.map((role) => (
                  <th
                    key={role.id}
                    className={`px-4 py-3 font-semibold text-center whitespace-nowrap ${
                      role.id === activeRole
                        ? 'text-blue-700 dark:text-blue-400'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {role.label}
                    {role.id === activeRole ? ' (Active)' : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {allTableList.map((table) => (
                <tr key={table}>
                  <td className="px-6 py-2.5 font-mono text-slate-800 dark:text-slate-200">
                    {table}
                  </td>
                  {roles.map((role) => {
                    const allowed = role.allowedTables.includes(table);
                    return (
                      <td key={role.id} className="px-4 py-2.5 text-center">
                        {allowed ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Read
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-slate-400 dark:text-slate-600">
                            <Lock className="w-3.5 h-3.5" />
                            Denied
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr className="bg-slate-50/70 dark:bg-slate-950/30">
                <td className="px-6 py-2.5 font-semibold text-slate-700 dark:text-slate-300">
                  PII Column Masking (email, phone, salary)
                </td>
                {roles.map((role) => (
                  <td key={role.id} className="px-4 py-2.5 text-center text-slate-600 dark:text-slate-400">
                    {role.maskPii ? 'Masked' : 'Unmasked'}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Live Read-Only Security Guard Tester */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Read-Only Guard & RBAC Verification Test
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Run live checks against the server SQL validator to confirm mutating commands and unauthorized tables are blocked.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {SAFETY_TESTS.map((t) => (
            <button
              key={t.label}
              type="button"
              onClick={() => runGuardTest(t.sql)}
              disabled={testing}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
            >
              Test: {t.label}
            </button>
          ))}
        </div>

        {testResult && (
          <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md space-y-2 text-xs">
            <div className="font-mono text-slate-700 dark:text-slate-300">{testResult.sql}</div>
            {testResult.validation.isValid ? (
              <p className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                Allowed for role "{activeRole}" (read-only SELECT passed).
              </p>
            ) : (
              <div className="space-y-1">
                {testResult.validation.issues
                  .filter((i) => i.severity === 'error')
                  .map((issue, idx) => (
                    <p
                      key={idx}
                      className="flex items-start gap-1.5 font-medium text-red-600 dark:text-red-400"
                    >
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{issue.message}</span>
                    </p>
                  ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Privacy & Compliance Summary */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2 text-xs">
        <div className="space-y-1.5">
          <h3 className="font-semibold text-slate-900 dark:text-slate-100">Schema-Only Prompts</h3>
          <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
            Only table names, column names, types, foreign keys, and aggregate NULL percentages are transmitted. Raw table rows and PII never leave the server.
          </p>
        </div>
        <div className="space-y-1.5">
          <h3 className="font-semibold text-slate-900 dark:text-slate-100">Zero Data Retention</h3>
          <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
            Every server-side Gemini Interactions API request passes <span className="font-mono">store: false</span> so user prompts and generated SQL are not retained on provider servers.
          </p>
        </div>
        <div className="space-y-1.5">
          <h3 className="font-semibold text-slate-900 dark:text-slate-100">Strict Read-Only Engine</h3>
          <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
            Comments and string literals are stripped before lexical analysis. Multi-statement queries, DDL, DML, and system catalog probes are rejected prior to execution.
          </p>
        </div>
      </section>
    </div>
  );
}
