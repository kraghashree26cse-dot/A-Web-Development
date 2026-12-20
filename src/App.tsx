import { useCallback, useEffect, useState } from 'react';
import { Moon, Sparkles, Sun } from 'lucide-react';
import {
  clearHistoryApi,
  executeSql,
  explainSqlApi,
  fetchExamples,
  fetchGlossary,
  fetchHistory,
  fetchSchema,
  fetchSettings,
  formatSqlApi,
  generateSql,
  importCustomSchema,
  removeExample,
  removeGlossaryTerm,
  resetSchema,
  saveExample,
  saveGlossaryTerm,
  updateSettings,
  validateSql,
} from './api';
import { ExamplesView } from './components/ExamplesView';
import { GlossaryView } from './components/GlossaryView';
import { GovernanceView } from './components/GovernanceView';
import { HistoryView } from './components/HistoryView';
import { ResultsPanel } from './components/ResultsPanel';
import { SchemaSidebar } from './components/SchemaSidebar';
import { SqlEditor } from './components/SqlEditor';
import type {
  CorrectionAttempt,
  ExecutionResult,
  FewShotExample,
  GlossaryTerm,
  ProfilingRules,
  PromptPayloadPreview,
  QueryHistoryEntry,
  RoleDefinition,
  SchemaMetadataResponse,
  SqlAnalysisResponse,
  SqlDialect,
  UserRole,
  ValidationResult,
} from './types';

type NavTab = 'studio' | 'glossary' | 'examples' | 'governance' | 'history';

const STARTER_PROMPTS = [
  'Top 10 customers by net revenue',
  'Monthly net revenue trend for 2026',
  'Product category gross margin and units sold',
  'Active MRR and churn rate by subscription plan',
  'Open support ticket backlog by priority',
];

const DIALECT_OPTIONS: Array<{ id: SqlDialect; label: string }> = [
  { id: 'sqlite', label: 'SQLite (Live)' },
  { id: 'postgresql', label: 'PostgreSQL' },
  { id: 'mysql', label: 'MySQL' },
  { id: 'snowflake', label: 'Snowflake' },
];

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>('studio');
  const [dialect, setDialect] = useState<SqlDialect>('sqlite');
  const [role, setRole] = useState<UserRole>('analyst');
  const [autoExecute, setAutoExecute] = useState(true);

  const [schema, setSchema] = useState<SchemaMetadataResponse | null>(null);
  const [schemaLoading, setSchemaLoading] = useState(true);
  const [glossary, setGlossary] = useState<GlossaryTerm[]>([]);
  const [examples, setExamples] = useState<FewShotExample[]>([]);
  const [rules, setRules] = useState<ProfilingRules | null>(null);
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [history, setHistory] = useState<QueryHistoryEntry[]>([]);

  // Studio state
  const [prompt, setPrompt] = useState('Top 10 customers by net revenue');
  const [sql, setSql] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [isExplaining, setIsExplaining] = useState(false);

  const [execution, setExecution] = useState<ExecutionResult | null>(null);
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [explanation, setExplanation] = useState('');
  const [optimizationTips, setOptimizationTips] = useState<string[]>([]);
  const [assumptions, setAssumptions] = useState<string[]>([]);
  const [corrections, setCorrections] = useState<CorrectionAttempt[]>([]);
  const [promptPreview, setPromptPreview] = useState<PromptPayloadPreview | null>(null);
  const [manualAnalysis, setManualAnalysis] = useState<SqlAnalysisResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 2600);
  }, []);

  const loadSchema = useCallback(async (targetRole: UserRole, targetDialect: SqlDialect) => {
    setSchemaLoading(true);
    try {
      const data = await fetchSchema(targetRole, targetDialect);
      setSchema(data);
      setRoles(data.allRoles);
    } finally {
      setSchemaLoading(false);
    }
  }, []);

  const refreshHistory = useCallback(async () => {
    const res = await fetchHistory();
    setHistory(res.history);
  }, []);

  useEffect(() => {
    loadSchema(role, dialect);
  }, [role, dialect, loadSchema]);

  useEffect(() => {
    Promise.all([fetchGlossary(), fetchExamples(), fetchSettings(), fetchHistory()])
      .then(([g, ex, st, hist]) => {
        setGlossary(g.terms);
        setExamples(ex.examples);
        setRules(st.rules);
        if (st.roles.length) setRoles(st.roles);
        setHistory(hist.history);
      })
      .catch(() => {
        // Initial load errors surfaced on user action
      });
  }, []);

  const handleGenerate = async (overridePrompt?: string) => {
    const targetPrompt = (overridePrompt ?? prompt).trim();
    if (!targetPrompt) {
      setErrorMessage('Enter a plain-English question to generate SQL.');
      return;
    }

    setErrorMessage(null);
    setManualAnalysis(null);
    setIsGenerating(true);
    try {
      const res = await generateSql({
        prompt: targetPrompt,
        dialect,
        role,
        autoExecute: autoExecute && dialect === 'sqlite',
      });
      setSql(res.sql);
      setValidation(res.validation);
      setExplanation(res.explanation);
      setOptimizationTips(res.optimizationTips);
      setAssumptions(res.assumptions);
      setCorrections(res.corrections);
      setPromptPreview(res.promptPreview);
      setExecution(res.execution ?? null);

      if (!res.validation.isValid) {
        const firstErr = res.validation.issues.find((i) => i.severity === 'error')?.message;
        if (firstErr) setErrorMessage(firstErr);
      }
      await refreshHistory();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to generate SQL query.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRun = async () => {
    if (!sql.trim()) return;
    setErrorMessage(null);
    setIsRunning(true);
    try {
      const result = await executeSql({ sql, dialect, role, prompt });
      setSql(result.sql);
      setExecution(result);
      setValidation(result.validation);
      await refreshHistory();
    } catch (err) {
      const typed = err as Error & { validation?: ValidationResult };
      setExecution(null);
      if (typed.validation) setValidation(typed.validation);
      setErrorMessage(typed.message || 'Query execution failed.');
      await refreshHistory();
    } finally {
      setIsRunning(false);
    }
  };

  const handleValidate = async () => {
    if (!sql.trim()) return;
    setErrorMessage(null);
    setIsValidating(true);
    try {
      const res = await validateSql({ sql, dialect, role });
      setValidation(res);
      if (!res.isValid) {
        const firstErr = res.issues.find((i) => i.severity === 'error')?.message;
        if (firstErr) setErrorMessage(firstErr);
      } else {
        showNotice(`Valid ${res.statementType} statement.`);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Validation failed.');
    } finally {
      setIsValidating(false);
    }
  };

  const handleFormat = async () => {
    if (!sql.trim()) return;
    const res = await formatSqlApi(sql, dialect);
    setSql(res.sql);
  };

  const handleExplain = async () => {
    if (!sql.trim()) return;
    setErrorMessage(null);
    setIsExplaining(true);
    try {
      const analysis = await explainSqlApi({ sql, dialect, role });
      setManualAnalysis(analysis);
      showNotice('Explanation updated under Explanation & Tips.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to explain SQL.');
    } finally {
      setIsExplaining(false);
    }
  };

  const handleInsertIdentifier = (ident: string) => {
    setSql((prev) => {
      if (!prev.trim()) return `SELECT ${ident}\nFROM ${ident.split('.')[0]}\nLIMIT 25`;
      const sep = prev.endsWith(' ') || prev.endsWith('\n') ? '' : ' ';
      return `${prev}${sep}${ident}`;
    });
  };

  const handleImportDdl = async (ddl: string) => {
    const res = await importCustomSchema(ddl);
    await loadSchema(role, dialect);
    setExecution(null);
    setValidation(null);
    showNotice(`Loaded ${res.tablesCreated.length} custom table(s).`);
  };

  const handleResetSchema = async () => {
    await resetSchema();
    await loadSchema(role, dialect);
    setExecution(null);
    setValidation(null);
    showNotice('Restored default SaaS & Commerce schema.');
  };

  const handleSaveAsExample = async () => {
    if (!prompt.trim() || !sql.trim()) return;
    const res = await saveExample({
      question: prompt.trim(),
      sql: sql.trim(),
      dialect,
      notes: 'Saved from Studio after verification.',
    });
    setExamples(res.examples);
    showNotice('Saved to verified few-shot examples.');
  };

  const handleSaveGlossary = async (term: {
    id?: number;
    term: string;
    category: string;
    definition: string;
    sqlExpression: string;
    relatedTables: string[];
  }) => {
    const res = await saveGlossaryTerm(term);
    setGlossary(res.terms);
    showNotice('Glossary definition saved.');
  };

  const handleDeleteGlossary = async (id: number) => {
    const res = await removeGlossaryTerm(id);
    setGlossary(res.terms);
  };

  const handleSaveExample = async (example: {
    question: string;
    sql: string;
    dialect: SqlDialect;
    notes: string;
  }) => {
    const res = await saveExample(example);
    setExamples(res.examples);
    showNotice('Example pair saved.');
  };

  const handleDeleteExample = async (id: number) => {
    const res = await removeExample(id);
    setExamples(res.examples);
  };

  const handleSaveRules = async (next: ProfilingRules) => {
    const res = await updateSettings(next);
    setRules(res.rules);
    showNotice('Governance policy updated.');
  };

  const handleClearHistory = async () => {
    await clearHistoryApi();
    setHistory([]);
    showNotice('Query history cleared.');
  };

  const navItems: Array<{ id: NavTab; label: string }> = [
    { id: 'studio', label: 'Studio' },
    { id: 'glossary', label: 'Glossary' },
    { id: 'examples', label: 'Examples' },
    { id: 'governance', label: 'Governance' },
    { id: 'history', label: 'History' },
  ];

  const authorizedTableNames = schema?.tables.filter((t) => t.authorized).map((t) => t.name) ?? [];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Clean 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('studio')}
            className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            SQL Query Generator
          </button>

          <nav
            aria-label="Primary"
            className="flex items-center gap-5 sm:gap-7 overflow-x-auto"
          >
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 cursor-pointer ${
                  activeTab === item.id
                    ? 'text-blue-700 dark:text-blue-400 border-blue-700 dark:border-blue-400'
                    : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{darkMode ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5">
        {notice && (
          <div
            role="status"
            className="mb-4 px-4 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-md"
          >
            {notice}
          </div>
        )}

        {activeTab === 'studio' && (
          <div className="space-y-4">
            {/* Workspace Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="flex items-center gap-2">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Dialect</span>
                  <select
                    value={dialect}
                    onChange={(e) => {
                      const next = e.target.value as SqlDialect;
                      setDialect(next);
                      if (next !== 'sqlite') setExecution(null);
                    }}
                    className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-blue-600/30 cursor-pointer"
                  >
                    {DIALECT_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex items-center gap-2">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Role</span>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-blue-600/30 cursor-pointer"
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </label>

                {dialect === 'sqlite' && (
                  <label className="flex items-center gap-2 text-slate-600 dark:text-slate-400 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoExecute}
                      onChange={(e) => setAutoExecute(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                    />
                    <span>Auto-run valid queries</span>
                  </label>
                )}
              </div>

              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {schema?.isCustomSchema ? 'Custom DDL sandbox' : 'SaaS & Commerce DB'}
                <span aria-hidden="true"> · </span>
                <span>Limit {rules?.defaultLimit ?? 100}</span>
                <span aria-hidden="true"> · </span>
                <span>Timeout {rules?.timeoutMs ?? 5000} ms</span>
              </div>
            </div>

            {/* 2-Column Studio Layout */}
            <div className="flex flex-col lg:flex-row gap-5 items-start">
              <SchemaSidebar
                schema={schema}
                loading={schemaLoading}
                onInsertIdentifier={handleInsertIdentifier}
                onImportDdl={handleImportDdl}
                onResetSchema={handleResetSchema}
              />

              <section className="flex-1 min-w-0 w-full space-y-4">
                {/* Natural Language Prompt Composer */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="nl-prompt"
                      className="text-xs font-semibold text-slate-900 dark:text-slate-100"
                    >
                      Ask in plain English
                    </label>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Schema metadata only · Zero data retention
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-3">
                    <textarea
                      id="nl-prompt"
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                          e.preventDefault();
                          handleGenerate();
                        }
                      }}
                      rows={2}
                      placeholder="Example: Show monthly net revenue and completed order counts for 2026, excluding soft-deleted records"
                      className="flex-1 text-sm p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 resize-y"
                    />
                    <button
                      type="button"
                      onClick={() => handleGenerate()}
                      disabled={isGenerating || !prompt.trim()}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-md transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer self-stretch sm:self-end"
                    >
                      <Sparkles className="w-4 h-4" />
                      {isGenerating ? 'Generating...' : 'Generate SQL'}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                    <span className="text-slate-400 dark:text-slate-500">Try:</span>
                    {STARTER_PROMPTS.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => {
                          setPrompt(item);
                          handleGenerate(item);
                        }}
                        className="text-slate-600 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 hover:underline transition-colors text-left cursor-pointer"
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>

                {/* SQL Editor */}
                <SqlEditor
                  value={sql}
                  onChange={setSql}
                  dialect={dialect}
                  onRun={handleRun}
                  onValidate={handleValidate}
                  onFormat={handleFormat}
                  onExplain={handleExplain}
                  isRunning={isRunning}
                  isValidating={isValidating}
                  isExplaining={isExplaining}
                  canExecute={dialect === 'sqlite'}
                />

                {/* Results / Explain / Insights / Privacy */}
                <ResultsPanel
                  execution={execution}
                  validation={validation}
                  explanation={explanation}
                  optimizationTips={optimizationTips}
                  assumptions={assumptions}
                  corrections={corrections}
                  promptPreview={promptPreview}
                  manualAnalysis={manualAnalysis}
                  errorMessage={errorMessage}
                  onSaveAsExample={handleSaveAsExample}
                  canSaveAsExample={Boolean(prompt.trim() && sql.trim() && validation?.isValid)}
                />
              </section>
            </div>
          </div>
        )}

        {activeTab === 'glossary' && (
          <GlossaryView
            terms={glossary}
            availableTables={authorizedTableNames}
            onSave={handleSaveGlossary}
            onDelete={handleDeleteGlossary}
          />
        )}

        {activeTab === 'examples' && (
          <ExamplesView
            examples={examples}
            onSave={handleSaveExample}
            onDelete={handleDeleteExample}
            onOpenInStudio={(ex) => {
              setPrompt(ex.question);
              setSql(ex.sql);
              setDialect(ex.dialect);
              setExecution(null);
              setValidation(null);
              setErrorMessage(null);
              setActiveTab('studio');
            }}
          />
        )}

        {activeTab === 'governance' && (
          <GovernanceView
            rules={rules}
            roles={roles}
            activeRole={role}
            onChangeRole={setRole}
            onSaveRules={handleSaveRules}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            history={history}
            onClear={handleClearHistory}
            onRestore={(entry) => {
              setPrompt(entry.prompt);
              setSql(entry.sql);
              setDialect(entry.dialect);
              setRole(entry.role);
              setExecution(null);
              setValidation(null);
              setErrorMessage(null);
              setActiveTab('studio');
            }}
          />
        )}
      </main>
    </div>
  );
}
