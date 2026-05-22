async function scrapeDevpost() {
  const url = 'https://devpost.com/api/hackathons?status[]=upcoming&status[]=open&order_by=deadline&per_page=20';

  try {
    const res = await fetch(url, {
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      },
    });

    const data = await res.json();
    const hackathons = (data.hackathons || []).map(h => ({
      title:       h.title,
      source_url:  h.url,
      prize_money: h.prize_amount ? h.prize_amount.replace(/<[^>]*>/g, '').trim() : null,
      deadline:    h.submission_period_dates,
      location:    h.displayed_location?.location || 'Online',
      tracks:      h.themes?.map(t => t.name).join(', '),
      raw_text:    [h.title, h.tagline, h.displayed_location?.location, h.themes?.map(t => t.name).join(' ')].filter(Boolean).join(' '),
      source:      'devpost',
    }));

    console.log(`[devpost] found ${hackathons.length} hackathons`);
    return hackathons;
  } catch (err) {
    console.error('[devpost] error:', err.message);
    return [];
  }
}

module.exports = { scrapeDevpost };
