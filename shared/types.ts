export type SqlDialect = 'sqlite' | 'postgresql' | 'mysql' | 'snowflake';

export type UserRole = 'admin' | 'analyst' | 'finance' | 'support';

export interface RoleDefinition {
  id: UserRole;
  label: string;
  description: string;
  allowedTables: string[];
  maskPii: boolean;
}

export interface ColumnProfile {
  nullCount: number;
  distinctCount: number;
  totalRows: number;
  nullRatio: number;
}

export interface SchemaColumn {
  name: string;
  type: string;
  notNull: boolean;
  defaultValue: string | null;
  isPrimaryKey: boolean;
  isPii: boolean;
  foreignKey?: {
    table: string;
    column: string;
  };
  profile?: ColumnProfile;
}

export interface SchemaTable {
  name: string;
  rowCount: number;
  description: string;
  hasSoftDelete: boolean;
  columns: SchemaColumn[];
  foreignKeys: Array<{
    fromColumn: string;
    toTable: string;
    toColumn: string;
  }>;
  authorized: boolean;
}

export interface SchemaMetadataResponse {
  dialect: SqlDialect;
  activeRole: UserRole;
  tables: SchemaTable[];
  allRoles: RoleDefinition[];
  totalTables: number;
  authorizedTables: number;
  isCustomSchema: boolean;
}

export interface GlossaryTerm {
  id: number;
  term: string;
  category: string;
  definition: string;
  sqlExpression: string;
  relatedTables: string[];
  updatedAt: string;
}

export interface FewShotExample {
  id: number;
  question: string;
  sql: string;
  dialect: SqlDialect;
  tablesUsed: string[];
  notes: string;
  createdAt: string;
}

export interface ProfilingRules {
  enforceCoalesceNulls: boolean;
  enforceSoftDeleteFilter: boolean;
  enforceIsoDates: boolean;
  preferCanonicalTables: boolean;
  autoInjectLimit: boolean;
  defaultLimit: number;
  timeoutMs: number;
}

export interface ExplainStep {
  id: number;
  parent: number;
  notused: number;
  detail: string;
}

export interface ValidationIssue {
  code: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
}

export interface ValidationResult {
  isValid: boolean;
  isReadOnly: boolean;
  statementType: string;
  referencedTables: string[];
  unauthorizedTables: string[];
  limitInjected: boolean;
  appliedLimit: number | null;
  sanitizedSql: string;
  issues: ValidationIssue[];
  explainPlan: ExplainStep[];
}

export interface CorrectionAttempt {
  attempt: number;
  originalSql: string;
  error: string;
  correctedSql: string;
  reason: string;
}

export interface PromptPayloadPreview {
  model: string;
  store: false;
  rawRowDataIncluded: false;
  selectedTables: string[];
  retrievedGlossaryTerms: string[];
  retrievedFewShotQuestions: string[];
  schemaPromptSnippet: string;
  profilingRulesApplied: string[];
}

export interface GenerateSqlResponse {
  sql: string;
  rawGeneratedSql: string;
  dialect: SqlDialect;
  explanation: string;
  optimizationTips: string[];
  assumptions: string[];
  validation: ValidationResult;
  corrections: CorrectionAttempt[];
  promptPreview: PromptPayloadPreview;
  executed: boolean;
  execution?: ExecutionResult;
}

export interface ExecutionResult {
  sql: string;
  columns: string[];
  rows: Array<Array<string | number | boolean | null>>;
  rowCount: number;
  truncated: boolean;
  limitApplied: number | null;
  durationMs: number;
  maskedColumns: string[];
  explainPlan: ExplainStep[];
  validation: ValidationResult;
}

export interface QueryHistoryEntry {
  id: number;
  prompt: string;
  sql: string;
  dialect: SqlDialect;
  role: UserRole;
  status: 'success' | 'blocked' | 'error' | 'generated';
  rowCount: number | null;
  durationMs: number | null;
  selfCorrected: boolean;
  errorMessage: string | null;
  createdAt: string;
}

export interface SqlAnalysisResponse {
  explanation: string;
  optimizationTips: string[];
  riskNotes: string[];
}
