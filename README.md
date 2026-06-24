# 🗺️ HackMap

**Auto-discover the hackathons worth your time.** HackMap scrapes Devpost & Unstop, deduplicates and structures every listing, then uses Claude to rank hackathons by how well they fit *you* — your tracks, your city, your goals. Free, open-source, and built by a student who got tired of doom-scrolling hackathon listings.

![Node](https://img.shields.io/badge/Node.js-18+-339933?logo=node.js&logoColor=white)
![Claude](https://img.shields.io/badge/AI-Claude%20(Anthropic)-d97757)
![SQLite](https://img.shields.io/badge/DB-SQLite-003B57?logo=sqlite&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-blue)

---

## 📌 Project Overview

HackMap is an **autonomous hackathon-discovery pipeline**. It runs on a schedule, scrapes multiple hackathon platforms, normalizes messy listings into clean structured records, removes duplicates across sources, and then asks an LLM to score each event against a personal relevance profile. The best matches surface on a lightweight dashboard and can be pushed to your inbox.

Think of it as a **personal hackathon scout** that never sleeps.

## ❗ Problem Statement

Hackathons are scattered across Devpost, Unstop, Twitter/X, and LinkedIn. There's no single place to see *all* of them, and even when you find a list, it's noise: expired events, wrong city, irrelevant tracks, duplicate cross-posts. Students waste hours every week filtering listings by hand — and still miss the good ones.

## 💡 Solution

A scheduled, AI-assisted pipeline that does the filtering for you:

1. **Scrape** — pull listings from Devpost & Unstop (plus experimental Twitter/LinkedIn collectors) with Puppeteer.
2. **Extract & Normalize** — turn raw HTML into structured records (title, dates, location, mode, tracks, prizes).
3. **Deduplicate** — collapse the same hackathon cross-posted on multiple platforms using fuzzy matching (Levenshtein + content hashing).
4. **Rank with AI** — Claude scores each event for *fit* against your tracks/city/goals and explains *why*.
5. **Surface** — a web dashboard lists the top matches; an optional email digest delivers them on a cron schedule.

## ✨ Features

- 🔎 **Multi-source scraping** — Devpost & Unstop collectors (extensible scraper interface for new sources)
- 🧠 **AI relevance ranking** — Claude scores fit and returns a human-readable reason per hackathon
- 🧹 **Cross-platform dedup** — fuzzy title matching + hashing so you never see the same event twice
- 🗃️ **Local-first storage** — SQLite via `better-sqlite3`, with an optional Supabase backend
- ⏰ **Scheduled runs** — `node-cron` keeps the dataset fresh automatically
- 📬 **Email digests** — Resend / Nodemailer integration for inbox delivery
- 📊 **Dashboard** — Express-served UI with a landing page and ranked results
- 🆓 **Free & open source** — bring your own API key and run it yourself

## 🏗️ Architecture

```
        ┌───────────── scrapers/ ─────────────┐
        │  devpost.js   unstop.js              │   (Puppeteer)
        │  twitter.js   linkedin.js (experimental)
        └──────────────────┬───────────────────┘
                           ▼
                  filters/extractor.js        → structured records
                  filters/dedup.js            → fuzzy + hash dedup
                  filters/relevance.js
                  filters/queryGen.js
                  filters/fitScorer.js  ──► ranker/ ──► Claude scores + explains
                           │
                           ▼
                     db/ (SQLite schema + storage)
                           │
              ┌────────────┴────────────┐
              ▼                         ▼
       dashboard/ (Express)      scheduler.js (node-cron)
        ranked web UI             → email digest (Resend/Nodemailer)
```

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js |
| AI | `@anthropic-ai/sdk` (Claude) |
| Scraping | Puppeteer |
| Storage | `better-sqlite3` (SQLite), Supabase (optional) |
| Scheduling | `node-cron` |
| Email | Resend, Nodemailer |
| Dedup | `fastest-levenshtein` + content hashing |
| Server | Express |

## ⚙️ Installation

```bash
git clone https://github.com/callmeharshh/hackmap.git
cd hackmap
npm install
cp .env.example .env      # add your ANTHROPIC_API_KEY and any optional keys
```

Configure your preferences (tracks, city, goals) in `config.json`.

## ▶️ Usage

```bash
npm run scrape      # run the scrape → extract → dedup → rank pipeline once
npm start           # run the default entry (index.js)
npm run dashboard   # start the Express dashboard
```

To run continuously, launch `scheduler.js` (node-cron) so the dataset refreshes and digests go out on a schedule.

## 🖼️ Screenshots

> _Add screenshots / GIFs here._
> - `docs/dashboard.png` — ranked hackathon dashboard
> - `docs/digest.png` — example email digest
> - `docs/ranking.png` — Claude's fit score + explanation for one event

## 🎥 Demo

> _Add a 60–90s demo video link here (Loom / YouTube)._ See [`demo-script.md`](./demo-script.md) for the recording script.

## 🗺️ Roadmap

- [ ] Stabilize Twitter/X & LinkedIn collectors
- [ ] User accounts + multiple saved profiles
- [ ] Hosted version (no setup, bring-your-own-key in the UI)
- [ ] "Why this matches you" expanded explanations + similar-event suggestions
- [ ] Calendar export (.ics) and Telegram/Discord delivery
- [ ] Deadline reminders

## 📚 Lessons Learned

- **Scraping is the easy 20%; normalization is the hard 80%.** The same hackathon looks completely different across Devpost and Unstop — most of the engineering went into the extract + dedup layer, not the scrapers.
- **LLMs are great rankers, bad parsers.** I learned to use deterministic code for extraction and reserve Claude for the subjective "is this a *good fit*" judgment, which kept token costs and hallucinations down.
- **Cron + SQLite is an underrated stack** for a one-person autonomous tool — no infra to babysit, runs anywhere.

## 📬 Contact

Built by **Harsh Agrawal** — [GitHub @callmeharshh](https://github.com/callmeharshh)
Open to AI / software engineering internships. Issues and PRs welcome.

---

> ⚖️ MIT licensed. Bring your own API keys; respect each platform's terms of service when scraping.
