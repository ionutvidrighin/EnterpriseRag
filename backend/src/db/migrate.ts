import { loadConfig } from '../config';
import { closeDatabase, initDatabase } from '.';
import { createDataSource } from './data-source';

const revert = process.argv.includes('--revert');

const main = async (): Promise<void> => {
  const { databaseUrl } = loadConfig();
  if (revert) {
    if (!databaseUrl) throw new Error('DATABASE_URL is not set.');
    const ds = createDataSource(databaseUrl);
    await ds.initialize();
    try {
      await ds.undoLastMigration();
    } finally {
      await closeDatabase(ds);
    }
    process.stdout.write('Reverted last migration\n');
    return;
  }
  const ds = await initDatabase({ databaseUrl });
  await closeDatabase(ds);
  process.stdout.write('Migrations applied\n');
};

main().catch((err: unknown) => {
  process.stderr.write(`Migration failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
