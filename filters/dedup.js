const { distance } = require('fastest-levenshtein');
const { hashUrl } = require('../utils/hash');
const { urlHashExists, getRecentTitles } = require('../db/storage');

const TITLE_DISTANCE_THRESHOLD = 10;

function dedup(items) {
  const results = [];
  const seenHashes = new Set();
  const seenTitles = [];

  const recentTitles = getRecentTitles(7);
  for (const row of recentTitles) {
    seenTitles.push(row.title.toLowerCase());
  }

  for (const item of items) {
    if (!item.url) {
      console.log(`[dedup] skipping item with no URL: "${item.title}"`);
      continue;
    }

    const urlHash = hashUrl(item.url);

    if (seenHashes.has(urlHash)) {
      console.log(`[dedup] duplicate URL in batch: "${item.url}"`);
      continue;
    }

    if (urlHashExists(urlHash)) {
      console.log(`[dedup] already in DB (URL hash): "${item.url}"`);
      continue;
    }

    const titleLower = (item.title || '').toLowerCase();
    const isTitleDupe = seenTitles.some(t => distance(t, titleLower) < TITLE_DISTANCE_THRESHOLD);
    if (isTitleDupe) {
      console.log(`[dedup] fuzzy title duplicate: "${item.title}"`);
      continue;
    }

    seenHashes.add(urlHash);
    seenTitles.push(titleLower);
    results.push({ ...item, url_hash: urlHash });
  }

  return results;
}

module.exports = { dedup };
