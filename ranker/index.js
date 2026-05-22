require('dotenv').config();
const { rankHackathon } = require('./rank');
const { getUnranked, updateAiScore } = require('../db/storage');

const RATE_LIMIT_MS = 600; // ~100 req/min ceiling

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function runRanker() {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.warn('[ranker] ANTHROPIC_API_KEY not set — skipping ranking');
    return 0;
  }

  const unranked = getUnranked();
  if (!unranked.length) {
    console.log('[ranker] all hackathons already ranked');
    return 0;
  }

  console.log(`[ranker] scoring ${unranked.length} hackathon(s)...`);
  let scored = 0;

  for (const h of unranked) {
    try {
      const scores = await rankHackathon(h);
      updateAiScore(h.id, scores);
      console.log(`[ranker] id=${h.id} → ${scores.ai_score}/10 "${scores.ai_verdict}"`);
      scored++;
    } catch (err) {
      console.error(`[ranker] failed id=${h.id}: ${err.message}`);
      // Mark as attempted so we don't retry on every cycle
      updateAiScore(h.id, { ai_score: null, ai_verdict: null, ai_reason: null });
    }
    await sleep(RATE_LIMIT_MS);
  }

  console.log(`[ranker] done — ${scored}/${unranked.length} scored`);
  return scored;
}

module.exports = { runRanker };
