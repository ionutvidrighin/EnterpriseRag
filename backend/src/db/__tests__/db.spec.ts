const initialize = jest.fn().mockResolvedValue(undefined);
const runMigrations = jest.fn().mockResolvedValue([]);
const destroy = jest.fn().mockResolvedValue(undefined);

jest.mock('typeorm', () => ({
  DataSource: jest.fn().mockImplementation(() => ({
    initialize,
    runMigrations,
    destroy,
    isInitialized: true,
  })),
}));

import { closeDatabase, initDatabase } from '..';

describe('initDatabase', () => {
  beforeEach(() => jest.clearAllMocks());

  it('rejects with a clear error when DATABASE_URL is missing', async () => {
    await expect(initDatabase({ databaseUrl: undefined })).rejects.toThrow(
      /DATABASE_URL is not set/,
    );
    expect(initialize).not.toHaveBeenCalled();
  });

  it('initializes the data source and runs migrations', async () => {
    const ds = await initDatabase({ databaseUrl: 'postgres://u:p@localhost:5433/db' });
    expect(initialize).toHaveBeenCalledTimes(1);
    expect(runMigrations).toHaveBeenCalledTimes(1);
    await closeDatabase(ds);
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
