import fs from 'node:fs';
import path from 'node:path';

export type AppConfig = {
  server: {
    port: number;
    host: string;
  };
  auth: {
    accessTokenTtlSeconds: number;
    refreshTokenTtlSeconds: number;
    loginMaxAttempts: number;
    loginWindowSeconds: number;
  };
  limits: {
    documentMaxBytes: number;
    userMaxDocuments: number;
    userMaxTotalBytes: number;
    revisionMaxCount: number;
    revisionRetentionDays: number;
    revisionMinIntervalMinutes: number;
    trashRetentionDays: number;
  };
  cleanup: {
    intervalMinutes: number;
  };
};

const isPositiveNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

export const validateConfig = (raw: unknown): AppConfig => {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid app config: expected an object');
  }
  const candidate = raw as Partial<AppConfig>;
  const server = candidate.server;
  const auth = candidate.auth;
  const limits = candidate.limits;
  const cleanup = candidate.cleanup;

  if (
    !server ||
    !isPositiveNumber(server.port) ||
    typeof server.host !== 'string' ||
    !server.host
  ) {
    throw new Error('Invalid app config: server.port / server.host');
  }
  if (
    !auth ||
    !isPositiveNumber(auth.accessTokenTtlSeconds) ||
    !isPositiveNumber(auth.refreshTokenTtlSeconds) ||
    !isPositiveNumber(auth.loginMaxAttempts) ||
    !isPositiveNumber(auth.loginWindowSeconds)
  ) {
    throw new Error('Invalid app config: auth settings');
  }
  if (
    !limits ||
    !isPositiveNumber(limits.documentMaxBytes) ||
    !isPositiveNumber(limits.userMaxDocuments) ||
    !isPositiveNumber(limits.userMaxTotalBytes) ||
    !isPositiveNumber(limits.revisionMaxCount) ||
    !isPositiveNumber(limits.revisionRetentionDays) ||
    !isPositiveNumber(limits.revisionMinIntervalMinutes) ||
    !isPositiveNumber(limits.trashRetentionDays)
  ) {
    throw new Error('Invalid app config: limits settings');
  }
  if (!cleanup || !isPositiveNumber(cleanup.intervalMinutes)) {
    throw new Error('Invalid app config: cleanup.intervalMinutes');
  }

  return {
    server: { port: Math.floor(server.port), host: server.host },
    auth: {
      accessTokenTtlSeconds: Math.floor(auth.accessTokenTtlSeconds),
      refreshTokenTtlSeconds: Math.floor(auth.refreshTokenTtlSeconds),
      loginMaxAttempts: Math.floor(auth.loginMaxAttempts),
      loginWindowSeconds: Math.floor(auth.loginWindowSeconds),
    },
    limits: {
      documentMaxBytes: Math.floor(limits.documentMaxBytes),
      userMaxDocuments: Math.floor(limits.userMaxDocuments),
      userMaxTotalBytes: Math.floor(limits.userMaxTotalBytes),
      revisionMaxCount: Math.floor(limits.revisionMaxCount),
      revisionRetentionDays: Math.floor(limits.revisionRetentionDays),
      revisionMinIntervalMinutes: Math.floor(limits.revisionMinIntervalMinutes),
      trashRetentionDays: Math.floor(limits.trashRetentionDays),
    },
    cleanup: { intervalMinutes: Math.floor(cleanup.intervalMinutes) },
  };
};

export const loadConfig = (
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd()
): AppConfig => {
  const configPath = env.APP_CONFIG_PATH || path.resolve(cwd, 'config/app.config.json');
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const config = validateConfig(raw);
  if (env.PORT) {
    config.server.port = Number(env.PORT);
  }
  if (env.HOST) {
    config.server.host = env.HOST;
  }
  return config;
};
