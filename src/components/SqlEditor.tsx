import { useMemo, useRef, useState } from 'react';
import { Check, Copy, Play, ShieldCheck, Sparkles, Wand2 } from 'lucide-react';
import type { SqlDialect } from '../types';

interface SqlEditorProps {
  value: string;
  onChange: (next: string) => void;
  dialect: SqlDialect;
  onRun: () => void;
  onValidate: () => void;
  onFormat: () => void;
  onExplain: () => void;
  isRunning: boolean;
  isValidating: boolean;
  isExplaining: boolean;
  canExecute: boolean;
}

const SQL_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'OUTER', 'CROSS', 'ON',
  'AS', 'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'TRUE', 'FALSE', 'LIKE', 'ILIKE', 'BETWEEN',
  'GROUP', 'BY', 'HAVING', 'ORDER', 'ASC', 'DESC', 'LIMIT', 'OFFSET', 'FETCH', 'FIRST', 'NEXT',
  'ROWS', 'ONLY', 'DISTINCT', 'UNION', 'ALL', 'INTERSECT', 'EXCEPT', 'WITH', 'RECURSIVE',
  'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'CAST', 'OVER', 'PARTITION', 'QUALIFY', 'TOP',
  'EXISTS', 'INTERVAL', 'SUM', 'COUNT', 'AVG', 'MIN', 'MAX', 'COALESCE', 'NULLIF', 'ROUND',
  'IFNULL', 'IFF', 'STRFTIME', 'DATE_TRUNC', 'DATE_FORMAT', 'CONCAT', 'LOWER', 'UPPER',
  'INSERT', 'UPDATE', 'DELETE', 'DROP', 'ALTER', 'TRUNCATE', 'CREATE', 'PRAGMA',
]);

const DANGER_WORDS = new Set(['INSERT', 'UPDATE', 'DELETE', 'DROP', 'ALTER', 'TRUNCATE', 'CREATE', 'PRAGMA', 'ATTACH']);

interface HighlightToken {
  text: string;
  kind: 'keyword' | 'danger' | 'string' | 'number' | 'comment' | 'plain';
}

function tokenizeSql(code: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  let i = 0;
  const len = code.length;

  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];

    if (ch === '-' && next === '-') {
      let end = i + 2;
      while (end < len && code[end] !== '\n') end++;
      tokens.push({ text: code.slice(i, end), kind: 'comment' });
      i = end;
      continue;
    }

    if (ch === '/' && next === '*') {
      let end = i + 2;
      while (end < len && !(code[end] === '*' && code[end + 1] === '/')) end++;
      end = Math.min(len, end + 2);
      tokens.push({ text: code.slice(i, end), kind: 'comment' });
      i = end;
      continue;
    }

    if (ch === "'") {
      let end = i + 1;
      while (end < len) {
        if (code[end] === "'" && code[end + 1] === "'") {
          end += 2;
          continue;
        }
        if (code[end] === "'") {
          end++;
          break;
        }
        end++;
      }
      tokens.push({ text: code.slice(i, end), kind: 'string' });
      i = end;
      continue;
    }

    if (/[0-9]/.test(ch)) {
      let end = i + 1;
      while (end < len && /[0-9.]/.test(code[end])) end++;
      tokens.push({ text: code.slice(i, end), kind: 'number' });
      i = end;
      continue;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      let end = i + 1;
      while (end < len && /[a-zA-Z0-9_]/.test(code[end])) end++;
      const word = code.slice(i, end);
      const upper = word.toUpperCase();
      if (DANGER_WORDS.has(upper)) {
        tokens.push({ text: word, kind: 'danger' });
      } else if (SQL_KEYWORDS.has(upper)) {
        tokens.push({ text: word, kind: 'keyword' });
      } else {
        tokens.push({ text: word, kind: 'plain' });
      }
      i = end;
      continue;
    }

    tokens.push({ text: ch, kind: 'plain' });
    i++;
  }

  return tokens;
}

export function SqlEditor({
  value,
  onChange,
  dialect,
  onRun,
  onValidate,
  onFormat,
  onExplain,
  isRunning,
  isValidating,
  isExplaining,
  canExecute,
}: SqlEditorProps) {
  const [copied, setCopied] = useState(false);
  const preRef = useRef<HTMLPreElement>(null);

  const tokens = useMemo(() => tokenizeSql(value), [value]);
  const lineCount = useMemo(() => Math.max(6, value.split('\n').length), [value]);

  const handleCopy = async () => {
    if (!value.trim()) return;
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    if (preRef.current) {
      preRef.current.scrollTop = e.currentTarget.scrollTop;
      preRef.current.scrollLeft = e.currentTarget.scrollLeft;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      if (canExecute) onRun();
      else onValidate();
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <span className="font-semibold text-slate-900 dark:text-slate-100">SQL Editor</span>
          <span aria-hidden="true">·</span>
          <span className="uppercase font-mono">{dialect}</span>
          <span aria-hidden="true">·</span>
          <span>Read-only SELECT guard</span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onFormat}
            disabled={!value.trim()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md transition-colors disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Wand2 className="w-3.5 h-3.5" />
            Format
          </button>

          <button
            type="button"
            onClick={handleCopy}
            disabled={!value.trim()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md transition-colors disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>

          <button
            type="button"
            onClick={onExplain}
            disabled={!value.trim() || isExplaining}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md transition-colors disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {isExplaining ? 'Analyzing...' : 'Explain'}
          </button>

          <button
            type="button"
            onClick={onValidate}
            disabled={!value.trim() || isValidating}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md transition-colors disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {isValidating ? 'Checking...' : 'Validate'}
          </button>

          <button
            type="button"
            onClick={onRun}
            disabled={!value.trim() || isRunning || !canExecute}
            title={
              canExecute
                ? 'Execute read-only query (Ctrl/Cmd + Enter)'
                : 'Live execution is enabled on SQLite dialect'
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-md transition-colors disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {isRunning ? 'Running...' : 'Run Query'}
          </button>
        </div>
      </div>

      <div className="relative flex min-h-[200px] max-h-[360px] font-mono text-[13px] leading-6">
        <div
          aria-hidden="true"
          className="select-none py-3.5 px-3 text-right text-slate-400 dark:text-slate-600 bg-slate-50/60 dark:bg-slate-950/40 border-r border-slate-200 dark:border-slate-800 tabular-nums shrink-0 overflow-hidden"
        >
          {Array.from({ length: lineCount }, (_, idx) => (
            <div key={idx}>{idx + 1}</div>
          ))}
        </div>

        <div className="relative flex-1 overflow-hidden">
          <pre
            ref={preRef}
            aria-hidden="true"
            className="pointer-events-none m-0 p-3.5 overflow-auto whitespace-pre font-mono text-[13px] leading-6 text-slate-800 dark:text-slate-100 h-full"
          >
            {tokens.map((tok, i) => {
              if (tok.kind === 'keyword') {
                return (
                  <span key={i} className="text-blue-700 dark:text-blue-400 font-medium">
                    {tok.text}
                  </span>
                );
              }
              if (tok.kind === 'danger') {
                return (
                  <span key={i} className="text-red-600 dark:text-red-400 font-semibold underline decoration-red-400">
                    {tok.text}
                  </span>
                );
              }
              if (tok.kind === 'string') {
                return (
                  <span key={i} className="text-emerald-700 dark:text-emerald-400">
                    {tok.text}
                  </span>
                );
              }
              if (tok.kind === 'number') {
                return (
                  <span key={i} className="text-amber-700 dark:text-amber-400">
                    {tok.text}
                  </span>
                );
              }
              if (tok.kind === 'comment') {
                return (
                  <span key={i} className="text-slate-400 dark:text-slate-500 italic">
                    {tok.text}
                  </span>
                );
              }
              return <span key={i}>{tok.text}</span>;
            })}
            {value.endsWith('\n') ? ' ' : ''}
          </pre>

          <textarea
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onScroll={handleScroll}
            onKeyDown={handleKeyDown}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            aria-label="SQL Query Editor"
            placeholder="Write or generate a read-only SELECT query..."
            className="absolute inset-0 w-full h-full m-0 p-3.5 bg-transparent text-transparent caret-slate-900 dark:caret-white resize-none focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 whitespace-pre overflow-auto font-mono text-[13px] leading-6 selection:bg-blue-200/60 dark:selection:bg-blue-700/50"
          />
        </div>
      </div>
    </div>
  );
}
