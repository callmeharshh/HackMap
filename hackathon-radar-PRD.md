# PRD: Hackathon Radar
**Version:** 1.0  
**Type:** AI-native automation tool  
**Target:** Personal use → open source / SaaS  

---

## 1. Overview

Hackathon Radar is an automated scraping and curation system that monitors LinkedIn and Twitter/X for hackathon announcements, filters relevant ones, deduplicates, stores structured data, and presents them in a lightweight review dashboard.

**Why this exists:** Manually tracking hackathons across platforms is fragmented and time-consuming. This tool automates discovery and surfaces only high-signal opportunities.

---

## 2. Goals

- Auto-discover hackathons from LinkedIn and Twitter/X every 2 days
- Filter to relevant domains: AI, Web3, Robotics, Climate Tech, HealthTech
- Eliminate duplicate entries across sources
- Store structured hackathon records
- Provide a simple dashboard to review, approve, or reject entries

---

## 3. Non-Goals

- No user authentication / multi-user support (v1)
- No email notifications (v1)
- No mobile app
- No scraping of registration forms or external hackathon sites
- No AI-generated summaries (v1)

---

## 4. Tech Stack

| Layer | Choice | Reason |
|---|---|---|
| Runtime | Node.js 20+ | Native Puppeteer support |
| Scraping | Puppeteer | Best headless browser for LinkedIn/X |
| Database | SQLite (local) | Zero config, file-based, portable |
| Scheduler | node-cron | In-process, simple cron syntax |
| Dashboard | Express + plain HTML | Fast to ship, no framework needed |
| Dedup | URL hash + title similarity | Covers 95% of duplicate cases |
| Config | dotenv | Credentials and settings isolation |

---

## 5. Folder Structure

```
hackathon-radar/
├── scrapers/
│   ├── linkedin.js        # LinkedIn scraper
│   └── twitter.js         # Twitter/X scraper
├── filters/
│   ├── relevance.js       # Domain keyword filter
│   └── dedup.js           # Deduplication logic
├── db/
│   ├── storage.js         # SQLite read/write helpers
│   └── schema.sql         # Table definitions
├── dashboard/
│   ├── server.js          # Express server
│   └── public/
│       └── index.html     # Review UI
├── utils/
│   └── hash.js            # URL/title hashing utility
├── scheduler.js           # Cron job setup
├── index.js               # Entry point
├── .env.example           # Env variable template
├── .gitignore
└── package.json
```

---

## 6. Data Model

### Table: `hackathons`

| Column | Type | Description |
|---|---|---|
| `id` | INTEGER PRIMARY KEY | Auto-increment |
| `title` | TEXT | Hackathon name |
| `source` | TEXT | `linkedin` or `twitter` |
| `source_url` | TEXT UNIQUE | Original post/announcement URL |
| `url_hash` | TEXT | MD5 of source_url for dedup |
| `tracks` | TEXT | Comma-separated: AI, Web3, etc. |
| `prize_money` | TEXT | Raw prize string (e.g. "$10,000") |
| `start_date` | TEXT | ISO date or raw string |
| `end_date` | TEXT | ISO date or raw string |
| `deadline` | TEXT | Registration deadline if available |
| `status` | TEXT | `pending`, `approved`, `rejected` |
| `scraped_at` | DATETIME | When record was created |
| `raw_text` | TEXT | Full raw scraped content |

---

## 7. Feature Specifications

### 7.1 Scraper: LinkedIn

- Target: LinkedIn search results for queries like `"hackathon 2025"`, `"AI hackathon"`, `"Web3 hackathon"`
- Use Puppeteer in headless mode
- Scroll to load dynamic content
- Extract: post text, poster name, post URL, post date
- Handle: login wall (use session cookies from `.env`)
- Output: raw array of post objects

### 7.2 Scraper: Twitter/X

- Target: Twitter search for `hackathon filter:links`, `AI hackathon`, `Web3 hackathon`
- Use Puppeteer headless
- Extract: tweet text, tweet URL, author handle, timestamp
- Handle: login wall (use session cookies from `.env`)
- Output: raw array of tweet objects

### 7.3 Relevance Filter

- Input: array of raw scraped items
- Logic: keyword match against `tracks` list
- Keywords: `hackathon`, `hack`, `buildathon`, plus domain terms:
  - AI: `AI`, `machine learning`, `LLM`, `GPT`, `artificial intelligence`
  - Web3: `web3`, `blockchain`, `crypto`, `NFT`, `solidity`, `DeFi`
  - Robotics: `robotics`, `robot`, `hardware`, `embedded`
  - Climate: `climate`, `sustainability`, `green tech`, `energy`
  - Health: `healthtech`, `medtech`, `biotech`, `health`
- Rule: item must contain `hackathon` (or synonym) + at least one domain keyword
- Output: filtered array

### 7.4 Deduplication

- Primary: check `url_hash` against existing DB records
- Secondary: fuzzy title match (Levenshtein distance < 10) within same 7-day window
- If duplicate found: skip insert, log it
- Output: deduplicated array ready for DB insert

### 7.5 Storage

- SQLite file: `./data/hackathons.db`
- On each scrape run: insert new records with `status = 'pending'`
- Expose helper functions:
  - `insertHackathon(data)`
  - `getPending()`
  - `updateStatus(id, status)`
  - `getAll(filters)`

### 7.6 Scheduler

- Run every alternate day at 9:00 AM
- cron expression: `0 9 */2 * *`
- On run: trigger both scrapers → filter → dedup → store
- Log run start/end/count to console

### 7.7 Dashboard

- Route: `GET /` → shows all `pending` hackathons
- Each card shows:
  - Title
  - Source (LinkedIn / Twitter)
  - Tracks
  - Prize money
  - Dates / Deadline
  - Source link (opens in new tab)
  - Approve ✅ / Reject ❌ buttons
- Route: `GET /approved` → shows approved hackathons
- Route: `POST /update-status` → updates status in DB
- No CSS framework — plain HTML + inline styles is fine for v1

---

## 8. Environment Variables (`.env`)

```
LINKEDIN_COOKIES=<JSON string of session cookies>
TWITTER_COOKIES=<JSON string of session cookies>
PORT=3000
DB_PATH=./data/hackathons.db
SCRAPE_HEADLESS=true
```

---

## 9. Milestones & Phases

### Phase 1 — Environment + Puppeteer Sanity Check
- Setup folder structure
- Install dependencies
- Confirm Puppeteer launches and visits a URL
- **Done when:** `node index.js` prints a page title

### Phase 2 — LinkedIn Scraper (raw data)
- Implement `scrapers/linkedin.js`
- Use session cookies to bypass login
- Extract post text + URL from search results
- **Done when:** Returns array of 5+ raw posts

### Phase 3 — Twitter/X Scraper (raw data)
- Implement `scrapers/twitter.js`
- Same cookie-based auth approach
- **Done when:** Returns array of 5+ raw tweets

### Phase 4 — Relevance Filter + Dedup
- Implement `filters/relevance.js`
- Implement `filters/dedup.js`
- **Done when:** Noisy data goes in, only hackathons come out, no dupes

### Phase 5 — SQLite Storage
- Create `db/schema.sql`
- Implement `db/storage.js`
- Wire scrapers → filters → DB
- **Done when:** DB file has real records after a scrape run

### Phase 6 — Scheduler
- Implement `scheduler.js` with node-cron
- **Done when:** Cron runs on schedule and populates DB

### Phase 7 — Dashboard
- Implement `dashboard/server.js` + `public/index.html`
- **Done when:** Can view pending hackathons and approve/reject via browser

---

## 10. Dependencies

```json
{
  "dependencies": {
    "puppeteer": "^21.0.0",
    "better-sqlite3": "^9.0.0",
    "node-cron": "^3.0.0",
    "express": "^4.18.0",
    "dotenv": "^16.0.0",
    "fastest-levenshtein": "^1.0.16"
  }
}
```

---

## 11. Constraints & Risks

| Risk | Mitigation |
|---|---|
| LinkedIn/X blocks scraper | Rotate user-agent, add human-like delays (1-3s between actions) |
| Session cookies expire | Store cookies in `.env`, re-login manually if needed |
| False positives in filter | Tune keyword list after first scrape run |
| Puppeteer RAM usage | Run headless, close browser after each scrape |
| Duplicate detection misses | Log all skipped items for manual review |

---

## 12. Future Scope (v2+)

- Add more sources: Devpost, Unstop, HackerEarth, Discord
- Auto-extract prize/date using an LLM (Claude API call on raw text)
- Email digest of approved hackathons
- Public web app with user submissions
- Chrome extension for one-click hackathon saving

---

## 13. Success Metrics (v1)

- Scraper runs without crashing for 2 weeks straight
- 80%+ of records are genuine hackathons (not false positives)
- Zero duplicate records in DB after 5 scrape runs
- Dashboard loads in under 1 second
