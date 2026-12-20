import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import {
  clearQueryHistory,
  createFewShotExample,
  deleteFewShotExample,
  deleteGlossaryTerm,
  executeReadOnlyQuery,
  getAllTableNames,
  getAuthorizedTableNames,
  getProfilingRules,
  inspectSchemaMetadata,
  isCustomSchemaActive,
  listFewShotExamples,
  listGlossaryTerms,
  listQueryHistory,
  loadCustomDdlSchema,
  logQueryHistory,
  resetToDefaultSchema,
  ROLES,
  runExplainPlan,
  saveProfilingRules,
  upsertGlossaryTerm,
} from './server/db.ts';
import {
  analyzeSqlWithGemini,
  buildProfilingInstructions,
  buildSchemaContext,
  generateSqlWithGemini,
  selfCorrectSqlWithGemini,
  SQL_MODEL,
} from './server/gemini.ts';
import { retrieveRelevantExamples, retrieveRelevantGlossary, selectRelevantTables } from './server/rag.ts';
import { extractReferencedTables, formatSqlQuery, validateSqlSafety } from './server/sqlGuard.ts';
import type {
  CorrectionAttempt,
  GenerateSqlResponse,
  ProfilingRules,
  SqlDialect,
  UserRole,
} from './shared/types.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

const VALID_DIALECTS = new Set<SqlDialect>(['sqlite', 'postgresql', 'mysql', 'snowflake']);
const VALID_ROLES = new Set<UserRole>(['admin', 'analyst', 'finance', 'support']);

function parseDialect(value: unknown): SqlDialect {
  const s = String(value || 'sqlite').toLowerCase() as SqlDialect;
  return VALID_DIALECTS.has(s) ? s : 'sqlite';
}

function parseRole(value: unknown): UserRole {
  const s = String(value || 'analyst').toLowerCase() as UserRole;
  return VALID_ROLES.has(s) ? s : 'analyst';
}

const app = express();
app.use(express.json({ limit: '1mb' }));

// --- Schema & Metadata ---

app.get('/api/schema', async (req: Request, res: Response) => {
  try {
    const role = parseRole(req.query.role);
    const dialect = parseDialect(req.query.dialect);
    const tables = await inspectSchemaMetadata(role);
    res.json({
      dialect,
      activeRole: role,
      tables,
      allRoles: ROLES,
      totalTables: tables.length,
      authorizedTables: tables.filter((t) => t.authorized).length,
      isCustomSchema: isCustomSchemaActive(),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to inspect schema.' });
  }
});

app.post('/api/schema/import', async (req: Request, res: Response) => {
  try {
    const ddl = typeof req.body?.ddl === 'string' ? req.body.ddl : '';
    const result = await loadCustomDdlSchema(ddl);
    res.json({ ok: true, tablesCreated: result.tablesCreated });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid DDL schema.' });
  }
});

app.post('/api/schema/reset', async (_req: Request, res: Response) => {
  try {
    await resetToDefaultSchema();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to reset database.' });
  }
});

// --- Natural Language to SQL Generation + Validation + Self-Correction ---

app.post('/api/generate', async (req: Request, res: Response) => {
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
  const dialect = parseDialect(req.body?.dialect);
  const role = parseRole(req.body?.role);
  const autoExecute = Boolean(req.body?.autoExecute);

  if (!prompt) {
    res.status(400).json({ error: 'Please enter a plain-English question to generate SQL.' });
    return;
  }

  try {
    const [allTablesMeta, allTableNames, allowedTableNames, glossaryTerms, fewShotExamples, rules] =
      await Promise.all([
        inspectSchemaMetadata(role),
        getAllTableNames(),
        getAuthorizedTableNames(role),
        listGlossaryTerms(),
        listFewShotExamples(),
        getProfilingRules(),
      ]);

    const authorizedTables = allTablesMeta.filter((t) => t.authorized);
    const allowedSet = new Set(allowedTableNames.map((t) => t.toLowerCase()));

    // Retrieve only relevant tables, glossary rules, and verified few-shot examples
    const selectedTables = selectRelevantTables(prompt, authorizedTables, 12);
    const retrievedGlossary = retrieveRelevantGlossary(prompt, glossaryTerms, 5);
    const retrievedExamples = retrieveRelevantExamples(prompt, fewShotExamples, allowedSet, 3);

    const generated = await generateSqlWithGemini({
      prompt,
      dialect,
      tables: selectedTables,
      glossary: retrievedGlossary,
      examples: retrievedExamples,
      rules,
    });

    const rawGeneratedSql = generated.sql;
    let currentSql = rawGeneratedSql;
    let explanation = generated.explanation;
    const corrections: CorrectionAttempt[] = [];

    // Validation & Self-Correction Loop (up to 2 automatic retries)
    let validation = validateSqlSafety({
      sql: currentSql,
      dialect,
      allowedTables: allowedTableNames,
      allTables: allTableNames,
      autoInjectLimit: rules.autoInjectLimit,
      defaultLimit: rules.defaultLimit,
    });

    for (let attempt = 1; attempt <= 2; attempt++) {
      let validationError: string | null = null;
      if (!validation.isValid) {
        const errors = validation.issues.filter((i) => i.severity === 'error').map((i) => i.message);
        validationError = errors.join(' | ');
      } else if (dialect === 'sqlite') {
        const explain = await runExplainPlan(validation.sanitizedSql);
        if (explain.error) {
          validationError = `SQLite EXPLAIN error: ${explain.error}`;
        } else {
          validation.explainPlan = explain.steps;
        }
      }

      if (!validationError) break;

      // Do NOT try to bypass RBAC denial or missing table access by guessing hidden tables
      if (validation.unauthorizedTables.length > 0) {
        break;
      }

      const fixed = await selfCorrectSqlWithGemini({
        prompt,
        brokenSql: currentSql,
        errorMessage: validationError,
        dialect,
        tables: selectedTables,
        rules,
      });

      corrections.push({
        attempt,
        originalSql: currentSql,
        error: validationError,
        correctedSql: fixed.sql,
        reason: fixed.reason,
      });

      currentSql = fixed.sql;
      if (fixed.explanation) explanation = fixed.explanation;

      validation = validateSqlSafety({
        sql: currentSql,
        dialect,
        allowedTables: allowedTableNames,
        allTables: allTableNames,
        autoInjectLimit: rules.autoInjectLimit,
        defaultLimit: rules.defaultLimit,
      });
    }

    // Final EXPLAIN attachment for valid SQLite queries
    if (validation.isValid && dialect === 'sqlite' && validation.explainPlan.length === 0) {
      const explain = await runExplainPlan(validation.sanitizedSql);
      if (explain.error) {
        validation.isValid = false;
        validation.issues.push({
          code: 'EXPLAIN_ERROR',
          severity: 'error',
          message: explain.error,
        });
      } else {
        validation.explainPlan = explain.steps;
      }
    }

    const formattedSql = formatSqlQuery(validation.sanitizedSql || currentSql, dialect);

    const promptPreview = {
      model: SQL_MODEL,
      store: false as const,
      rawRowDataIncluded: false as const,
      selectedTables: selectedTables.map((t) => t.name),
      retrievedGlossaryTerms: retrievedGlossary.map((g) => g.term),
      retrievedFewShotQuestions: retrievedExamples.map((e) => e.question),
      schemaPromptSnippet: buildSchemaContext(selectedTables),
      profilingRulesApplied: buildProfilingInstructions(rules),
    };

    const responsePayload: GenerateSqlResponse = {
      sql: formattedSql,
      rawGeneratedSql,
      dialect,
      explanation,
      optimizationTips: generated.optimizationTips,
      assumptions: generated.assumptions,
      validation,
      corrections,
      promptPreview,
      executed: false,
    };

    if (autoExecute && dialect === 'sqlite' && validation.isValid) {
      try {
        const execResult = await executeReadOnlyQuery({
          sql: validation.sanitizedSql,
          role,
          timeoutMs: rules.timeoutMs,
          appliedLimit: validation.appliedLimit,
        });
        responsePayload.executed = true;
        responsePayload.execution = {
          sql: formattedSql,
          ...execResult,
          limitApplied: validation.appliedLimit,
          validation,
        };
        await logQueryHistory({
          prompt,
          sql: formattedSql,
          dialect,
          role,
          status: 'success',
          rowCount: execResult.rowCount,
          durationMs: execResult.durationMs,
          selfCorrected: corrections.length > 0,
        });
      } catch (execErr) {
        const msg = execErr instanceof Error ? execErr.message : String(execErr);
        validation.isValid = false;
        validation.issues.push({ code: 'EXECUTION_ERROR', severity: 'error', message: msg });
        await logQueryHistory({
          prompt,
          sql: formattedSql,
          dialect,
          role,
          status: 'error',
          selfCorrected: corrections.length > 0,
          errorMessage: msg,
        });
      }
    } else {
      await logQueryHistory({
        prompt,
        sql: formattedSql,
        dialect,
        role,
        status: validation.isValid ? 'generated' : 'blocked',
        selfCorrected: corrections.length > 0,
        errorMessage: validation.isValid
          ? null
          : validation.issues.find((i) => i.severity === 'error')?.message ?? null,
      });
    }

    res.json(responsePayload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to generate SQL query.';
    res.status(500).json({ error: msg });
  }
});

// --- Validate / Dry-Run Check ---

app.post('/api/validate', async (req: Request, res: Response) => {
  try {
    const sql = typeof req.body?.sql === 'string' ? req.body.sql : '';
    const dialect = parseDialect(req.body?.dialect);
    const role = parseRole(req.body?.role);

    const [allTableNames, allowedTableNames, rules] = await Promise.all([
      getAllTableNames(),
      getAuthorizedTableNames(role),
      getProfilingRules(),
    ]);

    const validation = validateSqlSafety({
      sql,
      dialect,
      allowedTables: allowedTableNames,
      allTables: allTableNames,
      autoInjectLimit: rules.autoInjectLimit,
      defaultLimit: rules.defaultLimit,
    });

    if (validation.isValid && dialect === 'sqlite') {
      const explain = await runExplainPlan(validation.sanitizedSql);
      if (explain.error) {
        validation.isValid = false;
        validation.issues.push({
          code: 'EXPLAIN_ERROR',
          severity: 'error',
          message: explain.error,
        });
      } else {
        validation.explainPlan = explain.steps;
      }
    }

    res.json(validation);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Validation failed.' });
  }
});

// --- Guarded Read-Only Execution ---

app.post('/api/execute', async (req: Request, res: Response) => {
  const sql = typeof req.body?.sql === 'string' ? req.body.sql : '';
  const dialect = parseDialect(req.body?.dialect);
  const role = parseRole(req.body?.role);
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : 'Manual SQL query';

  if (dialect !== 'sqlite') {
    res.status(400).json({
      error: `Direct live execution runs against the embedded SQLite engine. Switch dialect to SQLite to execute, or use Validate & Explain for ${dialect.toUpperCase()} syntax.`,
    });
    return;
  }

  try {
    const [allTableNames, allowedTableNames, rules] = await Promise.all([
      getAllTableNames(),
      getAuthorizedTableNames(role),
      getProfilingRules(),
    ]);

    const validation = validateSqlSafety({
      sql,
      dialect: 'sqlite',
      allowedTables: allowedTableNames,
      allTables: allTableNames,
      autoInjectLimit: rules.autoInjectLimit,
      defaultLimit: rules.defaultLimit,
    });

    if (!validation.isValid) {
      const firstErr =
        validation.issues.find((i) => i.severity === 'error')?.message ?? 'Query blocked by safety guard.';
      await logQueryHistory({
        prompt,
        sql,
        dialect,
        role,
        status: 'blocked',
        errorMessage: firstErr,
      });
      res.status(403).json({ error: firstErr, validation });
      return;
    }

    const result = await executeReadOnlyQuery({
      sql: validation.sanitizedSql,
      role,
      timeoutMs: rules.timeoutMs,
      appliedLimit: validation.appliedLimit,
    });

    const formattedSql = formatSqlQuery(validation.sanitizedSql, dialect);
    await logQueryHistory({
      prompt,
      sql: formattedSql,
      dialect,
      role,
      status: 'success',
      rowCount: result.rowCount,
      durationMs: result.durationMs,
    });

    res.json({
      sql: formattedSql,
      ...result,
      limitApplied: validation.appliedLimit,
      validation,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Query execution failed.';
    await logQueryHistory({
      prompt,
      sql,
      dialect,
      role,
      status: 'error',
      errorMessage: msg,
    });
    res.status(400).json({ error: msg });
  }
});

// --- Format SQL ---

app.post('/api/format', (req: Request, res: Response) => {
  const sql = typeof req.body?.sql === 'string' ? req.body.sql : '';
  const dialect = parseDialect(req.body?.dialect);
  res.json({ sql: formatSqlQuery(sql, dialect) });
});

// --- Plain-English Explanation & Optimization Tips ---

app.post('/api/explain', async (req: Request, res: Response) => {
  try {
    const sql = typeof req.body?.sql === 'string' ? req.body.sql.trim() : '';
    const dialect = parseDialect(req.body?.dialect);
    const role = parseRole(req.body?.role);
    if (!sql) {
      res.status(400).json({ error: 'SQL query is required.' });
      return;
    }
    const tables = (await inspectSchemaMetadata(role)).filter((t) => t.authorized);
    const analysis = await analyzeSqlWithGemini({ sql, dialect, tables });
    res.json(analysis);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to analyze query.' });
  }
});

// --- Business Logic Glossary ---

app.get('/api/glossary', async (_req: Request, res: Response) => {
  try {
    res.json({ terms: await listGlossaryTerms() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load glossary.' });
  }
});

app.post('/api/glossary', async (req: Request, res: Response) => {
  try {
    const { id, term, category, definition, sqlExpression, relatedTables } = req.body ?? {};
    if (!term || !definition || !sqlExpression) {
      res.status(400).json({ error: 'Term, definition, and SQL expression are required.' });
      return;
    }
    const terms = await upsertGlossaryTerm({
      id: id ? Number(id) : undefined,
      term: String(term),
      category: String(category || 'General'),
      definition: String(definition),
      sqlExpression: String(sqlExpression),
      relatedTables: Array.isArray(relatedTables) ? relatedTables.map(String) : [],
    });
    res.json({ terms });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save glossary term.' });
  }
});

app.delete('/api/glossary/:id', async (req: Request, res: Response) => {
  try {
    const terms = await deleteGlossaryTerm(Number(req.params.id));
    res.json({ terms });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete term.' });
  }
});

// --- Few-Shot Verified Examples ---

app.get('/api/examples', async (_req: Request, res: Response) => {
  try {
    res.json({ examples: await listFewShotExamples() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load examples.' });
  }
});

app.post('/api/examples', async (req: Request, res: Response) => {
  try {
    const { question, sql, dialect, tablesUsed, notes } = req.body ?? {};
    if (!question || !sql) {
      res.status(400).json({ error: 'Question and verified SQL are required.' });
      return;
    }
    const parsedTables =
      Array.isArray(tablesUsed) && tablesUsed.length > 0
        ? tablesUsed.map(String)
        : extractReferencedTables(String(sql));
    const examples = await createFewShotExample({
      question: String(question),
      sql: String(sql),
      dialect: parseDialect(dialect),
      tablesUsed: parsedTables,
      notes: String(notes || ''),
    });
    res.json({ examples });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save example.' });
  }
});

app.delete('/api/examples/:id', async (req: Request, res: Response) => {
  try {
    const examples = await deleteFewShotExample(Number(req.params.id));
    res.json({ examples });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete example.' });
  }
});

// --- Profiling & Governance Settings ---

app.get('/api/settings', async (_req: Request, res: Response) => {
  try {
    const rules = await getProfilingRules();
    res.json({ rules, roles: ROLES });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load settings.' });
  }
});

app.put('/api/settings', async (req: Request, res: Response) => {
  try {
    const rules = await saveProfilingRules(req.body as ProfilingRules);
    res.json({ rules });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save settings.' });
  }
});

// --- Query History ---

app.get('/api/history', async (_req: Request, res: Response) => {
  try {
    res.json({ history: await listQueryHistory(80) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load history.' });
  }
});

app.delete('/api/history', async (_req: Request, res: Response) => {
  try {
    await clearQueryHistory();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to clear history.' });
  }
});

// --- Frontend Dev Middleware / Static Production Serving ---

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SQL Query Generator server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
