require('dotenv').config();
const Anthropic = require('@anthropic-ai/sdk');

const SYSTEM_PROMPT = `You are a hackathon curator scoring opportunities for a developer. Evaluate each hackathon on:
1. Prize money — higher prize = better score
2. Track relevance — AI, Web3, Robotics score highest; generic or unknown tracks score lower
3. Accessibility — online/virtual is more accessible than in-person
4. Deadline urgency — sooner upcoming deadlines score higher; past deadlines score 1
5. Prestige signals — words like "global", "international", "MLH", "national", "world" in the title boost score

Return ONLY valid JSON with no extra text or markdown:
{"score": <integer 1-10>, "verdict": <"Must Attend"|"Worth It"|"Skip">, "reason": <one concise sentence>}`;

async function rankHackathon(hackathon) {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  const details = [
    `Title: ${hackathon.title || 'Unknown'}`,
    `Tracks: ${hackathon.tracks || 'Unknown'}`,
    `Prize: ${hackathon.prize_money || 'Not specified'}`,
    `Mode: ${hackathon.location || 'Unknown'}`,
    `Deadline: ${hackathon.deadline || 'Not specified'}`,
    `Details: ${(hackathon.raw_text || '').slice(0, 400)}`,
  ].join('\n');

  const response = await client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 150,
    // Cache the system prompt — reused across all hackathon calls in a batch
    system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: details }],
  });

  const raw = response.content[0].text.trim();
  // Strip markdown fences if Claude wraps the JSON
  const clean = raw.replace(/^```json?\s*/i, '').replace(/```\s*$/, '').trim();
  const parsed = JSON.parse(clean);

  return {
    ai_score:   Math.min(10, Math.max(1, Math.round(Number(parsed.score)))),
    ai_verdict: ['Must Attend', 'Worth It', 'Skip'].includes(parsed.verdict)
      ? parsed.verdict
      : 'Worth It',
    ai_reason: String(parsed.reason || '').slice(0, 200),
  };
}

module.exports = { rankHackathon };
