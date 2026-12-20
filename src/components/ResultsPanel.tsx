import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  CheckCircle2,
  Download,
  Info,
  Search,
  ShieldAlert,
} from 'lucide-react';
import type {
  CorrectionAttempt,
  ExecutionResult,
  PromptPayloadPreview,
  SqlAnalysisResponse,
  ValidationResult,
} from '../types';

interface ResultsPanelProps {
  execution: ExecutionResult | null;
  validation: ValidationResult | null;
  explanation: string;
  optimizationTips: string[];
  assumptions: string[];
  corrections: CorrectionAttempt[];
  promptPreview: PromptPayloadPreview | null;
  manualAnalysis: SqlAnalysisResponse | null;
  errorMessage: string | null;
  onSaveAsExample: () => void;
  canSaveAsExample: boolean;
}

type ResultTab = 'rows' | 'explain' | 'insights' | 'privacy';

function formatCellValue(value: string | number | boolean | null): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') {
    if (Number.isInteger(value)) return value.toLocaleString();
    return value.toLocaleString(undefined, { maximumFractionDigits: 4 });
  }
  return String(value);
}

function escapeCsvCell(value: string | number | boolean | null): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function ResultsPanel({
  execution,
  validation,
  explanation,
  optimizationTips,
  assumptions,
  corrections,
  promptPreview,
  manualAnalysis,
  errorMessage,
  onSaveAsExample,
  canSaveAsExample,
}: ResultsPanelProps) {
  const [activeTab, setActiveTab] = useState<ResultTab>('rows');
  const [filterText, setFilterText] = useState('');
  const [sortColIdx, setSortColIdx] = useState<number | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const explainSteps = execution?.explainPlan?.length
    ? execution.explainPlan
    : validation?.explainPlan ?? [];

  const displayExplanation = manualAnalysis?.explanation || explanation;
  const displayTips = manualAnalysis?.optimizationTips?.length
    ? manualAnalysis.optimizationTips
    : optimizationTips;
  const displayRisks = manualAnalysis?.riskNotes ?? [];

  const filteredAndSortedRows = useMemo(() => {
    if (!execution) return [];
    const q = filterText.trim().toLowerCase();
    let rows = execution.rows;
    if (q) {
      rows = rows.filter((row) =>
        row.some((cell) => String(cell ?? '').toLowerCase().includes(q)),
      );
    }
    if (sortColIdx !== null) {
      rows = [...rows].sort((a, b) => {
        const av = a[sortColIdx];
        const bv = b[sortColIdx];
        if (av === null && bv === null) return 0;
        if (av === null) return 1;
        if (bv === null) return -1;
        if (typeof av === 'number' && typeof bv === 'number') {
          return sortDir === 'asc' ? av - bv : bv - av;
        }
        return sortDir === 'asc'
          ? String(av).localeCompare(String(bv))
          : String(bv).localeCompare(String(av));
      });
    }
    return rows;
  }, [execution, filterText, sortColIdx, sortDir]);

  const handleSort = (idx: number) => {
    if (sortColIdx === idx) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColIdx(idx);
      setSortDir('asc');
    }
  };

  const handleDownloadCsv = () => {
    if (!execution || !execution.columns.length) return;
    const header = execution.columns.map(escapeCsvCell).join(',');
    const body = filteredAndSortedRows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([`${header}\n${body}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'query-results.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const hasAnyContent =
    execution || validation || displayExplanation || errorMessage || corrections.length > 0 || promptPreview;

  if (!hasAnyContent) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-6 py-12 text-center">
        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
          Ready to translate and execute read-only SQL
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 max-w-md mx-auto leading-relaxed">
          Enter a plain-English question above or pick one of the starter prompts. Every query passes strict SELECT-only safety validation, RBAC table checks, and EXPLAIN dry runs before execution.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Error / Blocked alert */}
      {errorMessage && (
        <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-lg px-4 py-3 flex items-start gap-3">
          <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div className="text-xs text-red-800 dark:text-red-200 leading-relaxed">
            <span className="font-semibold">Query Blocked / Error: </span>
            {errorMessage}
          </div>
        </div>
      )}

      {/* Self-Correction trace notice */}
      {corrections.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-lg px-4 py-3 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Auto-corrected {corrections.length} {corrections.length === 1 ? 'issue' : 'issues'} during dry-run validation
            </span>
          </div>
          {corrections.map((c) => (
            <p key={c.attempt} className="text-xs text-amber-900/80 dark:text-amber-200/90 pl-6">
              Pass {c.attempt}: {c.reason} <span className="text-amber-700/80 dark:text-amber-400">({c.error})</span>
            </p>
          ))}
        </div>
      )}

      {/* Validation issues summary */}
      {validation && validation.issues.length > 0 && !errorMessage && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
          {validation.isValid ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Valid {validation.statementType}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-medium text-red-600 dark:text-red-400">
              <ShieldAlert className="w-3.5 h-3.5" />
              Validation failed
            </span>
          )}
          {validation.issues.map((issue, idx) => (
            <span
              key={`${issue.code}-${idx}`}
              className={`inline-flex items-center gap-1 ${
                issue.severity === 'error'
                  ? 'text-red-600 dark:text-red-400'
                  : issue.severity === 'warning'
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Info className="w-3 h-3 shrink-0" />
              {issue.message}
            </span>
          ))}
        </div>
      )}

      {/* Main tabbed results container */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'rows', label: execution ? `Results (${execution.rowCount})` : 'Results' },
                { id: 'explain', label: `Execution Plan (${explainSteps.length})` },
                { id: 'insights', label: 'Explanation & Tips' },
                { id: 'privacy', label: 'Prompt Privacy' },
              ] as Array<{ id: ResultTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs border border-slate-200 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {execution && (
              <span>
                {execution.durationMs} ms
                {execution.limitApplied !== null ? ` · limit ${execution.limitApplied}` : ''}
                {execution.maskedColumns.length > 0
                  ? ` · masked: ${execution.maskedColumns.join(', ')}`
                  : ''}
              </span>
            )}
            {canSaveAsExample && (
              <button
                type="button"
                onClick={onSaveAsExample}
                className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline font-medium whitespace-nowrap cursor-pointer"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                Save Example
              </button>
            )}
          </div>
        </div>

        {/* Tab: Results Table */}
        {activeTab === 'rows' && (
          <div>
            {!execution ? (
              <div className="px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                No executed rows yet. Click <span className="font-medium text-slate-800 dark:text-slate-200">Run Query</span> on the SQLite dialect to execute and inspect results.
              </div>
            ) : execution.columns.length === 0 ? (
              <div className="px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                Query executed cleanly and returned 0 rows.
              </div>
            ) : (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-100 dark:border-slate-800/80">
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={filterText}
                      onChange={(e) => setFilterText(e.target.value)}
                      placeholder="Filter result rows..."
                      aria-label="Filter result rows"
                      className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                    />
                  </div>

                  <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                    {execution.truncated && (
                      <span className="text-amber-700 dark:text-amber-400">
                        Results capped at {execution.limitApplied} rows
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={handleDownloadCsv}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download CSV
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto max-h-[420px]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800 z-10">
                      <tr>
                        {execution.columns.map((col, idx) => {
                          const isNumericCol =
                            execution.rows.length > 0 &&
                            typeof execution.rows.find((r) => r[idx] !== null)?.[idx] === 'number';
                          return (
                            <th
                              key={`${col}-${idx}`}
                              className={`px-3.5 py-2.5 font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap select-none ${
                                isNumericCol ? 'text-right' : 'text-left'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => handleSort(idx)}
                                className={`inline-flex items-center gap-1 hover:text-blue-700 dark:hover:text-blue-400 cursor-pointer ${
                                  isNumericCol ? 'flex-row-reverse' : ''
                                }`}
                              >
                                <span className="font-mono">{col}</span>
                                {sortColIdx === idx &&
                                  (sortDir === 'asc' ? (
                                    <ArrowUp className="w-3 h-3" />
                                  ) : (
                                    <ArrowDown className="w-3 h-3" />
                                  ))}
                              </button>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {filteredAndSortedRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={execution.columns.length}
                            className="px-4 py-8 text-center text-slate-500 dark:text-slate-400"
                          >
                            No rows match "{filterText}".
                          </td>
                        </tr>
                      ) : (
                        filteredAndSortedRows.map((row, rowIdx) => (
                          <tr
                            key={rowIdx}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                          >
                            {row.map((cell, cellIdx) => {
                              const isNumeric = typeof cell === 'number';
                              const isNull = cell === null;
                              return (
                                <td
                                  key={cellIdx}
                                  className={`px-3.5 py-2.5 whitespace-nowrap font-mono ${
                                    isNumeric
                                      ? 'text-right tabular-nums text-slate-900 dark:text-slate-100'
                                      : isNull
                                        ? 'text-slate-400 dark:text-slate-500 italic'
                                        : 'text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  {formatCellValue(cell)}
                                </td>
                              );
                            })}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab: EXPLAIN QUERY PLAN */}
        {activeTab === 'explain' && (
          <div className="p-4">
            {explainSteps.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                No SQLite execution plan available. Run Validate or Run Query on SQLite to inspect the query plan.
              </p>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                  Live dry-run output from <span className="font-mono text-slate-700 dark:text-slate-300">EXPLAIN QUERY PLAN</span>. Index lookups are faster than full table scans on large tables.
                </p>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                  {explainSteps.map((step, i) => {
                    const isScan = /SCAN/i.test(step.detail) && !/COVERING INDEX/i.test(step.detail);
                    return (
                      <div
                        key={`${step.id}-${i}`}
                        className="flex items-center justify-between gap-4 px-3.5 py-2.5 text-xs bg-white dark:bg-slate-950/30"
                      >
                        <div className="flex items-center gap-3 font-mono text-slate-800 dark:text-slate-200">
                          <span className="text-slate-400 tabular-nums w-6">{step.id}</span>
                          <span>{step.detail}</span>
                        </div>
                        <span
                          className={`text-[11px] font-medium whitespace-nowrap ${
                            isScan
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {isScan ? 'Full scan' : 'Indexed / Temp'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab: Plain-English Explanation & Optimization Tips */}
        {activeTab === 'insights' && (
          <div className="p-5 space-y-5">
            {!displayExplanation && displayTips.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                Generate a query or click Explain in the editor toolbar to view a plain-English breakdown and optimization advice.
              </p>
            ) : (
              <>
                {displayExplanation && (
                  <section>
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
                      Plain-English Explanation
                    </h3>
                    <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed max-w-3xl">
                      {displayExplanation}
                    </p>
                  </section>
                )}

                {displayTips.length > 0 && (
                  <section>
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                      Optimization Tips
                    </h3>
                    <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc pl-5">
                      {displayTips.map((tip, idx) => (
                        <li key={idx} className="leading-relaxed">
                          {tip}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {assumptions.length > 0 && (
                  <section>
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                      Business Rules & Assumptions Applied
                    </h3>
                    <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 list-disc pl-5">
                      {assumptions.map((item, idx) => (
                        <li key={idx} className="leading-relaxed">
                          {item}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {displayRisks.length > 0 && (
                  <section>
                    <h3 className="text-xs font-semibold text-amber-700 dark:text-amber-400 mb-2">
                      Risk & Hygiene Notes
                    </h3>
                    <ul className="space-y-1.5 text-xs text-amber-800 dark:text-amber-300 list-disc pl-5">
                      {displayRisks.map((note, idx) => (
                        <li key={idx} className="leading-relaxed">
                          {note}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            )}
          </div>
        )}

        {/* Tab: Prompt Privacy & Zero Data Retention Proof */}
        {activeTab === 'privacy' && (
          <div className="p-5 space-y-4">
            {!promptPreview ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                Generate a query from natural language to inspect the exact sanitized schema metadata payload sent to the model.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-4 border-b border-slate-200 dark:border-slate-800 text-xs">
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">Raw Row Data Sent</p>
                    <p className="font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                      None (schema metadata only)
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">Provider Retention</p>
                    <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5 font-mono">
                      store: false
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">Context Retrieved</p>
                    <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                      {promptPreview.selectedTables.length} tables · {promptPreview.retrievedGlossaryTerms.length} glossary · {promptPreview.retrievedFewShotQuestions.length} examples
                    </p>
                  </div>
                </div>

                {promptPreview.retrievedGlossaryTerms.length > 0 && (
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">Glossary Terms Matched: </span>
                    {promptPreview.retrievedGlossaryTerms.join(' · ')}
                  </div>
                )}

                {promptPreview.retrievedFewShotQuestions.length > 0 && (
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">Few-Shot Pairs Matched: </span>
                    {promptPreview.retrievedFewShotQuestions.join(' · ')}
                  </div>
                )}

                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                    Sanitized Metadata Snapshot
                  </p>
                  <pre className="p-3.5 text-[11px] leading-5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md overflow-auto max-h-72 text-slate-700 dark:text-slate-300">
                    {promptPreview.schemaPromptSnippet}
                  </pre>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
