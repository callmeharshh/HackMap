require('dotenv').config();
const { scrapeDevpost }    = require('./scrapers/devpost');
const { scrapeUnstop }     = require('./scrapers/unstop');
const { dedup }            = require('./filters/dedup');
const { extractStructured } = require('./filters/extractor');
const { insertHackathon }  = require('./db/storage');
const emitter              = require('./utils/emitter');

let scraping = false;

function isScraping() { return scraping; }

function log(msg) {
  console.log(msg);
  emitter.emit('progress', msg);
}

async function enrichSequentially(items) {
  const results = [];
  for (const item of items) {
    const enriched = await extractStructured(item);
    results.push(enriched);
    await new Promise(r => setTimeout(r, 13000)); // 13s = stay under 5/min
  }
  return results;
}

async function runScrape() {
  if (scraping) throw new Error('A scrape is already in progress');
  scraping = true;

  let count = 0;
  try {
    log('[scrape] starting...');

    const [devpostResults, unstopResults] = await Promise.allSettled([
      scrapeDevpost(),
      scrapeUnstop(),
    ]);

    if (devpostResults.status === 'rejected') log(`[scrape] Devpost failed: ${devpostResults.reason.message}`);
    if (unstopResults.status  === 'rejected') log(`[scrape] Unstop failed: ${unstopResults.reason.message}`);

    const raw = [
      ...(devpostResults.status === 'fulfilled' ? devpostResults.value : []),
      ...(unstopResults.status  === 'fulfilled' ? unstopResults.value  : []),
    // dedup expects item.url — normalize source_url → url
    ].map(item => ({ ...item, url: item.url || item.source_url }));

    log(`[scrape] raw: ${raw.length}`);

    const deduped = dedup(raw);
    log(`[scrape] after dedup: ${deduped.length}`);

    log('[scrape] enriching with AI extraction...');
    const enriched = await enrichSequentially(deduped);
    log(`[scrape] after enrichment: ${enriched.length}`);

    for (const item of enriched) {
      const inserted = insertHackathon({
        title:       item.title,
        source:      item.source,
        source_url:  item.source_url || item.url,
        url_hash:    item.url_hash,
        tracks:      typeof item.tracks === 'string' ? item.tracks : (item.tracks || []).join(', '),
        prize_money: item.prize_money || null,
        start_date:  item.start_date  || null,
        end_date:    item.end_date    || null,
        deadline:    item.deadline    || null,
        location:    item.location    || null,
        team_size:   item.teamSize    || null,
        raw_text:    item.raw_text    || item.text || null,
      });
      if (inserted) count++;
    }

    log(`[scrape] stored: ${count} new hackathons`);
  } finally {
    scraping = false;
  }

  return count;
}

module.exports = { runScrape, isScraping };
