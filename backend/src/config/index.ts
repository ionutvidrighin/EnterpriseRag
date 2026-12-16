export interface AppConfig {
  port: number;
  nodeEnv: string;
  /** PostgreSQL DSN. Optional at type level so createApp() and tests need no database. */
  databaseUrl: string | undefined;
}

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): AppConfig => {
  const port = Number(env.PORT);
  const databaseUrl = env.DATABASE_URL?.trim();
  return {
    port: Number.isInteger(port) && port > 0 ? port : 8080,
    nodeEnv: env.NODE_ENV ?? 'development',
    databaseUrl: databaseUrl ? databaseUrl : undefined,
  };
};
