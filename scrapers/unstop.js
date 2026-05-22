const puppeteer = require('puppeteer');

async function scrapeUnstop() {
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  const page = await browser.newPage();
  await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36');
  await page.setDefaultNavigationTimeout(60000);

  try {
    await page.goto('https://unstop.com/hackathons', {
      waitUntil: 'networkidle2',
    });
    await new Promise(r => setTimeout(r, 4000));

    const hackathons = await page.evaluate(() => {
      const cards = document.querySelectorAll('.opportunity-card, .card-new');
      return Array.from(cards).map(card => {
        const anchor = card.querySelector('a[href*="unstop.com/hackathon"]') || card.querySelector('a');
        const rawHref = anchor?.getAttribute('href') || '';
        const source_url = rawHref.startsWith('http')
          ? rawHref
          : rawHref ? `https://unstop.com${rawHref}` : null;

        const fullText = card.textContent?.trim() || '';

        const prizeEl = card.querySelector('.prize') ||
          Array.from(card.querySelectorAll('*')).find(el =>
            /[₹$][\d,]+/.test(el.textContent) && !el.children.length
          );

        const locationEl = card.querySelector('.location') ||
          Array.from(card.querySelectorAll('*')).find(el =>
            /online|hybrid|in.?person/i.test(el.textContent) && !el.children.length
          );

        return {
          title:       (card.querySelector('.oppor-title, h2')?.textContent?.trim()) || null,
          source_url,
          prize_money: prizeEl?.textContent?.trim() || null,
          deadline:    card.querySelector('.date, .deadline')?.textContent?.trim() || null,
          location:    locationEl?.textContent?.trim() || null,
          raw_text:    fullText.slice(0, 1000),
          source:      'unstop',
        };
      });
    });

    console.log(`[unstop] found ${hackathons.length} hackathons`);
    return hackathons.filter(h => h.title && h.source_url && h.source_url.includes('unstop.com/hackathon'));
  } finally {
    await browser.close();
  }
}

module.exports = { scrapeUnstop };
