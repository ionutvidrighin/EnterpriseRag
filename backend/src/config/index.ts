export interface AppConfig {
  port: number;
  nodeEnv: string;
}

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): AppConfig => {
  const port = Number(env.PORT);
  return {
    port: Number.isInteger(port) && port > 0 ? port : 8080,
    nodeEnv: env.NODE_ENV ?? 'development',
  };
};
