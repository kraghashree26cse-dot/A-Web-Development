import type { FewShotExample, GlossaryTerm, SchemaTable } from '../shared/types.ts';

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'for', 'on', 'with', 'by', 'at', 'from',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did',
  'show', 'me', 'get', 'list', 'find', 'give', 'all', 'what', 'which', 'how', 'many', 'who',
  'where', 'when', 'that', 'this', 'those', 'these', 'my', 'our', 'their', 'per', 'each',
  'please', 'can', 'you', 'would', 'should', 'could', 'sql', 'query', 'data', 'table', 'rows',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

function similarityScore(queryTokens: Set<string>, docTokens: string[]): number {
  if (queryTokens.size === 0 || docTokens.length === 0) return 0;
  let score = 0;
  const seen = new Set<string>();
  for (const token of docTokens) {
    if (queryTokens.has(token)) {
      score += seen.has(token) ? 0.35 : 1.5;
      seen.add(token);
      continue;
    }
    // Partial prefix/stem match (e.g. "customer" <-> "customers", "order" <-> "orders")
    for (const q of queryTokens) {
      if (q.length >= 4 && token.length >= 4 && (q.startsWith(token) || token.startsWith(q))) {
        score += 0.9;
        break;
      }
    }
  }
  return score;
}

export function retrieveRelevantGlossary(
  prompt: string,
  terms: GlossaryTerm[],
  topK = 5,
): GlossaryTerm[] {
  const queryTokens = new Set(tokenize(prompt));
  const scored = terms
    .map((term) => {
      const docText = `${term.term} ${term.term} ${term.category} ${term.definition} ${term.relatedTables.join(' ')}`;
      return {
        term,
        score: similarityScore(queryTokens, tokenize(docText)),
      };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, topK).map((s) => s.term);
}

export function retrieveRelevantExamples(
  prompt: string,
  examples: FewShotExample[],
  allowedTables: Set<string>,
  topK = 3,
): FewShotExample[] {
  const queryTokens = new Set(tokenize(prompt));
  const authorizedExamples = examples.filter((ex) =>
    ex.tablesUsed.every((t) => allowedTables.has(t.toLowerCase())),
  );

  const scored = authorizedExamples
    .map((example) => {
      const docText = `${example.question} ${example.question} ${example.notes} ${example.tablesUsed.join(' ')}`;
      return {
        example,
        score: similarityScore(queryTokens, tokenize(docText)),
      };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  // If no strong keyword match, fall back to top 2 authorized examples for style consistency
  if (scored.length === 0) {
    return authorizedExamples.slice(0, Math.min(2, topK));
  }

  return scored.slice(0, topK).map((s) => s.example);
}

/**
 * Selects relevant authorized tables (for large schemas) while keeping foreign-key
 * neighbors connected so multi-table joins stay intact.
 */
export function selectRelevantTables(
  prompt: string,
  authorizedTables: SchemaTable[],
  maxTables = 12,
): SchemaTable[] {
  if (authorizedTables.length <= maxTables) {
    return authorizedTables;
  }

  const queryTokens = new Set(tokenize(prompt));
  const tableMap = new Map(authorizedTables.map((t) => [t.name.toLowerCase(), t]));

  const scored = authorizedTables
    .map((table) => {
      const docText = `${table.name} ${table.name} ${table.description} ${table.columns.map((c) => c.name).join(' ')}`;
      return {
        table,
        score: similarityScore(queryTokens, tokenize(docText)),
      };
    })
    .sort((a, b) => b.score - a.score);

  const selected = new Set<string>();
  for (const item of scored.slice(0, Math.ceil(maxTables * 0.7))) {
    selected.add(item.table.name.toLowerCase());
  }

  // Pull in 1-hop FK neighbors so joins work seamlessly
  for (const name of Array.from(selected)) {
    const tbl = tableMap.get(name);
    if (!tbl) continue;
    for (const fk of tbl.foreignKeys) {
      if (selected.size < maxTables && tableMap.has(fk.toTable.toLowerCase())) {
        selected.add(fk.toTable.toLowerCase());
      }
    }
  }

  return authorizedTables.filter((t) => selected.has(t.name.toLowerCase()));
}
