const cron = require('node-cron');

const CRON_EXPRESSION = '0 9 */2 * *';

function startScheduler() {
  console.log(`[scheduler] registering cron: ${CRON_EXPRESSION}`);

  cron.schedule(CRON_EXPRESSION, async () => {
    const { runScrape } = require('./scrape');
    const { runRanker } = require('./ranker');
    console.log(`[scheduler] run started at ${new Date().toISOString()}`);
    try {
      const count = await runScrape();
      console.log(`[scheduler] run finished — ${count} new hackathons stored`);
      await runRanker();
    } catch (err) {
      console.error('[scheduler] run failed:', err.message);
    }
  });

  console.log('[scheduler] active — next run at 9 AM every 2 days');
}

module.exports = { startScheduler };
