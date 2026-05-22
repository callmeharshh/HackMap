require('dotenv').config();
const Anthropic = require('@anthropic-ai/sdk');

async function generateQueries(tracks = [], city = '') {
  const locationStr = city ? `in or near ${city}` : 'globally or online';
  const trackStr = tracks.length ? tracks.join(', ') : 'AI, Web3, Robotics, Climate, HealthTech';

  const prompt = `Generate 8 unique Twitter/LinkedIn search queries to find ACTIVE hackathon announcements in 2026 for these tracks: ${trackStr}, ${locationStr}.

Rules:
- Each query must be specific enough to find real announcements
- Mix different angles: registration open, prize money, team formation, deadline
- Do NOT use generic single words like "hackathon" alone
- Return ONLY a JSON array of strings, no explanation

Example format: ["AI hackathon registration open 2026", "Web3 buildathon prize $10000"]`;

  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const response = await client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 300,
    messages: [{ role: 'user', content: prompt }],
  });

  const raw = response.content[0].text.trim();
  const clean = raw.replace(/^```json?\s*/i, '').replace(/```\s*$/, '').trim();
  try {
    const queries = JSON.parse(clean);
    console.log('[queryGen] generated:', queries);
    return queries;
  } catch {
    console.error('[queryGen] parse failed, using fallback');
    return ['hackathon registration open 2026', 'buildathon prize money 2026'];
  }
}

module.exports = { generateQueries };
