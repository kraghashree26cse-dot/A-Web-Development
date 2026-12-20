import { GoogleGenAI } from '@google/genai';
import type {
  FewShotExample,
  GlossaryTerm,
  ProfilingRules,
  SchemaTable,
  SqlAnalysisResponse,
  SqlDialect,
} from '../shared/types.ts';

export const SQL_MODEL = 'gemini-helium';

let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

const DIALECT_RULES: Record<SqlDialect, string> = {
  sqlite:
    'Target dialect: SQLite 3. Use strftime() for dates, || for string concatenation, COALESCE(), LIMIT N, and standard ANSI joins. Do NOT use ILIKE, DATE_TRUNC, QUALIFY, or TOP.',
  postgresql:
    'Target dialect: PostgreSQL 16. Use DATE_TRUNC(), ILIKE for case-insensitive matching, ::type casts, COALESCE(), INTERVAL syntax, and LIMIT N.',
  mysql:
    'Target dialect: MySQL 8. Use DATE_FORMAT(), backticks only where needed, CONCAT(), IFNULL()/COALESCE(), and LIMIT N. Avoid ILIKE or QUALIFY.',
  snowflake:
    'Target dialect: Snowflake SQL. Use DATE_TRUNC(), IFF(), QUALIFY for window filters, ILIKE, COALESCE(), and LIMIT N.',
};

/**
 * Formats ONLY metadata (table names, column names, types, PK/FK, nullability, and
 * aggregate NULL % profiling) — NEVER sends raw table row values or PII to Gemini.
 */
export function buildSchemaContext(tables: SchemaTable[]): string {
  return tables
    .map((table) => {
      const cols = table.columns
        .map((c) => {
          const flags: string[] = [];
          if (c.isPrimaryKey) flags.push('PK');
          if (c.notNull) flags.push('NOT NULL');
          if (c.foreignKey) flags.push(`FK -> ${c.foreignKey.table}.${c.foreignKey.column}`);
          if (c.isPii) flags.push('PII');
          if (c.profile && c.profile.nullRatio > 0) {
            flags.push(`${Math.round(c.profile.nullRatio * 100)}% NULLs`);
          }
          const meta = flags.length ? ` [${flags.join(', ')}]` : '';
          return `  - ${c.name}: ${c.type}${meta}`;
        })
        .join('\n');
      const softDeleteNote = table.hasSoftDelete ? ' (supports soft-delete via deleted_at)' : '';
      return `Table: ${table.name} (~${table.rowCount} rows)${softDeleteNote}\nDescription: ${table.description}\nColumns:\n${cols}`;
    })
    .join('\n\n');
}

export function buildProfilingInstructions(rules: ProfilingRules): string[] {
  const active: string[] = [];
  if (rules.enforceCoalesceNulls) {
    active.push('Wrap nullable numeric/amount columns in COALESCE(..., 0) when aggregating or computing arithmetic.');
  }
  if (rules.enforceSoftDeleteFilter) {
    active.push('Exclude soft-deleted records by adding `deleted_at IS NULL` whenever a referenced table includes a `deleted_at` column.');
  }
  if (rules.enforceIsoDates) {
    active.push('Use ISO-8601 date formatting (YYYY-MM-DD or YYYY-MM) for date comparisons and grouping.');
  }
  if (rules.preferCanonicalTables) {
    active.push('Prefer canonical normalized tables (e.g., orders + order_items for product revenue, subscriptions for recurring revenue).');
  }
  if (rules.autoInjectLimit) {
    active.push(`Include a reasonable LIMIT (default ${rules.defaultLimit}) on non-aggregated row-level SELECT queries.`);
  }
  return active;
}

interface GeneratedSqlPayload {
  sql: string;
  explanation: string;
  optimizationTips: string[];
  assumptions: string[];
}

export async function generateSqlWithGemini(params: {
  prompt: string;
  dialect: SqlDialect;
  tables: SchemaTable[];
  glossary: GlossaryTerm[];
  examples: FewShotExample[];
  rules: ProfilingRules;
}): Promise<GeneratedSqlPayload> {
  const ai = getAiClient();
  const schemaText = buildSchemaContext(params.tables);
  const profilingLines = buildProfilingInstructions(params.rules);

  const glossaryText = params.glossary.length
    ? params.glossary
        .map((g) => `- ${g.term}: ${g.definition}\n  Canonical SQL pattern: ${g.sqlExpression}`)
        .join('\n')
    : 'No specific glossary terms matched.';

  const examplesText = params.examples.length
    ? params.examples
        .map((ex, i) => `Example ${i + 1}:\nQuestion: ${ex.question}\nSQL:\n${ex.sql}`)
        .join('\n\n')
    : 'No specific few-shot examples matched.';

  const systemInstruction = `You are a senior database engineer and analytics SQL compiler.
Convert the user's plain-English request into a single, accurate, read-only SQL query using ONLY the authorized schema metadata provided below.

STRICT RULES:
1. Return strictly a single read-only SELECT or WITH ... SELECT statement. NEVER generate DROP, DELETE, UPDATE, INSERT, ALTER, TRUNCATE, CREATE, PRAGMA, or multiple statements separated by semicolons.
2. NEVER invent tables or columns that are not present in the provided schema metadata.
3. ${DIALECT_RULES[params.dialect]}
4. Apply these data profiling rules:
${profilingLines.map((l) => `   - ${l}`).join('\n') || '   - Standard SQL best practices.'}
5. Use explicit column names rather than SELECT * whenever appropriate.
6. Provide a clear plain-English explanation, practical optimization tips (indexes, join keys, sargability), and any explicit assumptions made.
7. Output valid JSON matching the required schema.`;

  const userInput = `User Question:
${params.prompt}

Authorized Database Schema Metadata (schema only — zero raw rows included):
${schemaText}

Relevant Business Logic Glossary:
${glossaryText}

Verified Few-Shot Question-to-SQL Examples:
${examplesText}`;

  const interaction = await ai.interactions.create({
    model: SQL_MODEL,
    system_instruction: systemInstruction,
    input: userInput,
    store: false, // Zero data retention guarantee
    generation_config: {
      thinking_level: 'low',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          sql: { type: 'string', description: 'Single read-only SQL query with no markdown fences.' },
          explanation: { type: 'string', description: 'Plain-English explanation of what the query calculates.' },
          optimizationTips: {
            type: 'array',
            items: { type: 'string' },
            description: '2-3 concise performance or indexing tips tailored to this query.',
          },
          assumptions: {
            type: 'array',
            items: { type: 'string' },
            description: 'Brief notes on filters, NULL handling, or business definitions applied.',
          },
        },
        required: ['sql', 'explanation', 'optimizationTips', 'assumptions'],
      },
    },
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Empty response received from Gemini while generating SQL.');
  }
  const parsed = JSON.parse(text) as GeneratedSqlPayload;
  return {
    sql: parsed.sql.replace(/^```sql\s*/i, '').replace(/```$/i, '').trim(),
    explanation: parsed.explanation || '',
    optimizationTips: Array.isArray(parsed.optimizationTips) ? parsed.optimizationTips : [],
    assumptions: Array.isArray(parsed.assumptions) ? parsed.assumptions : [],
  };
}

export async function selfCorrectSqlWithGemini(params: {
  prompt: string;
  brokenSql: string;
  errorMessage: string;
  dialect: SqlDialect;
  tables: SchemaTable[];
  rules: ProfilingRules;
}): Promise<{ sql: string; reason: string; explanation: string }> {
  const ai = getAiClient();
  const schemaText = buildSchemaContext(params.tables);
  const profilingLines = buildProfilingInstructions(params.rules);

  const interaction = await ai.interactions.create({
    model: SQL_MODEL,
    system_instruction: `You are a SQL debugger and query validator. Fix the broken SQL query based strictly on the database error message and the authorized schema metadata.
Rules:
- Return strictly a single read-only SELECT or WITH ... SELECT statement.
- Use ONLY tables and columns from the schema metadata.
- ${DIALECT_RULES[params.dialect]}
- Active rules: ${profilingLines.join(' ')}`,
    input: `Original User Question: ${params.prompt}

Broken SQL:
${params.brokenSql}

Validation / EXPLAIN Error:
${params.errorMessage}

Authorized Schema Metadata:
${schemaText}`,
    store: false,
    generation_config: {
      thinking_level: 'low',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          sql: { type: 'string', description: 'Corrected single read-only SQL query with no markdown fences.' },
          reason: { type: 'string', description: 'Short one-sentence description of what was fixed.' },
          explanation: { type: 'string', description: 'Updated plain-English explanation of the query.' },
        },
        required: ['sql', 'reason', 'explanation'],
      },
    },
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Empty response received during SQL self-correction.');
  }
  const parsed = JSON.parse(text) as { sql: string; reason: string; explanation: string };
  return {
    sql: parsed.sql.replace(/^```sql\s*/i, '').replace(/```$/i, '').trim(),
    reason: parsed.reason || 'Corrected query syntax and column references.',
    explanation: parsed.explanation || '',
  };
}

export async function analyzeSqlWithGemini(params: {
  sql: string;
  dialect: SqlDialect;
  tables: SchemaTable[];
}): Promise<SqlAnalysisResponse> {
  const ai = getAiClient();
  const schemaText = buildSchemaContext(params.tables);

  const interaction = await ai.interactions.create({
    model: SQL_MODEL,
    system_instruction:
      'You are a senior database performance engineer. Explain the given SQL query in plain English and provide concrete indexing/optimization tips and risk notes (e.g., full table scan, nullable math, missing soft-delete filter). Never include raw data.',
    input: `Dialect: ${params.dialect}\n\nSQL:\n${params.sql}\n\nSchema Metadata:\n${schemaText}`,
    store: false,
    generation_config: {
      thinking_level: 'minimal',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          explanation: { type: 'string' },
          optimizationTips: { type: 'array', items: { type: 'string' } },
          riskNotes: { type: 'array', items: { type: 'string' } },
        },
        required: ['explanation', 'optimizationTips', 'riskNotes'],
      },
    },
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Empty response received while analyzing SQL.');
  }
  return JSON.parse(text) as SqlAnalysisResponse;
}
