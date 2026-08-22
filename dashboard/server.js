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
      const proto = req.get('x-forwarded-proto') || req.protocol;
      const magicLink = `${proto}://${req.get('host')}/access?token=${token}`;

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

// --- profile ---
app.get('/api/profile', async (req, res) => {
  const email = req.query.email;
  if (!email) return res.status(400).json({ error: 'email required' });
  const sb = getSupabase();
  const { data, error } = await sb
    .from('profiles')
    .select('*')
    .eq('email', email)
    .single();
  if (error) return res.json({ profile: null });
  res.json({ profile: data });
});

app.post('/api/profile', async (req, res) => {
  const { email, username, skills, tracks, goal,
          experience, availability, city, team_status } = req.body;
  if (!email) return res.status(400).json({ error: 'email required' });
  const sb = getSupabase();
  const { data, error } = await sb
    .from('profiles')
    .upsert({ email, username, skills, tracks, goal,
              experience, availability, city, team_status,
              updated_at: new Date().toISOString() })
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });
  res.json({ success: true, profile: data });
});

app.get('/api/profile/card/:username', async (req, res) => {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('profiles')
    .select('username, skills, tracks, goal, city, created_at')
    .eq('username', req.params.username)
    .single();
  if (error || !data) return res.status(404).json({ error: 'not found' });
  res.json({ card: data });
});

// --- AI fit scores ---
app.get('/api/fit-scores', async (req, res) => {
  const { email } = req.query;
  if (!email) return res.status(400).json({ error: 'email required' });
  try {
    const sb = getSupabase();
    const { data: profile } = await sb.from('profiles').select('*').eq('email', email).single();
    if (!profile) return res.json({ scores: [], no_profile: true });
    const hackathons = getAll({ status: 'pending' });
    if (!hackathons.length) return res.json({ scores: [] });
    const { batchScoreFit } = require('../filters/fitScorer');
    const scores = await batchScoreFit(profile, hackathons);
    res.json({ scores });
  } catch (err) {
    console.error('[fit-scores]', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/weekly-digest', async (req, res) => {
  const { email } = req.query;
  if (!email) return res.status(400).json({ error: 'email required' });
  try {
    const sb = getSupabase();
    const { data: profile } = await sb.from('profiles').select('*').eq('email', email).single();
    if (!profile) return res.json({ digest: [], no_profile: true });
    const hackathons = getAll({ status: 'pending' });
    if (!hackathons.length) return res.json({ digest: [] });
    const { getWeeklyDigest } = require('../filters/fitScorer');
    const digest = await getWeeklyDigest(profile, hackathons);
    res.json({ digest });
  } catch (err) {
    console.error('[weekly-digest]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// --- public profile card ---
app.get('/profile/:username', async (req, res) => {
  try {
    const sb = getSupabase();
    const { data, error } = await sb
      .from('profiles')
      .select('username, skills, tracks, goal, city, experience, created_at')
      .eq('username', req.params.username)
      .single();
    if (error || !data) return res.status(404).send('<!DOCTYPE html><html><body style="background:#0a0a0a;color:#888;font-family:monospace;padding:40px;text-align:center"><p>Profile not found</p><br><a href="/" style="color:#c8f135">← HackMap</a></body></html>');
    const { generateProfileTagline } = require('../filters/fitScorer');
    const tagline = await generateProfileTagline(data);
    const skillList = (data.skills || '').split(',').map(s => s.trim()).filter(Boolean);
    const trackList = (data.tracks || '').split(',').map(t => t.trim()).filter(Boolean);
    const appUrl = process.env.APP_URL || 'http://localhost:3000';
    const escHtml = s => String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    res.send(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>@${escHtml(data.username)} — HackMap Builder Card</title>
<meta property="og:title" content="@${escHtml(data.username)} on HackMap"/>
<meta property="og:description" content="${escHtml(tagline)}"/>
<link href="https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{background:#0a0a0a;color:#f5f2eb;font-family:'Space Mono',monospace;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;gap:16px}
.card{background:#111;border:1px solid rgba(200,241,53,0.4);border-radius:12px;padding:32px;width:100%;max-width:440px}
.card-hdr{display:flex;justify-content:space-between;align-items:center;margin-bottom:24px;padding-bottom:16px;border-bottom:1px solid #1e1e1e}
.c-logo{color:#c8f135;font-size:12px;font-weight:700;letter-spacing:0.1em}
.c-label{color:#444;font-size:9px;letter-spacing:0.15em;text-transform:uppercase}
.username{font-size:24px;font-weight:700;color:#c8f135;margin-bottom:4px}
.c-city{font-size:11px;color:#555;margin-bottom:20px}
.sec-lbl{font-size:9px;color:#333;text-transform:uppercase;letter-spacing:0.12em;margin-bottom:6px}
.tags{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:16px}
.skill-tag{background:rgba(200,241,53,0.06);color:#c8f135;border:1px solid rgba(200,241,53,0.2);padding:3px 9px;border-radius:4px;font-size:10px}
.track-tag{background:rgba(59,130,246,0.08);color:#3b82f6;border:1px solid rgba(59,130,246,0.2);padding:3px 9px;border-radius:4px;font-size:10px}
.meta-row{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:20px}
.meta-item{font-size:10px;color:#555}
.tagline-box{background:rgba(200,241,53,0.04);border:1px solid rgba(200,241,53,0.12);border-radius:8px;padding:12px 16px;color:#c8f135;font-size:12px;margin-bottom:24px;font-style:italic}
.btns{display:flex;gap:8px}
.btn-s{flex:1;height:36px;border-radius:6px;font-family:'Space Mono',monospace;font-size:10px;font-weight:700;cursor:pointer;border:1px solid;background:transparent;display:flex;align-items:center;justify-content:center;text-decoration:none;transition:background 0.15s}
.btn-tw{color:#1d9bf0;border-color:rgba(29,155,240,0.35)}
.btn-tw:hover{background:rgba(29,155,240,0.08)}
.btn-cp{color:#666;border-color:#222}
.btn-cp:hover{color:#f5f2eb;border-color:#444}
.footer a{color:#333;font-size:10px;text-decoration:none}
.footer a:hover{color:#888}
</style>
</head><body>
<div class="card">
  <div class="card-hdr">
    <span class="c-logo">🗺️ HACKMAP</span>
    <span class="c-label">Builder Card</span>
  </div>
  <div class="username">@${escHtml(data.username)}</div>
  ${data.city ? `<div class="c-city">📍 ${escHtml(data.city)}</div>` : '<div style="margin-bottom:20px"></div>'}
  ${skillList.length ? `<div class="sec-lbl">Skills</div><div class="tags">${skillList.map(s=>`<span class="skill-tag">${escHtml(s)}</span>`).join('')}</div>` : ''}
  ${trackList.length ? `<div class="sec-lbl">Tracks</div><div class="tags">${trackList.map(t=>`<span class="track-tag">${escHtml(t)}</span>`).join('')}</div>` : ''}
  <div class="meta-row">
    ${data.goal ? `<span class="meta-item">🎯 ${escHtml(data.goal)}</span>` : ''}
    ${data.experience ? `<span class="meta-item">⚡ ${escHtml(data.experience)}</span>` : ''}
  </div>
  <div class="tagline-box">"${escHtml(tagline)}"</div>
  <div class="btns">
    <a href="https://twitter.com/intent/tweet?text=${encodeURIComponent(`I'm a builder on HackMap 🗺️\n"${tagline}"\n\n${appUrl}/profile/${data.username}`)}" target="_blank" class="btn-s btn-tw">Share on Twitter ↗</a>
    <button onclick="navigator.clipboard.writeText(window.location.href).then(()=>{this.textContent='Copied!';setTimeout(()=>{this.textContent='Copy Link'},1500)})" class="btn-s btn-cp">Copy Link</button>
  </div>
</div>
<div class="footer"><a href="${appUrl}">Join HackMap →</a></div>
</body></html>`);
  } catch (err) {
    console.error('[profile-card]', err.message);
    res.status(500).send('<!DOCTYPE html><html><body style="background:#0a0a0a;color:#888;font-family:monospace;padding:40px">Error loading profile</body></html>');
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

  // Must set localStorage from client-side JS before navigating to dashboard,
  // because the dashboard auth guard runs synchronously on load.
  res.send(`<!DOCTYPE html>
<html><head><meta charset="UTF-8"></head>
<body>
<script>
  localStorage.setItem('hackmap_token', 'granted');
  localStorage.setItem('hackmap_email', ${JSON.stringify(record.email)});
  window.location.replace('/dashboard');
</script>
</body></html>`);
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
