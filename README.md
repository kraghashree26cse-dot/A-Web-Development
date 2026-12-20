# SQL Query Generator

A full-stack natural language to SQL web application built with React, TypeScript, Express, Tailwind CSS, SQLite (`sql.js`), and the Gemini API. It translates plain-English questions into validated, dialect-specific, read-only SQL queries grounded in live database schema metadata, a semantic business glossary, and verified few-shot example pairs.

## Features

### Core Functionality
- **Natural Language to SQL Translation**: Convert plain-English prompts into SQL queries via server-side Gemini Interactions API calls (`store: false`).
- **Live Schema & Metadata Ingestion**: Inspect table names, column names, types, primary keys, foreign-key relationships, soft-delete columns, and aggregate NULL percentages directly from SQLite (`sqlite_master`, `PRAGMA table_info`, `PRAGMA foreign_key_list`). Includes a pre-seeded SaaS & Commerce database plus custom DDL schema import.
- **Multi-Dialect Support**: Generate syntax tailored for **SQLite** (live executable), **PostgreSQL**, **MySQL**, and **Snowflake**.
- **Validation & Self-Correction Loop**: Validates SQL syntax, blocks unsafe statements, runs dry-run checks via `EXPLAIN QUERY PLAN`, and automatically feeds database errors back to the model (up to 2 passes) to repair broken queries.
- **Execution, Formatting & Explanations**: Execute read-only queries against the embedded SQLite engine, sort/filter tabular results, export CSV, inspect execution plans, format SQL via `sql-formatter`, and generate plain-English explanations and optimization tips.

### Semantic Context
- **Business Logic Glossary**: Manage canonical company metric definitions (e.g., *Net Revenue*, *Active Customer*, *MRR*, *Churn Rate*, *Gross Margin*) with SQL expressions retrieved dynamically per prompt.
- **Data Profiling Rules**: Toggle automatic `COALESCE` NULL handling, soft-delete filtering (`deleted_at IS NULL`), ISO-8601 date formatting, and canonical table preferences.
- **Few-Shot Example Store**: Curate verified question-to-SQL pairs used via local keyword/stem retrieval to guide complex multi-table joins.

### Security & Governance
- **Strict Read-Only Enforcement**: Lexical guard strips comments and string literals, rejects multi-statement queries, and blocks `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `TRUNCATE`, `CREATE`, `ATTACH`, `PRAGMA`, and internal catalog queries.
- **Automatic Row Limits & Timeouts**: Injects `LIMIT` clauses when absent and enforces configurable query execution timeouts.
- **Data Privacy & Zero Retention**: Never transmits raw table row data or PII to external LLM providers—only sanitized schema metadata and aggregate profiling ratios—and sets `store: false` on every Gemini call. Includes a **Prompt Privacy** inspector tab.
- **Role-Based Access Control (RBAC)**: Switch between `Admin`, `Data Analyst`, `Finance`, and `Support Lead` roles to scope schema visibility, block unauthorized table queries server-side, and mask PII columns (`email`, `phone`, `salary`).

## Project Structure

```
/
├── server.ts                  # Express API server + Vite dev middleware
├── server/
│   ├── db.ts                  # sql.js SQLite engine, seeding, schema introspection, metadata CRUD
│   ├── gemini.ts              # Server-side @google/genai client (store: false)
│   ├── rag.ts                 # Retrieval for glossary terms, few-shot examples, and tables
│   └── sqlGuard.ts            # Read-only validator, RBAC table extractor, LIMIT injector, formatter
├── shared/
│   └── types.ts               # Shared TypeScript interfaces
├── src/
│   ├── App.tsx                # Main application shell & Studio view
│   ├── api.ts                 # Typed frontend API client
│   ├── index.css              # Tailwind CSS v4 styles & dark mode configuration
│   └── components/
│       ├── SchemaSidebar.tsx  # Live schema explorer & custom DDL importer
│       ├── SqlEditor.tsx      # Syntax-highlighted SQL editor
│       ├── ResultsPanel.tsx   # Results table, CSV export, EXPLAIN plan, insights, privacy snapshot
│       ├── GlossaryView.tsx   # Business logic glossary CRUD
│       ├── ExamplesView.tsx   # Verified few-shot examples manager
│       ├── GovernanceView.tsx # RBAC matrix, profiling rules, read-only guard tester
│       └── HistoryView.tsx    # Query audit log
└── .env.example               # Environment variable placeholders
```

## Local Setup

### Prerequisites
- Node.js 20+
- npm 10+
- A Gemini API key

### Installation

```bash
npm install
cp .env.example .env
```

Set `GEMINI_API_KEY` in `.env` (never commit `.env` to Git):

```env
GEMINI_API_KEY=your_gemini_api_key_here
APP_URL=http://localhost:3000
PORT=3000
DEFAULT_QUERY_LIMIT=100
DEFAULT_QUERY_TIMEOUT_MS=5000
```

### Run Locally

```bash
npm run dev
```

Open `http://localhost:3000` in your browser.

### Build & Type Check

```bash
npm run lint
npm run build
```

## License

Apache-2.0
