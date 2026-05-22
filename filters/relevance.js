require('dotenv').config();
const Anthropic = require('@anthropic-ai/sdk');

const DOMAIN_KEYWORDS = {
  AI:       [' ai ', ' ai,', ' ai.', ' ai!', ' ai:', 'machine learning', 'llm', 'gpt', 'artificial intelligence', 'deep learning', 'neural network', 'nlp', 'generative ai', 'gen ai', 'ml model'],
  Web3:     ['web3', 'blockchain', 'crypto', 'solidity', 'defi', 'ethereum', 'dao', 'smart contract'],
  Robotics: ['robotics', 'robot', 'embedded system', 'iot ', 'drone', 'autonomous vehicle'],
  Climate:  ['climate', 'sustainability', 'green tech', 'cleantech', 'carbon', 'renewable energy'],
  Health:   ['healthtech', 'medtech', 'biotech', 'healthcare', 'clinical trial'],
};

const LOCATION_SIGNALS = {
  online:      ['online', 'virtual', 'remote', 'anywhere', 'worldwide', 'global', 'digital'],
  'in-person': ['in-person', 'in person', 'on-site', 'onsite', 'offline', 'physical', 'venue'],
  hybrid:      ['hybrid'],
};

const TEAM_SIZE_SIGNALS = [
  { pattern: /\b(solo|individual|alone|single)\b/i,                          value: 'Solo' },
  { pattern: /\bteam[s]?\s+of\s+(\d+)/i,                                    value: (m) => `Team of ${m[1]}` },
  { pattern: /\b(\d+)\s*[-–]\s*(\d+)\s*(members?|people|participants?)\b/i, value: (m) => `${m[1]}–${m[2]} members` },
  { pattern: /\bup\s+to\s+(\d+)\s*(members?|people)\b/i,                    value: (m) => `Up to ${m[1]}` },
  { pattern: /\bpairs?\b/i,                                                  value: 'Pairs (2)' },
];

function detectTracks(text) {
  const lower = ` ${text.toLowerCase()} `;
  const found = [];
  for (const [track, keywords] of Object.entries(DOMAIN_KEYWORDS)) {
    if (keywords.some(kw => lower.includes(kw))) found.push(track);
  }
  return found;
}

function detectLocation(text) {
  const lower = text.toLowerCase();
  for (const [loc, signals] of Object.entries(LOCATION_SIGNALS)) {
    if (signals.some(s => lower.includes(s))) return loc;
  }
  return null;
}

function detectTeamSize(text) {
  for (const { pattern, value } of TEAM_SIZE_SIGNALS) {
    const m = text.match(pattern);
    if (m) return typeof value === 'function' ? value(m) : value;
  }
  return null;
}

async function filterRelevant(items) {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const results = [];

  for (const item of items) {
    const text = (item.text || item.raw_text || '').slice(0, 600);

    const prompt = `You are a hackathon announcement detector.

Analyze this social media post and determine if it is an ACTUAL hackathon announcement.

A real announcement must have AT LEAST 2 of:
- Registration link or "register now"
- Prize money or rewards
- Specific dates or deadline
- Track/theme (AI, Web3, Robotics etc)
- Eligibility or team size
- Organizer name

NOT a real announcement:
- Someone casually mentioning attending a hackathon
- News articles about past hackathons
- Random tweets with the word "hackathon"
- Job postings

Post: "${text}"

Reply with JSON only: {"relevant": true/false, "confidence": 0-10, "reason": "one sentence"}`;

    try {
      const response = await client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 100,
        messages: [{ role: 'user', content: prompt }],
      });

      const raw = response.content[0].text.trim();
      const clean = raw.replace(/^```json?\s*/i, '').replace(/```\s*$/, '').trim();
      const result = JSON.parse(clean);

      if (result.relevant && result.confidence >= 7) {
        console.log(`[filter] ✓ accepted (${result.confidence}/10):`, (item.title || text).slice(0, 50));
        results.push({
          ...item,
          tracks:   detectTracks(text),
          location: detectLocation(text),
          teamSize: detectTeamSize(text),
        });
      } else {
        console.log(`[filter] ✗ rejected (${result.confidence}/10): ${result.reason}`);
      }
    } catch (err) {
      console.error('[filter] AI check failed:', err.message);
      // fail open — include item so we don't silently drop on API errors
      results.push({
        ...item,
        tracks:   detectTracks(text),
        location: detectLocation(text),
        teamSize: detectTeamSize(text),
      });
    }
  }

  return results;
}

module.exports = { filterRelevant, detectTracks, detectLocation, detectTeamSize };
