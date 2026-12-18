-- 金额按“分”存成整数。仅在 HTTP 边界将其转换为元。
CREATE TABLE companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  contact TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  industry TEXT NOT NULL,
  color TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  createdAt TEXT NOT NULL
) STRICT;

CREATE TABLE deals (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  companyId TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  amountCents INTEGER NOT NULL CHECK (amountCents BETWEEN 0 AND 99999999999999),
  stage TEXT NOT NULL CHECK (stage IN ('lead', 'qualified', 'proposal', 'won', 'lost')),
  owner TEXT NOT NULL,
  dueDate TEXT NOT NULL,
  source TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
) STRICT;
CREATE INDEX deals_company ON deals(companyId);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  dealId TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  dueDate TEXT NOT NULL,
  done INTEGER NOT NULL CHECK (done IN (0, 1)),
  version INTEGER NOT NULL CHECK (version >= 1),
  createdAt TEXT NOT NULL
) STRICT;
CREATE INDEX tasks_deal ON tasks(dealId);

CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  dealId TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  createdAt TEXT NOT NULL
) STRICT;
CREATE INDEX notes_deal ON notes(dealId);

CREATE TABLE events (
  id TEXT PRIMARY KEY,
  dealId TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  createdAt TEXT NOT NULL
) STRICT;
CREATE INDEX events_deal ON events(dealId);

PRAGMA user_version = 1;
