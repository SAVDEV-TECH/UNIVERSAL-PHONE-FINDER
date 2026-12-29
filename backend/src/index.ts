import { loadConfig } from './config.js';
import { createApp } from './app.js';
import { MemoryRepository } from './store/memoryStore.js';
import { PostgresRepository } from './store/postgresStore.js';
import { FirestoreRepository } from './store/firestoreStore.js';

const config = loadConfig();
const repo = config.firestoreDatabaseId
  ? new FirestoreRepository(config.firestoreDatabaseId, config.googleCloudProject)
  : config.databaseUrl
    ? new PostgresRepository(config.databaseUrl)
    : new MemoryRepository();

const storageMode = config.firestoreDatabaseId
  ? `firestore:${config.firestoreDatabaseId}`
  : config.databaseUrl
    ? 'postgresql'
    : 'in-memory';

const { app } = createApp({ config, repo, storageMode });

const server = app.listen(config.port, () => {
  console.log(
    `[universal-phone-tracker-api] listening on http://0.0.0.0:${config.port} (storage=${storageMode}, env=${config.nodeEnv})`,
  );
});

process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
});
