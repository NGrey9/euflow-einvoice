import { loadConfig } from './config.js';
import { createServer } from './server/app.js';

async function main() {
  const config = loadConfig();
  const { app, ledger } = createServer({ config });

  const shutdown = async () => {
    await app.close();
    ledger.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: config.port, host: config.host });
  console.log(
    `[EUFlow E-Invoice] Listening on http://${config.host}:${config.port} (DB: ${config.databasePath})`,
  );
}

main().catch((err) => {
  console.error('[EUFlow E-Invoice] Fatal startup error:', err);
  process.exit(1);
});
