require('dotenv').config();
const puppeteer = require('puppeteer');


const DELAY_MIN = 1000;
const DELAY_MAX = 3000;

function randomDelay(min = DELAY_MIN, max = DELAY_MAX) {
  return new Promise(r => setTimeout(r, Math.floor(Math.random() * (max - min) + min)));
}

function parseCookies() {
  const raw = process.env.LINKEDIN_COOKIES;
  if (!raw) throw new Error('LINKEDIN_COOKIES not set in .env');
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('LINKEDIN_COOKIES must be a valid JSON array');
  }
}

async function scrapeLinkedIn(queries = []) {
  const cookies = parseCookies();
  const headless = process.env.SCRAPE_HEADLESS !== 'false';

  const browser = await puppeteer.launch({
    headless: headless ? 'new' : false,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  const page = await browser.newPage();

  await page.setUserAgent(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  );

  // Visit base domain first so cookies attach properly before authenticated navigation
  try {
    await page.goto('https://www.linkedin.com/', { waitUntil: 'domcontentloaded', timeout: 15000 });
  } catch {}
  await page.setCookie(...cookies.map(c => ({ ...c, domain: '.linkedin.com' })));

  const allPosts = [];

  // queries passed in from scrape.js via generateQueries()
  console.log(`[linkedin] queries: ${queries.map(q => `"${q}"`).join(', ')}`);

  for (const query of queries) {
    console.log(`[linkedin] searching: "${query}"`);
    const url = `https://www.linkedin.com/search/results/content/?keywords=${encodeURIComponent(query)}`;

    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await randomDelay();

      const currentUrl = page.url();
      if (
        currentUrl.includes('/login') ||
        currentUrl.includes('/authwall') ||
        currentUrl.includes('/checkpoint') ||
        currentUrl.includes('/uas/login')
      ) {
        console.warn('[linkedin] login wall detected — check LINKEDIN_COOKIES');
        break;
      }

      // scroll to load more content
      for (let i = 0; i < 3; i++) {
        await page.evaluate(() => window.scrollBy(0, window.innerHeight * 2));
        await randomDelay(800, 1500);
      }

      const posts = await page.evaluate(() => {
        const items = [];
        document.querySelectorAll('.search-results__list > li, .reusable-search__result-container').forEach(el => {
          const textEl = el.querySelector('.feed-shared-update-v2__description, .search-result__snippet, [data-test-id="main-feed-activity-card__commentary"]');
          const linkEl = el.querySelector('a[href*="/posts/"], a[href*="/feed/update/"]');
          const timeEl = el.querySelector('time, .search-result__time-badge');

          const text = textEl ? textEl.innerText.trim() : '';
          const url = linkEl ? linkEl.href.split('?')[0] : '';
          const timestamp = timeEl ? timeEl.getAttribute('datetime') || timeEl.innerText : '';

          if (text && url) {
            items.push({ text, url, timestamp, source: 'linkedin' });
          }
        });
        return items;
      });

      console.log(`[linkedin] "${query}" → ${posts.length} posts`);
      allPosts.push(...posts);
      await randomDelay();
    } catch (err) {
      console.error(`[linkedin] error on query "${query}":`, err.message);
    }
  }

  await browser.close();
  console.log(`[linkedin] total raw posts: ${allPosts.length}`);
  return allPosts;
}

module.exports = { scrapeLinkedIn };
