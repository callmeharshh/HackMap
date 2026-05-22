require('dotenv').config();

async function main() {
  const args = process.argv.slice(2);

  if (args.includes('--scrape')) {
    const { runScrape } = require('./scrape');
    await runScrape();
    return;
  }

  const { startScheduler } = require('./scheduler');
  const { startDashboard } = require('./dashboard/server');

  startDashboard();
  startScheduler();

  console.log('[main] HackMap is running.');
  console.log('[main] Dashboard → http://localhost:' + (process.env.PORT || 3000));
  console.log('[main] Run `node index.js --scrape` to trigger an immediate scrape.');
}

main().catch(err => {
  console.error('[main] fatal:', err);
  process.exit(1);
});
