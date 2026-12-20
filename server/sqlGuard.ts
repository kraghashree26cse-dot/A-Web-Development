import { format as formatSql } from 'sql-formatter';
import type { SqlDialect, ValidationIssue, ValidationResult } from '../shared/types.ts';

const FORBIDDEN_KEYWORDS = [
  'INSERT',
  'UPDATE',
  'DELETE',
  'DROP',
  'ALTER',
  'TRUNCATE',
  'CREATE',
  'REPLACE',
  'ATTACH',
  'DETACH',
  'PRAGMA',
  'VACUUM',
  'REINDEX',
  'GRANT',
  'REVOKE',
  'MERGE',
  'CALL',
  'EXEC',
  'EXECUTE',
  'COPY',
  'LOAD',
  'ANALYZE',
];

const DIALECT_FORMAT_MAP: Record<SqlDialect, 'sqlite' | 'postgresql' | 'mysql' | 'snowflake'> = {
  sqlite: 'sqlite',
  postgresql: 'postgresql',
  mysql: 'mysql',
  snowflake: 'snowflake',
};

/**
 * Strips SQL comments and string literals so keyword/table inspection cannot be
 * bypassed via comments or confused by literal text.
 */
export function stripCommentsAndLiterals(sql: string): string {
  let out = '';
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];

    // Single-line comment --
    if (ch === '-' && next === '-') {
      i += 2;
      while (i < len && sql[i] !== '\n') i++;
      out += ' ';
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      out += ' ';
      continue;
    }

    // Single-quoted string literal
    if (ch === "'") {
      i++;
      while (i < len) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          i++;
          break;
        }
        i++;
      }
      out += " '' ";
      continue;
    }

    // Double-quoted identifier — keep contents so table names can be parsed
    if (ch === '"') {
      i++;
      let ident = '';
      while (i < len) {
        if (sql[i] === '"' && sql[i + 1] === '"') {
          ident += '"';
          i += 2;
          continue;
        }
        if (sql[i] === '"') {
          i++;
          break;
        }
        ident += sql[i];
        i++;
      }
      out += ` ${ident} `;
      continue;
    }

    // Backtick-quoted identifier (MySQL)
    if (ch === '`') {
      i++;
      let ident = '';
      while (i < len && sql[i] !== '`') {
        ident += sql[i];
        i++;
      }
      i++;
      out += ` ${ident} `;
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

/**
 * Splits a SQL string on top-level semicolons outside strings/comments to detect
 * multi-statement smuggling.
 */
function countStatements(sql: string): number {
  const cleaned = stripCommentsAndLiterals(sql).trim();
  if (!cleaned) return 0;
  const parts = cleaned
    .split(';')
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  return parts.length;
}

/**
 * Extracts CTE aliases declared in WITH clauses so they are not treated as
 * unauthorized physical database tables.
 */
function extractCteNames(cleanedSql: string): Set<string> {
  const ctes = new Set<string>();
  const cteStartRegex = /\bWITH\s+(?:RECURSIVE\s+)?/i;
  if (!cteStartRegex.test(cleanedSql)) return ctes;

  const cteDefRegex = /(?:WITH\s+(?:RECURSIVE\s+)?|,)\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*(?:\([^)]*\))?\s+AS\s*\(/gi;
  let match: RegExpExecArray | null;
  while ((match = cteDefRegex.exec(cleanedSql)) !== null) {
    ctes.add(match[1].toLowerCase());
  }
  return ctes;
}

/**
 * Extracts table names referenced after FROM or JOIN clauses, excluding CTE names
 * and subqueries.
 */
export function extractReferencedTables(sql: string): string[] {
  const cleaned = stripCommentsAndLiterals(sql);
  const cteNames = extractCteNames(cleaned);
  const tables = new Set<string>();

  const fromJoinRegex = /\b(?:FROM|JOIN)\s+([a-zA-Z_][a-zA-Z0-9_.]*)/gi;
  let match: RegExpExecArray | null;
  while ((match = fromJoinRegex.exec(cleaned)) !== null) {
    const raw = match[1].trim();
    const upper = raw.toUpperCase();
    // Skip SQL keywords that appear after FROM/JOIN in edge constructs
    if (['SELECT', 'LATERAL', 'UNNEST', 'VALUES', 'DUAL'].includes(upper)) {
      continue;
    }
    const baseName = raw.includes('.') ? raw.split('.').pop()! : raw;
    if (!cteNames.has(baseName.toLowerCase())) {
      tables.add(baseName.toLowerCase());
    }
  }

  return Array.from(tables);
}

/**
 * Checks whether the outer SQL statement already includes a LIMIT / FETCH FIRST / TOP clause.
 */
function hasRowLimit(cleanedSql: string, dialect: SqlDialect): boolean {
  // Remove balanced parentheses contents to inspect top-level clause
  let depth = 0;
  let topLevel = '';
  for (const ch of cleanedSql) {
    if (ch === '(') {
      depth++;
      topLevel += ' ';
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
      topLevel += ' ';
    } else if (depth === 0) {
      topLevel += ch;
    }
  }

  if (/\bLIMIT\s+\d+/i.test(topLevel)) return true;
  if (/\bFETCH\s+(?:FIRST|NEXT)\s+\d+\s+ROWS?\s+ONLY/i.test(topLevel)) return true;
  if (dialect === 'snowflake' && /\bSELECT\s+(?:DISTINCT\s+)?TOP\s+\d+/i.test(topLevel)) return true;
  return false;
}

/**
 * Validates balanced parentheses and single quotes before execution.
 */
function checkBalancedSyntax(sql: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  let parenDepth = 0;
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (!inSingle && !inDouble && ch === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n') i++;
      continue;
    }
    if (!inSingle && !inDouble && ch === '/' && next === '*') {
      i += 2;
      let closed = false;
      while (i < sql.length) {
        if (sql[i] === '*' && sql[i + 1] === '/') {
          i++;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        issues.push({
          code: 'UNCLOSED_COMMENT',
          severity: 'error',
          message: 'Unclosed block comment (/* ... */) detected.',
        });
      }
      continue;
    }

    if (!inDouble && ch === "'") {
      if (inSingle && next === "'") {
        i++;
        continue;
      }
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle && ch === '"') {
      if (inDouble && next === '"') {
        i++;
        continue;
      }
      inDouble = !inDouble;
      continue;
    }

    if (!inSingle && !inDouble) {
      if (ch === '(') parenDepth++;
      else if (ch === ')') {
        parenDepth--;
        if (parenDepth < 0) {
          issues.push({
            code: 'UNBALANCED_PARENS',
            severity: 'error',
            message: 'Unexpected closing parenthesis ")".',
          });
          return issues;
        }
      }
    }
  }

  if (inSingle) {
    issues.push({
      code: 'UNCLOSED_STRING',
      severity: 'error',
      message: "Unclosed single-quoted string literal.",
    });
  }
  if (inDouble) {
    issues.push({
      code: 'UNCLOSED_IDENT',
      severity: 'error',
      message: 'Unclosed double-quoted identifier.',
    });
  }
  if (parenDepth > 0) {
    issues.push({
      code: 'UNBALANCED_PARENS',
      severity: 'error',
      message: `Unclosed parenthesis: ${parenDepth} "(" missing matching ")".`,
    });
  }
  return issues;
}

export function validateSqlSafety(options: {
  sql: string;
  dialect: SqlDialect;
  allowedTables: string[];
  allTables: string[];
  autoInjectLimit: boolean;
  defaultLimit: number;
}): ValidationResult {
  const { sql, dialect, allowedTables, allTables, autoInjectLimit, defaultLimit } = options;
  const issues: ValidationIssue[] = [];
  const trimmed = sql.trim();

  if (!trimmed) {
    return {
      isValid: false,
      isReadOnly: false,
      statementType: 'EMPTY',
      referencedTables: [],
      unauthorizedTables: [],
      limitInjected: false,
      appliedLimit: null,
      sanitizedSql: '',
      issues: [{ code: 'EMPTY_SQL', severity: 'error', message: 'SQL query is empty.' }],
      explainPlan: [],
    };
  }

  // Strip trailing single semicolon for clean analysis & LIMIT injection
  const withoutTrailingSemicolon = trimmed.replace(/;\s*$/, '').trim();
  const stmtCount = countStatements(trimmed);
  if (stmtCount > 1) {
    issues.push({
      code: 'MULTI_STATEMENT',
      severity: 'error',
      message: `Multi-statement SQL blocked (${stmtCount} statements detected). Only a single SELECT statement is permitted.`,
    });
  }

  const cleaned = stripCommentsAndLiterals(withoutTrailingSemicolon).trim();
  const firstWordMatch = cleaned.match(/^([a-zA-Z_]+)/);
  const statementType = firstWordMatch ? firstWordMatch[1].toUpperCase() : 'UNKNOWN';

  // Read-only enforcement: only SELECT or WITH (CTEs) allowed
  let isReadOnly = statementType === 'SELECT' || statementType === 'WITH';
  if (!isReadOnly) {
    issues.push({
      code: 'READ_ONLY_VIOLATION',
      severity: 'error',
      message: `Blocked ${statementType} statement. Strictly read-only SELECT queries are permitted.`,
    });
  }

  // Deep scan for forbidden keywords anywhere outside strings/comments
  for (const kw of FORBIDDEN_KEYWORDS) {
    const kwRegex = new RegExp(`\\b${kw}\\b`, 'i');
    if (kwRegex.test(cleaned)) {
      isReadOnly = false;
      issues.push({
        code: `FORBIDDEN_KEYWORD_${kw}`,
        severity: 'error',
        message: `Forbidden keyword "${kw}" detected. Mutating and administrative SQL commands are blocked.`,
      });
    }
  }

  // Block sqlite_master / sqlite_schema enumeration leaks unless harmless? Better keep strict!
  if (/\bsqlite_(master|schema|temp_master)\b/i.test(cleaned)) {
    issues.push({
      code: 'INTERNAL_CATALOG_ACCESS',
      severity: 'error',
      message: 'Direct access to internal system catalogs is blocked. Use the Schema Explorer instead.',
    });
  }

  // Block internal app metadata tables
  if (/\b_app_/i.test(cleaned)) {
    issues.push({
      code: 'INTERNAL_TABLE_ACCESS',
      severity: 'error',
      message: 'Access to internal workspace tables is blocked.',
    });
  }

  // Balanced quotes & parentheses check
  issues.push(...checkBalancedSyntax(withoutTrailingSemicolon));

  // Table authorization (RBAC) check
  const referencedTables = extractReferencedTables(withoutTrailingSemicolon);
  const allowedSet = new Set(allowedTables.map((t) => t.toLowerCase()));
  const knownSet = new Set(allTables.map((t) => t.toLowerCase()));

  const unauthorizedTables = referencedTables.filter(
    (tbl) => knownSet.has(tbl) && !allowedSet.has(tbl),
  );
  if (unauthorizedTables.length > 0) {
    issues.push({
      code: 'RBAC_DENIED',
      severity: 'error',
      message: `Access denied for current role on table(s): ${unauthorizedTables.join(', ')}.`,
    });
  }

  const unknownTables = referencedTables.filter((tbl) => !knownSet.has(tbl));
  if (unknownTables.length > 0) {
    issues.push({
      code: 'UNKNOWN_TABLE',
      severity: dialect === 'sqlite' ? 'error' : 'warning',
      message: `Table(s) not found in active schema: ${unknownTables.join(', ')}.`,
    });
  }

  // Automatic LIMIT injection for SELECT safety
  let sanitizedSql = withoutTrailingSemicolon;
  let limitInjected = false;
  let appliedLimit: number | null = null;
  const safeLimit = Math.min(Math.max(1, Math.floor(defaultLimit || 100)), 1000);

  if (isReadOnly && stmtCount === 1 && !hasRowLimit(cleaned, dialect)) {
    if (autoInjectLimit) {
      sanitizedSql = `${withoutTrailingSemicolon}\nLIMIT ${safeLimit}`;
      limitInjected = true;
      appliedLimit = safeLimit;
      issues.push({
        code: 'LIMIT_INJECTED',
        severity: 'info',
        message: `Automatic safety limit (LIMIT ${safeLimit}) injected to prevent unbounded scans.`,
      });
    } else {
      issues.push({
        code: 'NO_LIMIT_WARNING',
        severity: 'warning',
        message: 'Query has no explicit LIMIT clause. Consider adding one for production safety.',
      });
    }
  } else if (hasRowLimit(cleaned, dialect)) {
    const m = cleaned.match(/\bLIMIT\s+(\d+)/i);
    if (m) appliedLimit = parseInt(m[1], 10);
  }

  // Warn on SELECT *
  if (/\bSELECT\s+\*/i.test(cleaned)) {
    issues.push({
      code: 'SELECT_STAR_HINT',
      severity: 'info',
      message: 'Tip: Prefer explicit column names over SELECT * to avoid reading unnecessary data.',
    });
  }

  const hasError = issues.some((issue) => issue.severity === 'error');

  return {
    isValid: !hasError && isReadOnly,
    isReadOnly,
    statementType,
    referencedTables,
    unauthorizedTables,
    limitInjected,
    appliedLimit,
    sanitizedSql,
    issues,
    explainPlan: [],
  };
}

export function formatSqlQuery(sql: string, dialect: SqlDialect): string {
  try {
    return formatSql(sql, {
      language: DIALECT_FORMAT_MAP[dialect] ?? 'sqlite',
      tabWidth: 2,
      keywordCase: 'upper',
      linesBetweenQueries: 1,
    });
  } catch {
    return sql.trim();
  }
}
