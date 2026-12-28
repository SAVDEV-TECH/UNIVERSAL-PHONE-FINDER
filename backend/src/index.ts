import { loadConfig } from './config.js';
import { createApp } from './app.js';
import { MemoryRepository } from './store/memoryStore.js';
import { PostgresRepository } from './store/postgresStore.js';

const config = loadConfig();
const repo = config.databaseUrl ? new PostgresRepository(config.databaseUrl) : new MemoryRepository();

const { app } = createApp({ config, repo });

const server = app.listen(config.port, () => {
  const storageMode = config.databaseUrl ? 'postgresql' : 'in-memory';
  console.log(
    `[universal-phone-finder-api] listening on http://0.0.0.0:${config.port} (storage=${storageMode}, env=${config.nodeEnv})`,
  );
});

process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
});
