require('dotenv').config();
const puppeteer = require('puppeteer');


const DELAY_MIN = 1200;
const DELAY_MAX = 3500;

function randomDelay(min = DELAY_MIN, max = DELAY_MAX) {
  return new Promise(r => setTimeout(r, Math.floor(Math.random() * (max - min) + min)));
}

function parseCookies() {
  const raw = process.env.TWITTER_COOKIES;
  if (!raw) throw new Error('TWITTER_COOKIES not set in .env');
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('TWITTER_COOKIES must be a valid JSON array');
  }
}

async function scrapeTwitter(queries = []) {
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

  await page.setCookie(...cookies.map(c => ({ ...c, domain: '.x.com' })));

  const allTweets = [];

  // queries passed in from scrape.js via generateQueries()
  console.log(`[twitter] queries: ${queries.map(q => `"${q}"`).join(', ')}`);

  for (const query of queries) {
    console.log(`[twitter] searching: "${query}"`);
    const url = `https://x.com/search?q=${encodeURIComponent(query)}&f=live`;

    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      // wait for tweets or login wall to appear (X is a heavy SPA)
      await page.waitForSelector('article[data-testid="tweet"], input[name="text"]', { timeout: 12000 }).catch(() => {});
      await randomDelay(800, 1500);

      const currentUrl = page.url();
      const loginCheck = await page.$('input[name="text"][autocomplete="username"]');
      if (loginCheck || currentUrl.includes('/login') || currentUrl.includes('/i/flow')) {
        console.warn('[twitter] login wall detected — check TWITTER_COOKIES');
        break;
      }

      // scroll to load more tweets
      for (let i = 0; i < 4; i++) {
        await page.evaluate(() => window.scrollBy(0, window.innerHeight * 2));
        await randomDelay(700, 1400);
      }

      const tweets = await page.evaluate(() => {
        const items = [];
        document.querySelectorAll('article[data-testid="tweet"]').forEach(el => {
          const textEl = el.querySelector('[data-testid="tweetText"]');
          const timeEl = el.querySelector('time');
          const linkEl = el.querySelector('a[href*="/status/"]');
          const authorEl = el.querySelector('[data-testid="User-Name"] a');

          const text = textEl ? textEl.innerText.trim() : '';
          const timestamp = timeEl ? timeEl.getAttribute('datetime') : '';
          const tweetPath = linkEl ? linkEl.getAttribute('href') : '';
          const author = authorEl ? authorEl.innerText.trim() : '';

          const url = tweetPath ? `https://x.com${tweetPath}` : '';

          if (text && url) {
            items.push({ text, url, timestamp, author, source: 'twitter' });
          }
        });
        return items;
      });

      console.log(`[twitter] "${query}" → ${tweets.length} tweets`);
      allTweets.push(...tweets);
      await randomDelay();
    } catch (err) {
      console.error(`[twitter] error on query "${query}":`, err.message);
    }
  }

  await browser.close();
  console.log(`[twitter] total raw tweets: ${allTweets.length}`);
  return allTweets;
}

module.exports = { scrapeTwitter };
