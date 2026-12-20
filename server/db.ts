import initSqlJs, { type Database } from 'sql.js';
import type {
  ExplainStep,
  FewShotExample,
  GlossaryTerm,
  ProfilingRules,
  QueryHistoryEntry,
  RoleDefinition,
  SchemaColumn,
  SchemaTable,
  SqlDialect,
  UserRole,
} from '../shared/types.ts';

export const ROLES: RoleDefinition[] = [
  {
    id: 'admin',
    label: 'Admin',
    description: 'Full access to all schema tables including HR/salary and customer PII.',
    allowedTables: [
      'departments',
      'employees',
      'customers',
      'products',
      'orders',
      'order_items',
      'subscriptions',
      'invoices',
      'support_tickets',
    ],
    maskPii: false,
  },
  {
    id: 'analyst',
    label: 'Data Analyst',
    description: 'Product, order, subscription, customer (PII masked), and support analytics. No HR/salary access.',
    allowedTables: [
      'customers',
      'products',
      'orders',
      'order_items',
      'subscriptions',
      'support_tickets',
    ],
    maskPii: true,
  },
  {
    id: 'finance',
    label: 'Finance',
    description: 'Revenue, orders, line items, subscriptions, products, and invoices. No HR or support tickets.',
    allowedTables: [
      'orders',
      'order_items',
      'products',
      'subscriptions',
      'invoices',
    ],
    maskPii: true,
  },
  {
    id: 'support',
    label: 'Support Lead',
    description: 'Support tickets, orders, and customer records (PII masked). No financial invoices or HR tables.',
    allowedTables: ['support_tickets', 'customers', 'orders'],
    maskPii: true,
  },
];

const TABLE_DESCRIPTIONS: Record<string, string> = {
  departments: 'Internal company departments and annual budgets.',
  employees: 'Staff directory, titles, reporting managers, and compensation (restricted to Admin).',
  customers: 'Canonical customer accounts with segment, geography, signup date, and soft-delete status.',
  products: 'Product catalog with SKU, category, unit price, unit cost, and inventory count.',
  orders: 'Transactional customer orders with subtotal, nullable discount, tax, total, and soft-delete timestamp.',
  order_items: 'Normalized line items linking orders to purchased products and quantities.',
  subscriptions: 'Recurring SaaS plans with monthly recurring revenue (MRR), status, and churn timestamps.',
  invoices: 'Billing invoices tracking amount due, amount paid, and payment lifecycle.',
  support_tickets: 'Customer support cases with priority, category, resolution time, and nullable CSAT score.',
};

const PII_COLUMN_PATTERNS = [/^email$/i, /^phone$/i, /^salary$/i, /ssn/i, /card/i, /password/i];

function isPiiColumn(colName: string): boolean {
  return PII_COLUMN_PATTERNS.some((rx) => rx.test(colName));
}

export function getRoleDefinition(role: UserRole): RoleDefinition {
  return ROLES.find((r) => r.id === role) ?? ROLES[1];
}

// Deterministic pseudo-random generator for reproducible realistic data
function createRng(seed = 42026) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

let dbInstance: Database | null = null;
let customSchemaActive = false;

export function isCustomSchemaActive(): boolean {
  return customSchemaActive;
}

export async function getDb(): Promise<Database> {
  if (dbInstance) return dbInstance;
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run('PRAGMA foreign_keys = ON;');
  seedDefaultDatabase(db);
  seedMetadataTables(db);
  dbInstance = db;
  return dbInstance;
}

export async function resetToDefaultSchema(): Promise<void> {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run('PRAGMA foreign_keys = ON;');
  seedDefaultDatabase(db);
  seedMetadataTables(db);
  dbInstance?.close();
  dbInstance = db;
  customSchemaActive = false;
}

export async function loadCustomDdlSchema(ddl: string): Promise<{ tablesCreated: string[] }> {
  const trimmed = ddl.trim();
  if (!trimmed) {
    throw new Error('DDL script cannot be empty.');
  }
  // Only allow CREATE TABLE / CREATE INDEX / INSERT seed statements inside the isolated sandbox schema
  const statements = trimmed
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  for (const stmt of statements) {
    const clean = stmt.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (!clean) continue;
    if (!/^(CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX)|INSERT\s+INTO)/i.test(clean)) {
      throw new Error(
        `Unsupported statement in schema import. Only CREATE TABLE, CREATE INDEX, and INSERT INTO seed rows are allowed.`,
      );
    }
  }

  const SQL = await initSqlJs();
  const newDb = new SQL.Database();
  newDb.run('PRAGMA foreign_keys = ON;');
  for (const stmt of statements) {
    newDb.run(stmt);
  }
  seedMetadataTables(newDb);

  const tablesCreated = getRawTableNames(newDb);
  if (tablesCreated.length === 0) {
    newDb.close();
    throw new Error('No tables were created. Provide at least one valid CREATE TABLE statement.');
  }

  dbInstance?.close();
  dbInstance = newDb;
  customSchemaActive = true;
  return { tablesCreated };
}

function seedDefaultDatabase(db: Database): void {
  db.run(`
    CREATE TABLE departments (
      department_id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      cost_center TEXT NOT NULL,
      annual_budget REAL NOT NULL
    );

    CREATE TABLE employees (
      employee_id INTEGER PRIMARY KEY,
      department_id INTEGER NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      role_title TEXT NOT NULL,
      salary REAL NOT NULL,
      hire_date TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (department_id) REFERENCES departments(department_id)
    );

    CREATE TABLE customers (
      customer_id INTEGER PRIMARY KEY,
      company_name TEXT NOT NULL,
      contact_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      segment TEXT NOT NULL,
      country TEXT NOT NULL,
      signup_date TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      deleted_at TEXT
    );

    CREATE TABLE products (
      product_id INTEGER PRIMARY KEY,
      sku TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      unit_price REAL NOT NULL,
      cost_price REAL NOT NULL,
      stock_qty INTEGER NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE orders (
      order_id INTEGER PRIMARY KEY,
      customer_id INTEGER NOT NULL,
      order_date TEXT NOT NULL,
      status TEXT NOT NULL,
      subtotal REAL NOT NULL,
      discount_amount REAL,
      tax_amount REAL NOT NULL,
      total_amount REAL NOT NULL,
      deleted_at TEXT,
      FOREIGN KEY (customer_id) REFERENCES customers(customer_id)
    );

    CREATE TABLE order_items (
      order_item_id INTEGER PRIMARY KEY,
      order_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      line_total REAL NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(order_id),
      FOREIGN KEY (product_id) REFERENCES products(product_id)
    );

    CREATE TABLE subscriptions (
      subscription_id INTEGER PRIMARY KEY,
      customer_id INTEGER NOT NULL,
      plan_name TEXT NOT NULL,
      mrr REAL NOT NULL,
      billing_cycle TEXT NOT NULL,
      status TEXT NOT NULL,
      started_at TEXT NOT NULL,
      canceled_at TEXT,
      FOREIGN KEY (customer_id) REFERENCES customers(customer_id)
    );

    CREATE TABLE invoices (
      invoice_id INTEGER PRIMARY KEY,
      customer_id INTEGER NOT NULL,
      subscription_id INTEGER,
      issued_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      paid_date TEXT,
      amount_due REAL NOT NULL,
      amount_paid REAL,
      status TEXT NOT NULL,
      FOREIGN KEY (customer_id) REFERENCES customers(customer_id),
      FOREIGN KEY (subscription_id) REFERENCES subscriptions(subscription_id)
    );

    CREATE TABLE support_tickets (
      ticket_id INTEGER PRIMARY KEY,
      customer_id INTEGER NOT NULL,
      assigned_employee_id INTEGER,
      category TEXT NOT NULL,
      priority TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      csat_score INTEGER,
      FOREIGN KEY (customer_id) REFERENCES customers(customer_id),
      FOREIGN KEY (assigned_employee_id) REFERENCES employees(employee_id)
    );

    CREATE INDEX idx_orders_customer_id ON orders(customer_id);
    CREATE INDEX idx_orders_order_date ON orders(order_date);
    CREATE INDEX idx_order_items_order_id ON order_items(order_id);
    CREATE INDEX idx_order_items_product_id ON order_items(product_id);
    CREATE INDEX idx_subscriptions_customer_id ON subscriptions(customer_id);
    CREATE INDEX idx_invoices_customer_id ON invoices(customer_id);
    CREATE INDEX idx_tickets_customer_id ON support_tickets(customer_id);
  `);

  const rng = createRng(98173);

  // Departments
  const depts = [
    [1, 'Engineering', 'CC-100', 2400000],
    [2, 'Product', 'CC-110', 980000],
    [3, 'Sales', 'CC-200', 1650000],
    [4, 'Customer Support', 'CC-220', 760000],
    [5, 'Finance', 'CC-300', 620000],
    [6, 'Operations', 'CC-310', 540000],
  ];
  const deptStmt = db.prepare('INSERT INTO departments VALUES (?, ?, ?, ?)');
  depts.forEach((d) => deptStmt.run(d));
  deptStmt.free();

  // Employees
  const empData = [
    [1, 1, 'Aarav Mehta', 'aarav.mehta@northstar.io', 'Principal Engineer', 168000, '2022-03-14', 1],
    [2, 1, 'Hannah Lindholm', 'hannah.l@northstar.io', 'Staff Data Engineer', 156000, '2022-07-01', 1],
    [3, 1, 'David Okafor', 'david.o@northstar.io', 'Backend Engineer', 132000, '2023-02-20', 1],
    [4, 2, 'Sophia Chen', 'sophia.c@northstar.io', 'VP Product', 185000, '2021-09-10', 1],
    [5, 2, 'Mateo Alvarez', 'mateo.a@northstar.io', 'Product Manager', 138000, '2023-05-08', 1],
    [6, 3, 'Claire Dubois', 'claire.d@northstar.io', 'Account Executive', 118000, '2022-11-12', 1],
    [7, 3, 'Liam Brooks', 'liam.b@northstar.io', 'Enterprise AE', 142000, '2023-01-19', 1],
    [8, 3, 'Priya Nair', 'priya.n@northstar.io', 'Sales Director', 174000, '2021-06-05', 1],
    [9, 4, 'Noah Patel', 'noah.p@northstar.io', 'Support Specialist', 78000, '2023-08-14', 1],
    [10, 4, 'Mei-Ling Zhou', 'meiling.z@northstar.io', 'Support Specialist', 81000, '2024-01-08', 1],
    [11, 4, 'Owen Gallagher', 'owen.g@northstar.io', 'Support Lead', 102000, '2022-04-22', 1],
    [12, 4, 'Fatima Hassan', 'fatima.h@northstar.io', 'Technical Support Engineer', 96000, '2024-06-03', 1],
    [13, 5, 'Jonas Weber', 'jonas.w@northstar.io', 'Controller', 148000, '2022-01-15', 1],
    [14, 5, 'Grace Kim', 'grace.k@northstar.io', 'Financial Analyst', 108000, '2023-10-02', 1],
    [15, 6, 'Lucas Rossi', 'lucas.r@northstar.io', 'Operations Manager', 116000, '2022-08-29', 1],
    [16, 1, 'Elena Novak', 'elena.n@northstar.io', 'Security Engineer', 152000, '2024-02-12', 1],
  ];
  const empStmt = db.prepare('INSERT INTO employees VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  empData.forEach((e) => empStmt.run(e));
  empStmt.free();

  // Customers (40 realistic B2B accounts)
  const companies = [
    'Harborline Logistics', 'Alder & Pine Retail', 'Cobalt Robotics', 'Bluefin Health', 'Meridian Energy',
    'Kestrel Foods', 'Cedarbrook Systems', 'Riverbend Financial', 'Solstice Apparel', 'Redwood Bio',
    'Ironwood Manufacturing', 'Vanguard Freight', 'Quarry Analytics', 'Beacon Marine', 'Canyon Media',
    'Summit Telecom', 'Northwind Hardware', 'Granite Cloud', 'Halcyon Hospitality', 'Bramble Coffee',
    'Tidewater Shipping', 'Crestline Medical', 'Oakhaven Builders', 'Pinnacle Aviation', 'Sequoia Labs',
    'Loomis Publishing', 'Silverline Mobility', 'Fieldstone Agro', 'Windmill Power', 'Aurora Design',
    'Timberline Gear', 'Keystone Pharma', 'Bayview Commerce', 'Stratos Sensors', 'Marigold Home',
    'Veridian Textiles', 'Foundry Capital', 'Bridgewater Print', 'Atlas Packaging', 'Beacon Labs',
  ];
  const contacts = [
    'Maya Lin', 'Samuel Ortiz', 'Rachel Green', 'Daniel Park', 'Anika Rao', 'Thomas Muller',
    'Olivia Grant', 'Ethan Cole', 'Nadia Ali', 'Ben Carter', 'Iris Sato', 'Marcus Reed',
  ];
  const segments = ['Enterprise', 'Mid-Market', 'SMB'];
  const countries = ['United States', 'United Kingdom', 'Germany', 'Canada', 'India', 'Australia', 'France', 'Singapore'];

  const custStmt = db.prepare('INSERT INTO customers VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (let i = 1; i <= 40; i++) {
    const comp = companies[i - 1];
    const contact = contacts[(i * 3) % contacts.length];
    const slug = comp.toLowerCase().replace(/[^a-z]+/g, '');
    const email = `ops@${slug}.example.com`;
    const phone = rng() > 0.2 ? `+1-555-${String(100 + i).padStart(3, '0')}-${String(1000 + Math.floor(rng() * 8999))}` : null;
    const segment = segments[i <= 10 ? 0 : i <= 24 ? 1 : 2];
    const country = countries[Math.floor(rng() * countries.length)];
    const month = 1 + Math.floor(rng() * 12);
    const day = 1 + Math.floor(rng() * 27);
    const year = rng() > 0.45 ? 2025 : 2024;
    const signupDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const isSoftDeleted = i === 19 || i === 33 || i === 38;
    const isActive = isSoftDeleted ? 0 : rng() > 0.12 ? 1 : 0;
    const deletedAt = isSoftDeleted ? '2026-08-14' : null;
    custStmt.run([i, comp, contact, email, phone, segment, country, signupDate, isActive, deletedAt]);
  }
  custStmt.free();

  // Products (16 catalog items)
  const products = [
    [1, 'SKU-GW-100', 'Edge Gateway Pro', 'Hardware', 480.0, 210.0, 145, 1],
    [2, 'SKU-GW-200', 'Industrial Sensor Hub', 'Hardware', 790.0, 340.0, 82, 1],
    [3, 'SKU-SW-010', 'Analytics Seat License', 'Software', 120.0, 12.0, 999, 1],
    [4, 'SKU-SW-020', 'Governance Policy Module', 'Software', 350.0, 30.0, 999, 1],
    [5, 'SKU-SW-030', 'Lineage Connector Pack', 'Software', 240.0, 22.0, 999, 1],
    [6, 'SKU-SV-100', 'Onboarding Workshop', 'Services', 1500.0, 620.0, 40, 1],
    [7, 'SKU-SV-200', 'Security Architecture Audit', 'Services', 3200.0, 1400.0, 18, 1],
    [8, 'SKU-AC-010', 'Rack Mount Kit', 'Accessories', 85.0, 32.0, 310, 1],
    [9, 'SKU-AC-020', 'Redundant Power Module', 'Accessories', 165.0, 74.0, 190, 1],
    [10, 'SKU-AC-030', 'Shielded Cable Bundle', 'Accessories', 45.0, 14.0, 520, 1],
    [11, 'SKU-GW-300', 'Compact Telemetry Node', 'Hardware', 320.0, 145.0, 215, 1],
    [12, 'SKU-SW-040', 'Automated Alerting Add-on', 'Software', 180.0, 18.0, 999, 1],
    [13, 'SKU-SV-300', 'Custom ETL Migration', 'Services', 4500.0, 1950.0, 12, 1],
    [14, 'SKU-HW-400', 'Legacy Bridge v1', 'Hardware', 290.0, 160.0, 8, 0],
    [15, 'SKU-AC-040', 'Thermal Enclosure Case', 'Accessories', 110.0, 44.0, 128, 1],
    [16, 'SKU-SW-050', 'Executive Reporting Suite', 'Software', 290.0, 25.0, 999, 1],
  ];
  const prodStmt = db.prepare('INSERT INTO products VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  products.forEach((p) => prodStmt.run(p));
  prodStmt.free();

  // Orders + Order Items (95 orders across 2025-2026)
  const orderStmt = db.prepare('INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const itemStmt = db.prepare('INSERT INTO order_items VALUES (?, ?, ?, ?, ?, ?)');
  let itemId = 1;
  const statuses = ['completed', 'completed', 'completed', 'completed', 'shipped', 'processing', 'refunded', 'cancelled'];

  for (let orderId = 1; orderId <= 95; orderId++) {
    const customerId = 1 + Math.floor(rng() * 37);
    const month = 1 + Math.floor(rng() * 12);
    const day = 1 + Math.floor(rng() * 27);
    const year = orderId > 30 ? 2026 : 2025;
    const orderDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const status = statuses[Math.floor(rng() * statuses.length)];
    const numItems = 1 + Math.floor(rng() * 3);
    let subtotal = 0;

    const chosenItems: Array<[number, number, number, number, number, number]> = [];
    for (let k = 0; k < numItems; k++) {
      const prod = products[Math.floor(rng() * 13)];
      const qty = 1 + Math.floor(rng() * 5);
      const unitPrice = Number(prod[4]);
      const lineTotal = Math.round(unitPrice * qty * 100) / 100;
      subtotal += lineTotal;
      chosenItems.push([itemId++, orderId, Number(prod[0]), qty, unitPrice, lineTotal]);
    }
    subtotal = Math.round(subtotal * 100) / 100;
    // Intentional NULL discount_amount ~55% of the time so COALESCE rules shine!
    const discountAmount = rng() > 0.55 ? Math.round(subtotal * (0.05 + rng() * 0.1) * 100) / 100 : null;
    const taxable = Math.max(0, subtotal - (discountAmount ?? 0));
    const taxAmount = Math.round(taxable * 0.08 * 100) / 100;
    const totalAmount = Math.round((taxable + taxAmount) * 100) / 100;
    const deletedAt = orderId === 14 || orderId === 52 || orderId === 81 ? '2026-09-02' : null;

    orderStmt.run([orderId, customerId, orderDate, status, subtotal, discountAmount, taxAmount, totalAmount, deletedAt]);
    chosenItems.forEach((it) => itemStmt.run(it));
  }
  orderStmt.free();
  itemStmt.free();

  // Subscriptions (34 subscriptions)
  const plans: Array<[string, number, string]> = [
    ['Starter', 290, 'monthly'],
    ['Growth', 890, 'monthly'],
    ['Growth Annual', 780, 'annual'],
    ['Enterprise', 2400, 'annual'],
    ['Enterprise Plus', 4200, 'annual'],
  ];
  const subStmt = db.prepare('INSERT INTO subscriptions VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (let i = 1; i <= 34; i++) {
    const custId = i;
    const plan = plans[i <= 8 ? 4 : i <= 14 ? 3 : i <= 24 ? 1 : 0];
    const startMonth = 1 + Math.floor(rng() * 11);
    const startYear = rng() > 0.4 ? 2025 : 2024;
    const startedAt = `${startYear}-${String(startMonth).padStart(2, '0')}-01`;
    const roll = rng();
    const status = roll > 0.8 ? 'canceled' : roll > 0.72 ? 'past_due' : 'active';
    const canceledAt = status === 'canceled' ? `2026-${String(1 + Math.floor(rng() * 10)).padStart(2, '0')}-15` : null;
    subStmt.run([i, custId, plan[0], plan[1], plan[2], status, startedAt, canceledAt]);
  }
  subStmt.free();

  // Invoices (72 invoices)
  const invStmt = db.prepare('INSERT INTO invoices VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (let i = 1; i <= 72; i++) {
    const subId = 1 + (i % 34);
    const custId = subId;
    const month = 1 + (i % 12);
    const year = i > 24 ? 2026 : 2025;
    const issued = `${year}-${String(month).padStart(2, '0')}-01`;
    const due = `${year}-${String(month).padStart(2, '0')}-28`;
    const amountDue = plans[(subId <= 8 ? 4 : subId <= 14 ? 3 : subId <= 24 ? 1 : 0)][1];
    const roll = rng();
    const status = roll > 0.85 ? 'overdue' : roll > 0.72 ? 'open' : 'paid';
    const paidDate = status === 'paid' ? `${year}-${String(month).padStart(2, '0')}-${String(5 + Math.floor(rng() * 20)).padStart(2, '0')}` : null;
    const amountPaid = status === 'paid' ? amountDue : status === 'open' ? null : Math.round(amountDue * 0.5);
    invStmt.run([i, custId, subId, issued, due, paidDate, amountDue, amountPaid, status]);
  }
  invStmt.free();

  // Support Tickets (48 tickets)
  const ticketCats = ['Billing', 'SQL Syntax', 'Schema Sync', 'Permissions', 'Performance', 'Integration'];
  const priorities = ['low', 'medium', 'high', 'urgent'];
  const ticketStatuses = ['open', 'in_progress', 'resolved', 'closed'];
  const supportEmpIds = [9, 10, 11, 12];
  const tickStmt = db.prepare('INSERT INTO support_tickets VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (let i = 1; i <= 48; i++) {
    const custId = 1 + Math.floor(rng() * 38);
    const empId = supportEmpIds[i % supportEmpIds.length];
    const cat = ticketCats[Math.floor(rng() * ticketCats.length)];
    const prio = priorities[Math.floor(rng() * priorities.length)];
    const status = ticketStatuses[Math.floor(rng() * ticketStatuses.length)];
    const month = 1 + Math.floor(rng() * 11);
    const day = 1 + Math.floor(rng() * 25);
    const createdAt = `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const isResolved = status === 'resolved' || status === 'closed';
    const resolvedAt = isResolved ? `2026-${String(month).padStart(2, '0')}-${String(Math.min(28, day + 1 + Math.floor(rng() * 3))).padStart(2, '0')}` : null;
    const csat = isResolved && rng() > 0.25 ? 3 + Math.floor(rng() * 3) : null;
    tickStmt.run([i, custId, empId, cat, prio, status, createdAt, resolvedAt, csat]);
  }
  tickStmt.free();
}

function seedMetadataTables(db: Database): void {
  db.run(`
    CREATE TABLE IF NOT EXISTS _app_glossary (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      term TEXT NOT NULL,
      category TEXT NOT NULL,
      definition TEXT NOT NULL,
      sql_expression TEXT NOT NULL,
      related_tables TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS _app_few_shot (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question TEXT NOT NULL,
      sql_text TEXT NOT NULL,
      dialect TEXT NOT NULL,
      tables_used TEXT NOT NULL,
      notes TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS _app_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      prompt TEXT NOT NULL,
      sql_text TEXT NOT NULL,
      dialect TEXT NOT NULL,
      role TEXT NOT NULL,
      status TEXT NOT NULL,
      row_count INTEGER,
      duration_ms REAL,
      self_corrected INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS _app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  const now = new Date().toISOString();

  const glossarySeed = [
    [
      'Net Revenue',
      'Finance',
      'Completed or shipped order revenue after subtracting discounts and excluding tax and soft-deleted orders.',
      'SUM(COALESCE(o.subtotal, 0) - COALESCE(o.discount_amount, 0)) WHERE o.status IN (\'completed\', \'shipped\') AND o.deleted_at IS NULL',
      JSON.stringify(['orders']),
    ],
    [
      'Active Customer',
      'Growth',
      'Non-deleted customer account marked with is_active = 1.',
      'c.is_active = 1 AND c.deleted_at IS NULL',
      JSON.stringify(['customers']),
    ],
    [
      'Monthly Recurring Revenue (MRR)',
      'Finance',
      'Sum of monthly recurring revenue across all active subscriptions (excludes canceled and past_due plans).',
      'SUM(COALESCE(s.mrr, 0)) WHERE s.status = \'active\'',
      JSON.stringify(['subscriptions']),
    ],
    [
      'Churn Rate',
      'Retention',
      'Percentage of total subscriptions whose status is canceled.',
      'ROUND(100.0 * SUM(CASE WHEN s.status = \'canceled\' THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 2)',
      JSON.stringify(['subscriptions']),
    ],
    [
      'Gross Margin',
      'Finance',
      'Order item revenue minus product cost of goods sold across completed or shipped orders.',
      'SUM(oi.line_total - (oi.quantity * p.cost_price))',
      JSON.stringify(['order_items', 'products', 'orders']),
    ],
    [
      'Average Order Value (AOV)',
      'Commerce',
      'Average total order amount across completed, non-deleted orders.',
      'ROUND(AVG(COALESCE(o.total_amount, 0)), 2) WHERE o.status = \'completed\' AND o.deleted_at IS NULL',
      JSON.stringify(['orders']),
    ],
    [
      'Open Ticket Backlog',
      'Support',
      'Count of support tickets currently in open or in_progress state.',
      'COUNT(*) WHERE status IN (\'open\', \'in_progress\')',
      JSON.stringify(['support_tickets']),
    ],
    [
      'Collection Rate',
      'Finance',
      'Ratio of amount paid (coalescing NULLs to 0) to total amount due across issued invoices.',
      'ROUND(100.0 * SUM(COALESCE(amount_paid, 0)) / NULLIF(SUM(COALESCE(amount_due, 0)), 0), 2)',
      JSON.stringify(['invoices']),
    ],
  ];

  const gStmt = db.prepare(
    'INSERT INTO _app_glossary (term, category, definition, sql_expression, related_tables, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  glossarySeed.forEach((g) => gStmt.run([...g, now]));
  gStmt.free();

  const fewShotSeed = [
    [
      'Top 10 customers by net revenue',
      `SELECT
  c.customer_id,
  c.company_name,
  c.segment,
  ROUND(SUM(COALESCE(o.subtotal, 0) - COALESCE(o.discount_amount, 0)), 2) AS net_revenue,
  COUNT(o.order_id) AS order_count
FROM customers c
JOIN orders o ON o.customer_id = c.customer_id
WHERE c.deleted_at IS NULL
  AND o.deleted_at IS NULL
  AND o.status IN ('completed', 'shipped')
GROUP BY c.customer_id, c.company_name, c.segment
ORDER BY net_revenue DESC
LIMIT 10`,
      'sqlite',
      JSON.stringify(['customers', 'orders']),
      'Canonical net revenue join handling nullable discounts and soft-delete filters.',
    ],
    [
      'Monthly net revenue trend for 2026',
      `SELECT
  strftime('%Y-%m', o.order_date) AS order_month,
  COUNT(o.order_id) AS orders_count,
  ROUND(SUM(COALESCE(o.subtotal, 0) - COALESCE(o.discount_amount, 0)), 2) AS net_revenue
FROM orders o
WHERE o.deleted_at IS NULL
  AND o.status IN ('completed', 'shipped')
  AND o.order_date >= '2026-01-01'
GROUP BY order_month
ORDER BY order_month ASC`,
      'sqlite',
      JSON.stringify(['orders']),
      'Uses ISO-8601 month bucketing via strftime and excludes soft-deleted rows.',
    ],
    [
      'Product category gross margin and units sold',
      `SELECT
  p.category,
  SUM(oi.quantity) AS units_sold,
  ROUND(SUM(oi.line_total), 2) AS gross_sales,
  ROUND(SUM(oi.line_total - (oi.quantity * p.cost_price)), 2) AS gross_margin
FROM order_items oi
JOIN products p ON p.product_id = oi.product_id
JOIN orders o ON o.order_id = oi.order_id
WHERE o.deleted_at IS NULL
  AND o.status IN ('completed', 'shipped')
GROUP BY p.category
ORDER BY gross_margin DESC`,
      'sqlite',
      JSON.stringify(['order_items', 'products', 'orders']),
      'Three-table join computing exact gross margin from canonical line items.',
    ],
    [
      'Active MRR and churn rate by subscription plan',
      `SELECT
  s.plan_name,
  COUNT(*) AS total_subscriptions,
  SUM(CASE WHEN s.status = 'active' THEN 1 ELSE 0 END) AS active_count,
  ROUND(SUM(CASE WHEN s.status = 'active' THEN COALESCE(s.mrr, 0) ELSE 0 END), 2) AS active_mrr,
  ROUND(100.0 * SUM(CASE WHEN s.status = 'canceled' THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 2) AS churn_rate_pct
FROM subscriptions s
GROUP BY s.plan_name
ORDER BY active_mrr DESC`,
      'sqlite',
      JSON.stringify(['subscriptions']),
      'Uses NULLIF to guard division by zero when calculating churn rate.',
    ],
    [
      'Open support ticket backlog by priority and category',
      `SELECT
  t.priority,
  t.category,
  COUNT(*) AS open_tickets
FROM support_tickets t
WHERE t.status IN ('open', 'in_progress')
GROUP BY t.priority, t.category
ORDER BY open_tickets DESC`,
      'sqlite',
      JSON.stringify(['support_tickets']),
      'Standard support backlog breakdown.',
    ],
    [
      'Invoice collection rate by status',
      `SELECT
  i.status,
  COUNT(*) AS invoice_count,
  ROUND(SUM(COALESCE(i.amount_due, 0)), 2) AS total_due,
  ROUND(SUM(COALESCE(i.amount_paid, 0)), 2) AS total_paid,
  ROUND(100.0 * SUM(COALESCE(i.amount_paid, 0)) / NULLIF(SUM(COALESCE(i.amount_due, 0)), 0), 2) AS collection_rate_pct
FROM invoices i
GROUP BY i.status
ORDER BY total_due DESC`,
      'sqlite',
      JSON.stringify(['invoices']),
      'Coalesces NULL amount_paid values cleanly.',
    ],
  ];

  const fStmt = db.prepare(
    'INSERT INTO _app_few_shot (question, sql_text, dialect, tables_used, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  fewShotSeed.forEach((f) => fStmt.run([...f, now]));
  fStmt.free();

  const defaultRules: ProfilingRules = {
    enforceCoalesceNulls: true,
    enforceSoftDeleteFilter: true,
    enforceIsoDates: true,
    preferCanonicalTables: true,
    autoInjectLimit: true,
    defaultLimit: Number(process.env.DEFAULT_QUERY_LIMIT) || 100,
    timeoutMs: Number(process.env.DEFAULT_QUERY_TIMEOUT_MS) || 5000,
  };
  db.run('INSERT OR REPLACE INTO _app_settings (key, value) VALUES (?, ?)', [
    'profiling_rules',
    JSON.stringify(defaultRules),
  ]);
}

function getRawTableNames(db: Database): string[] {
  const res = db.exec(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_app_%' ORDER BY name ASC`,
  );
  if (!res.length) return [];
  return res[0].values.map((row) => String(row[0]));
}

export async function getAllTableNames(): Promise<string[]> {
  const db = await getDb();
  return getRawTableNames(db);
}

export async function getAuthorizedTableNames(role: UserRole): Promise<string[]> {
  const all = await getAllTableNames();
  if (customSchemaActive) {
    // Custom sandbox schemas are accessible to all roles unless HR-like table names exist
    return role === 'admin' ? all : all;
  }
  const allowedSet = new Set(getRoleDefinition(role).allowedTables.map((t) => t.toLowerCase()));
  return all.filter((t) => allowedSet.has(t.toLowerCase()));
}

export async function inspectSchemaMetadata(role: UserRole): Promise<SchemaTable[]> {
  const db = await getDb();
  const tableNames = getRawTableNames(db);
  const authorizedNames = new Set((await getAuthorizedTableNames(role)).map((t) => t.toLowerCase()));

  return tableNames.map((tableName) => {
    const safeIdent = `"${tableName.replace(/"/g, '""')}"`;

    // Row count
    let rowCount = 0;
    try {
      const cntRes = db.exec(`SELECT COUNT(*) FROM ${safeIdent}`);
      if (cntRes.length && cntRes[0].values.length) {
        rowCount = Number(cntRes[0].values[0][0]);
      }
    } catch {
      rowCount = 0;
    }

    // Foreign keys
    const fkRes = db.exec(`PRAGMA foreign_key_list(${safeIdent})`);
    const foreignKeys: Array<{ fromColumn: string; toTable: string; toColumn: string }> = [];
    const fkMap = new Map<string, { table: string; column: string }>();
    if (fkRes.length) {
      for (const row of fkRes[0].values) {
        const toTable = String(row[2]);
        const fromColumn = String(row[3]);
        const toColumn = String(row[4]);
        foreignKeys.push({ fromColumn, toTable, toColumn });
        fkMap.set(fromColumn.toLowerCase(), { table: toTable, column: toColumn });
      }
    }

    // Columns
    const colRes = db.exec(`PRAGMA table_info(${safeIdent})`);
    const columns: SchemaColumn[] = [];
    let hasSoftDelete = false;
    if (colRes.length) {
      for (const row of colRes[0].values) {
        const colName = String(row[1]);
        const colType = String(row[2] || 'TEXT');
        const notNull = Number(row[3]) === 1;
        const defaultValue = row[4] === null ? null : String(row[4]);
        const isPrimaryKey = Number(row[5]) > 0;
        if (colName.toLowerCase() === 'deleted_at' || colName.toLowerCase() === 'is_deleted') {
          hasSoftDelete = true;
        }

        // Compute aggregate profiling counts only (NO raw row values exposed!)
        let profile = undefined;
        if (rowCount > 0 && authorizedNames.has(tableName.toLowerCase())) {
          try {
            const safeCol = `"${colName.replace(/"/g, '""')}"`;
            const profRes = db.exec(
              `SELECT COUNT(*) - COUNT(${safeCol}), COUNT(DISTINCT ${safeCol}) FROM ${safeIdent}`,
            );
            if (profRes.length && profRes[0].values.length) {
              const nullCount = Number(profRes[0].values[0][0]);
              const distinctCount = Number(profRes[0].values[0][1]);
              profile = {
                nullCount,
                distinctCount,
                totalRows: rowCount,
                nullRatio: rowCount > 0 ? nullCount / rowCount : 0,
              };
            }
          } catch {
            profile = undefined;
          }
        }

        columns.push({
          name: colName,
          type: colType,
          notNull,
          defaultValue,
          isPrimaryKey,
          isPii: isPiiColumn(colName),
          foreignKey: fkMap.get(colName.toLowerCase()),
          profile,
        });
      }
    }

    return {
      name: tableName,
      rowCount,
      description: TABLE_DESCRIPTIONS[tableName] ?? 'Custom imported schema table.',
      hasSoftDelete,
      columns,
      foreignKeys,
      authorized: authorizedNames.has(tableName.toLowerCase()),
    };
  });
}

export async function runExplainPlan(sql: string): Promise<{ steps: ExplainStep[]; error?: string }> {
  const db = await getDb();
  try {
    const res = db.exec(`EXPLAIN QUERY PLAN ${sql}`);
    if (!res.length) return { steps: [] };
    const steps: ExplainStep[] = res[0].values.map((row) => ({
      id: Number(row[0]),
      parent: Number(row[1]),
      notused: Number(row[2]),
      detail: String(row[3]),
    }));
    return { steps };
  } catch (err) {
    return { steps: [], error: err instanceof Error ? err.message : String(err) };
  }
}

function maskValue(value: string | number | boolean | null): string | number | boolean | null {
  if (value === null) return null;
  const s = String(value);
  if (s.includes('@')) {
    const [local, domain] = s.split('@');
    return `${local.slice(0, 2)}***@${domain}`;
  }
  if (/^\+?\d[\d\s\-()]{5,}$/.test(s)) {
    return `***-***-${s.slice(-4)}`;
  }
  return '••••••';
}

export async function executeReadOnlyQuery(options: {
  sql: string;
  role: UserRole;
  timeoutMs: number;
  appliedLimit: number | null;
}): Promise<{
  columns: string[];
  rows: Array<Array<string | number | boolean | null>>;
  rowCount: number;
  truncated: boolean;
  durationMs: number;
  maskedColumns: string[];
  explainPlan: ExplainStep[];
}> {
  const db = await getDb();
  const roleDef = getRoleDefinition(options.role);

  const explain = await runExplainPlan(options.sql);
  if (explain.error) {
    throw new Error(`Query validation failed during EXPLAIN: ${explain.error}`);
  }

  const start = performance.now();
  const res = db.exec(options.sql);
  const durationMs = Math.round((performance.now() - start) * 100) / 100;

  if (durationMs > options.timeoutMs) {
    throw new Error(`Query exceeded configured timeout of ${options.timeoutMs} ms.`);
  }

  if (!res.length) {
    return {
      columns: [],
      rows: [],
      rowCount: 0,
      truncated: false,
      durationMs,
      maskedColumns: [],
      explainPlan: explain.steps,
    };
  }

  const columns = res[0].columns;
  const maskedIndices = new Set<number>();
  const maskedColumns: string[] = [];

  if (roleDef.maskPii) {
    columns.forEach((col, idx) => {
      if (isPiiColumn(col)) {
        maskedIndices.add(idx);
        maskedColumns.push(col);
      }
    });
  }

  const maxReturn = Math.min(options.appliedLimit ?? 1000, 1000);
  const rawRows = res[0].values;
  const truncated = rawRows.length >= maxReturn && options.appliedLimit !== null;

  const rows = rawRows.slice(0, maxReturn).map((row) =>
    row.map((cell, idx) => {
      const normalized: string | number | boolean | null =
        cell === null || cell === undefined
          ? null
          : typeof cell === 'number' || typeof cell === 'string'
            ? cell
            : String(cell);
      return maskedIndices.has(idx) ? maskValue(normalized) : normalized;
    }),
  );

  return {
    columns,
    rows,
    rowCount: rows.length,
    truncated,
    durationMs,
    maskedColumns,
    explainPlan: explain.steps,
  };
}

// --- Metadata CRUD: Glossary, Few-Shot Examples, Profiling Rules, Query History ---

export async function listGlossaryTerms(): Promise<GlossaryTerm[]> {
  const db = await getDb();
  const res = db.exec(
    'SELECT id, term, category, definition, sql_expression, related_tables, updated_at FROM _app_glossary ORDER BY category ASC, term ASC',
  );
  if (!res.length) return [];
  return res[0].values.map((r) => ({
    id: Number(r[0]),
    term: String(r[1]),
    category: String(r[2]),
    definition: String(r[3]),
    sqlExpression: String(r[4]),
    relatedTables: JSON.parse(String(r[5] || '[]')),
    updatedAt: String(r[6]),
  }));
}

export async function upsertGlossaryTerm(term: {
  id?: number;
  term: string;
  category: string;
  definition: string;
  sqlExpression: string;
  relatedTables: string[];
}): Promise<GlossaryTerm[]> {
  const db = await getDb();
  const now = new Date().toISOString();
  if (term.id) {
    db.run(
      'UPDATE _app_glossary SET term=?, category=?, definition=?, sql_expression=?, related_tables=?, updated_at=? WHERE id=?',
      [
        term.term.trim(),
        term.category.trim(),
        term.definition.trim(),
        term.sqlExpression.trim(),
        JSON.stringify(term.relatedTables),
        now,
        term.id,
      ],
    );
  } else {
    db.run(
      'INSERT INTO _app_glossary (term, category, definition, sql_expression, related_tables, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      [
        term.term.trim(),
        term.category.trim(),
        term.definition.trim(),
        term.sqlExpression.trim(),
        JSON.stringify(term.relatedTables),
        now,
      ],
    );
  }
  return listGlossaryTerms();
}

export async function deleteGlossaryTerm(id: number): Promise<GlossaryTerm[]> {
  const db = await getDb();
  db.run('DELETE FROM _app_glossary WHERE id = ?', [id]);
  return listGlossaryTerms();
}

export async function listFewShotExamples(): Promise<FewShotExample[]> {
  const db = await getDb();
  const res = db.exec(
    'SELECT id, question, sql_text, dialect, tables_used, notes, created_at FROM _app_few_shot ORDER BY id DESC',
  );
  if (!res.length) return [];
  return res[0].values.map((r) => ({
    id: Number(r[0]),
    question: String(r[1]),
    sql: String(r[2]),
    dialect: String(r[3]) as SqlDialect,
    tablesUsed: JSON.parse(String(r[4] || '[]')),
    notes: String(r[5]),
    createdAt: String(r[6]),
  }));
}

export async function createFewShotExample(ex: {
  question: string;
  sql: string;
  dialect: SqlDialect;
  tablesUsed: string[];
  notes: string;
}): Promise<FewShotExample[]> {
  const db = await getDb();
  db.run(
    'INSERT INTO _app_few_shot (question, sql_text, dialect, tables_used, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [
      ex.question.trim(),
      ex.sql.trim(),
      ex.dialect,
      JSON.stringify(ex.tablesUsed),
      ex.notes.trim(),
      new Date().toISOString(),
    ],
  );
  return listFewShotExamples();
}

export async function deleteFewShotExample(id: number): Promise<FewShotExample[]> {
  const db = await getDb();
  db.run('DELETE FROM _app_few_shot WHERE id = ?', [id]);
  return listFewShotExamples();
}

export async function getProfilingRules(): Promise<ProfilingRules> {
  const db = await getDb();
  const res = db.exec("SELECT value FROM _app_settings WHERE key = 'profiling_rules'");
  if (!res.length || !res[0].values.length) {
    return {
      enforceCoalesceNulls: true,
      enforceSoftDeleteFilter: true,
      enforceIsoDates: true,
      preferCanonicalTables: true,
      autoInjectLimit: true,
      defaultLimit: 100,
      timeoutMs: 5000,
    };
  }
  return JSON.parse(String(res[0].values[0][0])) as ProfilingRules;
}

export async function saveProfilingRules(rules: ProfilingRules): Promise<ProfilingRules> {
  const db = await getDb();
  const normalized: ProfilingRules = {
    enforceCoalesceNulls: Boolean(rules.enforceCoalesceNulls),
    enforceSoftDeleteFilter: Boolean(rules.enforceSoftDeleteFilter),
    enforceIsoDates: Boolean(rules.enforceIsoDates),
    preferCanonicalTables: Boolean(rules.preferCanonicalTables),
    autoInjectLimit: Boolean(rules.autoInjectLimit),
    defaultLimit: Math.min(1000, Math.max(10, Math.floor(Number(rules.defaultLimit) || 100))),
    timeoutMs: Math.min(30000, Math.max(500, Math.floor(Number(rules.timeoutMs) || 5000))),
  };
  db.run('INSERT OR REPLACE INTO _app_settings (key, value) VALUES (?, ?)', [
    'profiling_rules',
    JSON.stringify(normalized),
  ]);
  return normalized;
}

export async function logQueryHistory(entry: {
  prompt: string;
  sql: string;
  dialect: SqlDialect;
  role: UserRole;
  status: 'success' | 'blocked' | 'error' | 'generated';
  rowCount?: number | null;
  durationMs?: number | null;
  selfCorrected?: boolean;
  errorMessage?: string | null;
}): Promise<void> {
  const db = await getDb();
  db.run(
    'INSERT INTO _app_history (prompt, sql_text, dialect, role, status, row_count, duration_ms, self_corrected, error_message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      entry.prompt,
      entry.sql,
      entry.dialect,
      entry.role,
      entry.status,
      entry.rowCount ?? null,
      entry.durationMs ?? null,
      entry.selfCorrected ? 1 : 0,
      entry.errorMessage ?? null,
      new Date().toISOString(),
    ],
  );
}

export async function listQueryHistory(limit = 50): Promise<QueryHistoryEntry[]> {
  const db = await getDb();
  const res = db.exec(
    `SELECT id, prompt, sql_text, dialect, role, status, row_count, duration_ms, self_corrected, error_message, created_at FROM _app_history ORDER BY id DESC LIMIT ${Math.min(Math.max(1, Math.floor(limit)), 200)}`,
  );
  if (!res.length) return [];
  return res[0].values.map((r) => ({
    id: Number(r[0]),
    prompt: String(r[1]),
    sql: String(r[2]),
    dialect: String(r[3]) as SqlDialect,
    role: String(r[4]) as UserRole,
    status: String(r[5]) as QueryHistoryEntry['status'],
    rowCount: r[6] === null ? null : Number(r[6]),
    durationMs: r[7] === null ? null : Number(r[7]),
    selfCorrected: Number(r[8]) === 1,
    errorMessage: r[9] === null ? null : String(r[9]),
    createdAt: String(r[10]),
  }));
}

export async function clearQueryHistory(): Promise<void> {
  const db = await getDb();
  db.run('DELETE FROM _app_history');
}
