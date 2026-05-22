CREATE TABLE IF NOT EXISTS hackathons (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT NOT NULL,
  source      TEXT NOT NULL,
  source_url  TEXT UNIQUE NOT NULL,
  url_hash    TEXT NOT NULL,
  tracks      TEXT,
  prize_money TEXT,
  start_date  TEXT,
  end_date    TEXT,
  deadline    TEXT,
  location    TEXT,
  team_size   TEXT,
  status      TEXT NOT NULL DEFAULT 'pending',
  scraped_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  raw_text    TEXT,
  ai_score    INTEGER,
  ai_verdict  TEXT,
  ai_reason   TEXT
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE INDEX IF NOT EXISTS idx_status ON hackathons(status);
CREATE INDEX IF NOT EXISTS idx_url_hash ON hackathons(url_hash);
CREATE INDEX IF NOT EXISTS idx_scraped_at ON hackathons(scraped_at);

CREATE TABLE IF NOT EXISTS tokens (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  email      TEXT NOT NULL,
  token      TEXT UNIQUE NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  used       INTEGER DEFAULT 0
);
