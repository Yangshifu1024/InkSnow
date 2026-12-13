export interface ServerConfig {
  port: number;
  databasePath: string;
  jwtSecret: string;
  enableGmCommands: boolean;
  monitorUser: string;
  monitorPass: string;
}

export function loadServerConfig(
  overrides: Partial<ServerConfig> = {},
): ServerConfig {
  return {
    port: overrides.port ?? Number(process.env.PORT ?? 3001),
    databasePath:
      overrides.databasePath ??
      process.env.DATABASE_PATH ??
      './data/inksnow.db',
    jwtSecret:
      overrides.jwtSecret ??
      process.env.JWT_SECRET ??
      'inksnow-dev-jwt-secret-change-in-prod',
    enableGmCommands:
      overrides.enableGmCommands ??
      (process.env.ENABLE_GM_COMMANDS ?? 'true') === 'true',
    monitorUser:
      overrides.monitorUser ?? process.env.MONITOR_USER ?? 'admin',
    monitorPass:
      overrides.monitorPass ?? process.env.MONITOR_PASS ?? 'inksnow-dev',
  };
}
