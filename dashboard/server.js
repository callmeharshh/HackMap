require('dotenv').config();
const express = require('express');
const fs    = require('fs');
const path  = require('path');
const { createClient } = require('@supabase/supabase-js');

let _supabase;
function getSupabase() {
  if (!_supabase) {
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY)
      throw new Error('SUPABASE_URL / SUPABASE_ANON_KEY not set in .env');
    _supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY);
  }
  return _supabase;
}
const crypto = require('crypto');
const { getPending, getAll, updateStatus, getStats, insertToken, getToken, markTokenUsed } = require('../db/storage');

const CONFIG_PATH = path.join(__dirname, '..', 'config.json');
const { runScrape, isScraping } = require('../scrape');
const emitter = require('../utils/emitter');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, 'public'), { index: false }));

// --- stats ---
app.get('/api/stats', (req, res) => {
  res.json(getStats());
});

// --- hackathons list ---
app.get('/api/hackathons', (req, res) => {
  const status   = (req.query.status   || '').trim();
  const source   = (req.query.source   || '').trim();
  const tracks   = (req.query.tracks   || '').trim();
  const location = (req.query.location || '').trim();
  const city     = (req.query.city     || '').trim();

  const filters = {};
  if (status) filters.status = status;
  if (source) filters.source = source;

  let rows = getAll(filters);

  if (tracks) {
    rows = rows.filter(r =>
      (r.tracks || '').split(',').map(t => t.trim()).includes(tracks)
    );
  }

  if (location) {
    const q = location.toLowerCase();
    rows = rows.filter(r =>
      (r.title    || '').toLowerCase().includes(q) ||
      (r.raw_text || '').toLowerCase().includes(q) ||
      (r.location || '').toLowerCase().includes(q)
    );
  }

  if (city) {
    const q = city.toLowerCase();
    rows = rows.filter(r =>
      (r.title    || '').toLowerCase().includes(q) ||
      (r.raw_text || '').toLowerCase().includes(q) ||
      (r.location || '').toLowerCase().includes(q)
    );
  }

  res.json(rows);
});

// --- status update ---
app.post('/api/update-status', (req, res) => {
  const { id, status } = req.body;
  if (!id || !['pending', 'approved', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'Invalid id or status' });
  }
  updateStatus(Number(id), status);
  res.json({ ok: true });
});

// --- preferences ---
app.get('/api/preferences', (req, res) => {
  try { res.json(JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'))); }
  catch { res.json({}); }
});

app.post('/api/preferences', (req, res) => {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(req.body, null, 2));
  res.json({ ok: true });
});

// --- live scrape via SSE ---
let lastScrape = 0;
const SCRAPE_COOLDOWN = 7200000; // 2 hours

app.get('/api/scrape', async (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  const send = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);

  if (Date.now() - lastScrape < SCRAPE_COOLDOWN) {
    const remaining = Math.ceil((SCRAPE_COOLDOWN - (Date.now() - lastScrape)) / 60000);
    send({ type: 'error', message: `Scrape cooldown active — try again in ${remaining} min` });
    return res.end();
  }

  if (isScraping()) {
    send({ type: 'error', message: 'A scrape is already in progress' });
    return res.end();
  }

  lastScrape = Date.now();

  const onProgress = (msg) => send({ type: 'log', message: msg });
  emitter.on('progress', onProgress);

  try {
    const count = await runScrape();
    send({ type: 'done', count });
    // rank new items in background — don't await so SSE closes cleanly
    require('../ranker').runRanker().catch(err => console.error('[ranker]', err.message));
  } catch (err) {
    send({ type: 'error', message: err.message });
  } finally {
    emitter.off('progress', onProgress);
    res.end();
  }
});

// --- CSV export ---
app.get('/api/export.csv', (req, res) => {
  const rows = getAll({ status: 'approved' });
  const cols = ['id', 'title', 'source', 'tracks', 'location', 'team_size', 'prize_money', 'start_date', 'end_date', 'deadline', 'source_url', 'scraped_at'];

  const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [cols.join(','), ...rows.map(r => cols.map(c => escape(r[c])).join(','))].join('\n');

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="hackathons.csv"');
  res.send(csv);
});

// --- waitlist ---
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

app.post('/api/waitlist', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ success: false, message: 'invalid_email' });
  }
  try {
    const sb = getSupabase();
    const { error } = await sb.from('waitlist').insert({ email });
    if (error) {
      if (error.code === '23505') return res.json({ success: false, message: 'already_registered' });
      throw error;
    }
    // count separately, don't let it crash the response
    let count = 0;
    try {
      const { count: c } = await sb
        .from('waitlist')
        .select('*', { count: 'exact', head: true });
      count = c || 0;
    } catch (_) {}

    res.json({ success: true, count });

    if (process.env.RESEND_API_KEY) {
      const { Resend } = require('resend');
      const resend = new Resend(process.env.RESEND_API_KEY);

      // magic link
      const token = crypto.randomBytes(32).toString('hex');
      insertToken(email, token);
      const magicLink = `${process.env.APP_URL || 'http://localhost:3000'}/access?token=${token}`;

      resend.emails.send({
        from: 'HackMap <onboarding@resend.dev>',
        to: email,
        subject: '🗺️ Your HackMap access link',
        html: `
          <div style="font-family:monospace;background:#0a0a0a;color:#f5f2eb;padding:40px;border-radius:8px">
            <h2 style="color:#c8f135">You're on HackMap 🔥</h2>
            <p>Click below to access your hackathon dashboard:</p>
            <a href="${magicLink}"
               style="display:inline-block;background:#c8f135;color:#0a0a0a;padding:12px 24px;
                      border-radius:6px;text-decoration:none;font-weight:700;margin:16px 0">
              Access HackMap →
            </a>
            <p style="color:#888;font-size:12px">This link is single-use. Bookmark your dashboard after logging in.</p>
          </div>
        `,
      }).catch(err => console.error('[magic-link]', err.message));

      // admin notification
      if (process.env.NOTIFICATION_EMAIL) {
        resend.emails.send({
          from: 'HackMap <onboarding@resend.dev>',
          to: process.env.NOTIFICATION_EMAIL,
          subject: '🔥 New HackMap signup',
          text: `New signup: ${email}\nTotal waitlist: ${count}`,
        }).catch(err => console.error('[resend]', err.message));
      }
    }
  } catch (err) {
    console.error('[waitlist]', err.message);
    res.status(500).json({ success: false, message: 'error' });
  }
});

app.get('/api/waitlist/count', async (req, res) => {
  try {
    const sb = getSupabase();
    const { count, error } = await sb.from('waitlist').select('*', { count: 'exact', head: true });
    if (error) throw error;
    res.json({ count: count || 0 });
  } catch (err) {
    console.error('[waitlist/count]', err.message);
    res.json({ count: 0 });
  }
});

// --- landing page ---
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'landing.html'));
});

// --- dashboard ---
app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// --- magic link access ---
app.get('/access', (req, res) => {
  const { token } = req.query;
  if (!token) return res.redirect('/?error=invalid');

  const record = getToken(token);
  if (!record) return res.redirect('/?error=invalid');
  if (record.used === 1) return res.redirect('/?error=expired');

  markTokenUsed(token);
  res.redirect('/');
});

// --- SPA fallback ---
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

function startDashboard() {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[dashboard] running at http://localhost:${PORT}`);
  });
}

module.exports = { startDashboard };
