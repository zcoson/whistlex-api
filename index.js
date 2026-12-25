const express = require('express');
const config = require('./lib/config');
const storage = require('./lib/storage');
const router = require('./lib/router');

async function main() {
  await storage.init();

  const app = express();
  app.disable('x-powered-by');
  app.use('/api', router);
  app.use(express.static(config.publicDir));

  const server = app.listen(config.port, config.host, () => {
    console.log(`[${config.name}] http://${config.host}:${config.port}`);
    console.log(`[data] ${config.dataDir}`);
    if (config.whistleProxy) console.log(`[proxy] ${config.whistleProxy}`);
  });

  const shutdown = () => {
    server.close(() => {
      console.log('[shutdown] bye');
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return server;
}

main().catch((err) => {
  console.error('[fatal]', err);
  process.exit(1);
});

module.exports = main;
