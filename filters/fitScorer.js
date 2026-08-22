const fetch = require('node-fetch');

// Batch-score all hackathons for a user in one Claude call
async function batchScoreFit(profile, hackathons) {
  if (!hackathons.length) return [];

  const profileSummary = `
Skills: ${profile.skills || 'not specified'}
Track interests: ${profile.tracks || 'not specified'}
Goal: ${profile.goal || 'not specified'}
Experience: ${profile.experience || 'not specified'}
Availability: ${profile.availability || 'not specified'}
City: ${profile.city || 'not specified'}
Team status: ${profile.team_status || 'not specified'}
`.trim();

  const hackathonList = hackathons.map((h, i) => `
[${i}] ID:${h.id} | Title: ${h.title}
     Tracks: ${h.tracks || 'unknown'} | Location: ${h.location || 'unknown'}
     Prize: ${h.prize_money || 'unknown'} | Deadline: ${h.deadline || 'unknown'}
     Details: ${(h.raw_text || '').slice(0, 300)}
`.trim()).join('\n\n');

  const prompt = `You are scoring hackathons for a specific builder. Analyze how well each hackathon fits them.

BUILDER PROFILE:
${profileSummary}

HACKATHONS TO SCORE:
${hackathonList}

For each hackathon, return a JSON object. Return a JSON array (one entry per hackathon, in order):
[
  {
    "index": 0,
    "fit_score": 87,
    "fit_summary": "One sentence: why this is or isn't a strong match",
    "signals": [
      { "type": "positive", "text": "ML track matches your top interest" },
      { "type": "warning", "text": "Beginner level — might be too easy" },
      { "type": "negative", "text": "Solidity required — not in your stack" }
    ],
    "hype_score": 7.5,
    "hype_reason": "Strong organizer, $50K prize, high-profile track"
  }
]

Rules:
- fit_score: 0-100 integer
- signals: 2-4 items, mix of positive/warning/negative based on actual match
- hype_score: 1.0-10.0 float (prize size, organizer rep, track relevance)
- Return ONLY the JSON array, no markdown, no explanation`;

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 2000,
        messages: [{ role: 'user', content: prompt }]
      })
    });

    const data = await response.json();
    const text = data.content?.[0]?.text?.trim();
    if (!text) throw new Error('empty response');

    const scores = JSON.parse(text);
    return scores.map(s => ({
      hackathon_id: hackathons[s.index]?.id,
      fit_score: s.fit_score,
      fit_summary: s.fit_summary,
      signals: s.signals || [],
      hype_score: s.hype_score,
      hype_reason: s.hype_reason
    }));
  } catch (err) {
    console.error('[fitScorer] batch score failed:', err.message);
    return hackathons.map(h => ({
      hackathon_id: h.id,
      fit_score: null,
      fit_summary: null,
      signals: [],
      hype_score: null,
      hype_reason: null
    }));
  }
}

// Pick top 3 matches for the week
async function getWeeklyDigest(profile, hackathons) {
  if (!hackathons.length) return [];

  const profileSummary = `
Skills: ${profile.skills || 'not specified'}
Track interests: ${profile.tracks || 'not specified'}
Goal: ${profile.goal || 'not specified'}
Availability: ${profile.availability || 'not specified'}
City: ${profile.city || 'not specified'}
`.trim();

  const hackathonList = hackathons.map((h, i) => `
[${i}] ${h.title} | Tracks: ${h.tracks || '?'} | Deadline: ${h.deadline || '?'} | Location: ${h.location || '?'}
`.trim()).join('\n');

  const prompt = `Given this builder profile and list of hackathons, pick the top 3 best matches for THIS WEEK.

BUILDER:
${profileSummary}

HACKATHONS:
${hackathonList}

Return ONLY a JSON array of exactly 3 items:
[
  { "index": 0, "rank": 1, "fit_score": 97, "reason": "One sentence why this is the top pick this week" },
  { "index": 2, "rank": 2, "fit_score": 89, "reason": "..." },
  { "index": 5, "rank": 3, "fit_score": 76, "reason": "..." }
]
No markdown, no explanation.`;

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 400,
        messages: [{ role: 'user', content: prompt }]
      })
    });

    const data = await response.json();
    const text = data.content?.[0]?.text?.trim();
    if (!text) throw new Error('empty response');

    const picks = JSON.parse(text);
    return picks.map(p => ({
      rank: p.rank,
      fit_score: p.fit_score,
      reason: p.reason,
      hackathon: hackathons[p.index]
    })).filter(p => p.hackathon);
  } catch (err) {
    console.error('[fitScorer] weekly digest failed:', err.message);
    return [];
  }
}

// Generate a one-line profile tagline for the shareable card
async function generateProfileTagline(profile) {
  const prompt = `Write a short, punchy 4-6 word tagline for a hackathon builder with this profile:
Skills: ${profile.skills || 'varied'}
Tracks: ${profile.tracks || 'general'}
Goal: ${profile.goal || 'build'}

Examples: "Built for AI tracks", "Full-stack Web3 builder", "ML-first, prize-driven hacker"
Return ONLY the tagline text, no quotes, no explanation.`;

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 30,
        messages: [{ role: 'user', content: prompt }]
      })
    });

    const data = await response.json();
    return data.content?.[0]?.text?.trim() || 'Ready to hack';
  } catch {
    return 'Ready to hack';
  }
}

module.exports = { batchScoreFit, getWeeklyDigest, generateProfileTagline };
