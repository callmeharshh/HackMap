require('dotenv').config();
const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

const DB_PATH = process.env.DB_PATH || './data/hackathons.db';
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

let db;

function getDb() {
  if (!db) {
    const dir = path.dirname(DB_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');

    const schema = fs.readFileSync(SCHEMA_PATH, 'utf8');
    db.exec(schema);

    // migrations for existing DBs
    for (const col of ['location TEXT', 'team_size TEXT', 'ai_score INTEGER', 'ai_verdict TEXT', 'ai_reason TEXT']) {
      try { db.exec(`ALTER TABLE hackathons ADD COLUMN ${col}`); } catch {}
    }
    db.exec(`CREATE TABLE IF NOT EXISTS tokens (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      email      TEXT NOT NULL,
      token      TEXT UNIQUE NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      used       INTEGER DEFAULT 0
    )`);
  }
  return db;
}

function insertHackathon(data) {
  const stmt = getDb().prepare(`
    INSERT OR IGNORE INTO hackathons
      (title, source, source_url, url_hash, tracks, prize_money, start_date, end_date, deadline, location, team_size, raw_text)
    VALUES
      (@title, @source, @source_url, @url_hash, @tracks, @prize_money, @start_date, @end_date, @deadline, @location, @team_size, @raw_text)
  `);
  return stmt.run(data).changes > 0;
}

function getPending() {
  return getDb().prepare(`SELECT * FROM hackathons WHERE status = 'pending' ORDER BY scraped_at DESC`).all();
}

function updateStatus(id, status) {
  return getDb().prepare(`UPDATE hackathons SET status = ? WHERE id = ?`).run(status, id);
}

function getAll(filters = {}) {
  let query = `SELECT * FROM hackathons WHERE 1=1`;
  const params = [];

  if (filters.status) { query += ` AND status = ?`; params.push(filters.status); }
  if (filters.source) { query += ` AND source = ?`; params.push(filters.source); }
  if (filters.tracks) { query += ` AND tracks LIKE ?`; params.push(`%${filters.tracks}%`); }

  query += ` ORDER BY scraped_at DESC`;
  return getDb().prepare(query).all(...params);
}

function getStats() {
  const rows = getDb().prepare(`SELECT status, COUNT(*) as count FROM hackathons GROUP BY status`).all();
  const stats = { pending: 0, approved: 0, rejected: 0 };
  for (const r of rows) stats[r.status] = r.count;

  const lastRow = getDb().prepare(`SELECT MAX(scraped_at) as last FROM hackathons`).get();
  stats.lastScraped = lastRow?.last || null;
  return stats;
}

function getRecentTitles(windowDays = 7) {
  return getDb()
    .prepare(`SELECT id, title FROM hackathons WHERE scraped_at >= datetime('now', '-' || ? || ' days')`)
    .all(windowDays);
}

function urlHashExists(urlHash) {
  return !!getDb().prepare(`SELECT 1 FROM hackathons WHERE url_hash = ?`).get(urlHash);
}

function getSetting(key) {
  const row = getDb().prepare(`SELECT value FROM settings WHERE key = ?`).get(key);
  return row ? JSON.parse(row.value) : null;
}

function setSetting(key, value) {
  getDb().prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`).run(key, JSON.stringify(value));
}

function getUnranked(limit = 50) {
  return getDb()
    .prepare(`SELECT * FROM hackathons WHERE status = 'pending' AND ai_score IS NULL LIMIT ?`)
    .all(limit);
}

function updateAiScore(id, { ai_score, ai_verdict, ai_reason }) {
  return getDb()
    .prepare(`UPDATE hackathons SET ai_score = ?, ai_verdict = ?, ai_reason = ? WHERE id = ?`)
    .run(ai_score ?? null, ai_verdict ?? null, ai_reason ?? null, id);
}

function insertToken(email, token) {
  return getDb().prepare('INSERT INTO tokens (email, token) VALUES (?, ?)').run(email, token);
}

function getToken(token) {
  return getDb().prepare('SELECT * FROM tokens WHERE token = ?').get(token);
}

function markTokenUsed(token) {
  return getDb().prepare('UPDATE tokens SET used = 1 WHERE token = ?').run(token);
}

module.exports = { insertHackathon, getPending, updateStatus, getAll, getStats, getRecentTitles, urlHashExists, getSetting, setSetting, getUnranked, updateAiScore, insertToken, getToken, markTokenUsed };
