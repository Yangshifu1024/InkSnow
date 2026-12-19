export const DEV_JWT_SECRET = 'inksnow-dev-jwt-secret-change-in-prod';
export const DEV_MONITOR_PASS = 'inksnow-dev';

export interface ServerConfig {
  nodeEnv: string;
  isProduction: boolean;
  port: number;
  databasePath: string;
  jwtSecret: string;
  enableGmCommands: boolean;
  monitorUser: string;
  monitorPass: string;
  backupDir: string;
  backupIntervalMs: number;
  backupRetentionDays: number;
  authRateLimitMax: number;
  authRateLimitWindowMs: number;
}

export function loadServerConfig(
  overrides: Partial<ServerConfig> = {},
): ServerConfig {
  const nodeEnv = overrides.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const isProduction = overrides.isProduction ?? nodeEnv === 'production';

  const jwtSecret =
    overrides.jwtSecret ?? process.env.JWT_SECRET ?? DEV_JWT_SECRET;
  const monitorPass =
    overrides.monitorPass ?? process.env.MONITOR_PASS ?? DEV_MONITOR_PASS;
  const enableGmCommands =
    overrides.enableGmCommands ??
    (isProduction
      ? process.env.ENABLE_GM_COMMANDS === 'true'
      : (process.env.ENABLE_GM_COMMANDS ?? 'true') === 'true');

  if (isProduction) {
    if (!jwtSecret || jwtSecret === DEV_JWT_SECRET || jwtSecret.length < 16) {
      throw new Error(
        '[InkSnow] 生产模式安全拦截：必须设置强随机 JWT_SECRET（长度 >= 16 且不可使用默认开发密钥）',
      );
    }
    if (!monitorPass || monitorPass === DEV_MONITOR_PASS) {
      throw new Error(
        '[InkSnow] 生产模式安全拦截：必须设置独立的 MONITOR_PASS（不可使用默认口令）',
      );
    }
  }

  return {
    nodeEnv,
    isProduction,
    port: overrides.port ?? Number(process.env.PORT ?? 3001),
    databasePath:
      overrides.databasePath ??
      process.env.DATABASE_PATH ??
      './data/inksnow.db',
    jwtSecret,
    enableGmCommands,
    monitorUser: overrides.monitorUser ?? process.env.MONITOR_USER ?? 'admin',
    monitorPass,
    backupDir: overrides.backupDir ?? process.env.BACKUP_DIR ?? './backups',
    backupIntervalMs:
      overrides.backupIntervalMs ??
      Number(process.env.BACKUP_INTERVAL_MS ?? 24 * 60 * 60 * 1000),
    backupRetentionDays:
      overrides.backupRetentionDays ??
      Number(process.env.BACKUP_RETENTION_DAYS ?? 7),
    authRateLimitMax:
      overrides.authRateLimitMax ??
      Number(process.env.AUTH_RATE_LIMIT_MAX ?? (isProduction ? 60 : 300)),
    authRateLimitWindowMs:
      overrides.authRateLimitWindowMs ??
      Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS ?? 60_000),
  };
}
