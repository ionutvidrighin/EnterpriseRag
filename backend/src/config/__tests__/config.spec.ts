import { loadConfig } from '..';

describe('loadConfig', () => {
  it('applies defaults', () => {
    expect(loadConfig({})).toEqual({ port: 8080, nodeEnv: 'development', databaseUrl: undefined });
  });

  it('reads DATABASE_URL when set', () => {
    expect(loadConfig({ DATABASE_URL: 'postgres://u:p@localhost:5433/db' }).databaseUrl).toBe(
      'postgres://u:p@localhost:5433/db',
    );
  });

  it('treats a blank DATABASE_URL as unset', () => {
    expect(loadConfig({ DATABASE_URL: '  ' }).databaseUrl).toBeUndefined();
  });

  it('reads PORT and NODE_ENV', () => {
    const cfg = loadConfig({ PORT: '3000', NODE_ENV: 'production' });
    expect(cfg.port).toBe(3000);
    expect(cfg.nodeEnv).toBe('production');
  });
});
