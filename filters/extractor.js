require('dotenv').config();
const Anthropic = require('@anthropic-ai/sdk');

async function extractStructured(item) {
  const prompt = `Extract hackathon details from this social media post. Return ONLY valid JSON, no explanation.

Post: "${(item.raw_text || item.text || '').slice(0, 800)}"

Return this exact structure:
{
  "title": "hackathon name or null",
  "start_date": "YYYY-MM-DD or null",
  "end_date": "YYYY-MM-DD or null",
  "deadline": "YYYY-MM-DD or null",
  "prize_money": "prize string or null",
  "tracks": "comma-separated tracks or null",
  "location": "city/online or null",
  "registration_url": "URL if found or null",
  "organizer": "organizer name or null"
}`;

  try {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const response = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 200,
      messages: [{ role: 'user', content: prompt }],
    });

    const raw = response.content[0].text.trim();
    const clean = raw.replace(/^```json?\s*/i, '').replace(/```\s*$/, '').trim();
    const extracted = JSON.parse(clean);

    return {
      ...item,
      title:        extracted.title        || item.title,
      start_date:   extracted.start_date   || null,
      end_date:     extracted.end_date     || null,
      deadline:     extracted.deadline     || null,
      prize_money:  extracted.prize_money  || null,
      tracks:       extracted.tracks       || null,
      location:     extracted.location     || item.location,
      source_url:   extracted.registration_url || item.source_url || item.url,
      organizer:    extracted.organizer    || null,
    };
  } catch (err) {
    console.error('[extractor] failed:', err.message);
    return item;
  }
}

module.exports = { extractStructured };
