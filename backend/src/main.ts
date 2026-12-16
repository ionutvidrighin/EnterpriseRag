import { createApp } from './app';
import { loadConfig } from './config';
import { initDatabase } from './db';

const config = loadConfig();

initDatabase(config)
  .then((dataSource) => {
    createApp({ config, dataSource }).listen(config.port, () => {
      process.stdout.write(`Backend listening on port ${config.port}\n`);
    });
  })
  .catch((err: unknown) => {
    process.stderr.write(
      `Database startup failed: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    process.exit(1);
  });
