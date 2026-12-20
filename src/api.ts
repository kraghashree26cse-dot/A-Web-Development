import type {
  ExecutionResult,
  FewShotExample,
  GenerateSqlResponse,
  GlossaryTerm,
  ProfilingRules,
  QueryHistoryEntry,
  RoleDefinition,
  SchemaMetadataResponse,
  SqlAnalysisResponse,
  SqlDialect,
  UserRole,
  ValidationResult,
} from './types';

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`;
    const err = new Error(message) as Error & { validation?: ValidationResult };
    if (data?.validation) err.validation = data.validation;
    throw err;
  }
  return data as T;
}

export function fetchSchema(role: UserRole, dialect: SqlDialect): Promise<SchemaMetadataResponse> {
  return requestJson(`/api/schema?role=${encodeURIComponent(role)}&dialect=${encodeURIComponent(dialect)}`);
}

export function importCustomSchema(ddl: string): Promise<{ ok: boolean; tablesCreated: string[] }> {
  return requestJson('/api/schema/import', {
    method: 'POST',
    body: JSON.stringify({ ddl }),
  });
}

export function resetSchema(): Promise<{ ok: boolean }> {
  return requestJson('/api/schema/reset', { method: 'POST' });
}

export function generateSql(payload: {
  prompt: string;
  dialect: SqlDialect;
  role: UserRole;
  autoExecute: boolean;
}): Promise<GenerateSqlResponse> {
  return requestJson('/api/generate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function validateSql(payload: {
  sql: string;
  dialect: SqlDialect;
  role: UserRole;
}): Promise<ValidationResult> {
  return requestJson('/api/validate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function executeSql(payload: {
  sql: string;
  dialect: SqlDialect;
  role: UserRole;
  prompt?: string;
}): Promise<ExecutionResult> {
  return requestJson('/api/execute', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function formatSqlApi(sql: string, dialect: SqlDialect): Promise<{ sql: string }> {
  return requestJson('/api/format', {
    method: 'POST',
    body: JSON.stringify({ sql, dialect }),
  });
}

export function explainSqlApi(payload: {
  sql: string;
  dialect: SqlDialect;
  role: UserRole;
}): Promise<SqlAnalysisResponse> {
  return requestJson('/api/explain', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchGlossary(): Promise<{ terms: GlossaryTerm[] }> {
  return requestJson('/api/glossary');
}

export function saveGlossaryTerm(term: {
  id?: number;
  term: string;
  category: string;
  definition: string;
  sqlExpression: string;
  relatedTables: string[];
}): Promise<{ terms: GlossaryTerm[] }> {
  return requestJson('/api/glossary', {
    method: 'POST',
    body: JSON.stringify(term),
  });
}

export function removeGlossaryTerm(id: number): Promise<{ terms: GlossaryTerm[] }> {
  return requestJson(`/api/glossary/${id}`, { method: 'DELETE' });
}

export function fetchExamples(): Promise<{ examples: FewShotExample[] }> {
  return requestJson('/api/examples');
}

export function saveExample(example: {
  question: string;
  sql: string;
  dialect: SqlDialect;
  tablesUsed?: string[];
  notes: string;
}): Promise<{ examples: FewShotExample[] }> {
  return requestJson('/api/examples', {
    method: 'POST',
    body: JSON.stringify(example),
  });
}

export function removeExample(id: number): Promise<{ examples: FewShotExample[] }> {
  return requestJson(`/api/examples/${id}`, { method: 'DELETE' });
}

export function fetchSettings(): Promise<{ rules: ProfilingRules; roles: RoleDefinition[] }> {
  return requestJson('/api/settings');
}

export function updateSettings(rules: ProfilingRules): Promise<{ rules: ProfilingRules }> {
  return requestJson('/api/settings', {
    method: 'PUT',
    body: JSON.stringify(rules),
  });
}

export function fetchHistory(): Promise<{ history: QueryHistoryEntry[] }> {
  return requestJson('/api/history');
}

export function clearHistoryApi(): Promise<{ ok: boolean }> {
  return requestJson('/api/history', { method: 'DELETE' });
}
