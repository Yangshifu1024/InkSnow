import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { Server } from '@colyseus/core';
import { Encoder } from '@colyseus/schema';
import { WebSocketTransport } from '@colyseus/ws-transport';

Encoder.BUFFER_SIZE = 512 * 1024;
import { monitor } from '@colyseus/monitor';
import { type HealthStatus } from '@inksnow/shared';
import { loadServerConfig, type ServerConfig } from './config.js';
import { createDatabase, type DatabaseContext } from './db/client.js';
import { GameRepository } from './db/repository.js';
import { createAuthRouter } from './auth/routes.js';
import { ChatBus } from './services/chatBus.js';
import { EndgameService } from './services/endgameService.js';
import { PartyManager } from './services/partyManager.js';
import { SessionRegistry } from './services/sessionRegistry.js';
import { SocialService } from './services/socialService.js';
import { bindZoneRoomDeps, ZoneRoom } from './rooms/ZoneRoom.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CLIENT_DIST = path.resolve(__dirname, '../../client/dist');

export interface GameServerHandle {
  config: ServerConfig;
  dbContext: DatabaseContext;
  repo: GameRepository;
  sessions: SessionRegistry;
  parties: PartyManager;
  chat: ChatBus;
  social: SocialService;
  endgame: EndgameService;
  app: express.Express;
  httpServer: http.Server;
  colyseusServer: Server;
  port: number;
  start: (portOverride?: number) => Promise<number>;
  stop: () => Promise<void>;
}

function createBasicAuthMiddleware(user: string, pass: string) {
  return (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ): void => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Basic ')) {
      const decoded = Buffer.from(authHeader.slice(6), 'base64').toString(
        'utf8',
      );
      const sep = decoded.indexOf(':');
      if (sep !== -1) {
        const u = decoded.slice(0, sep);
        const p = decoded.slice(sep + 1);
        if (u === user && p === pass) {
          next();
          return;
        }
      }
    }
    res.setHeader('WWW-Authenticate', 'Basic realm="InkSnow Monitor"');
    res.status(401).send('Authentication required');
  };
}

export function createGameServer(
  overrides: Partial<ServerConfig> = {},
): GameServerHandle {
  const config = loadServerConfig(overrides);
  const dbContext = createDatabase(config.databasePath);
  const repo = new GameRepository(dbContext);
  const sessions = new SessionRegistry();
  const parties = new PartyManager();
  const chat = new ChatBus();
  const social = new SocialService(dbContext, repo);
  const endgame = new EndgameService(dbContext, repo);

  const roomMetrics = new Map<string, { avgTickMs: number; players: number }>();

  bindZoneRoomDeps({
    repo,
    jwtSecret: config.jwtSecret,
    sessions,
    parties,
    chat,
    social,
    endgame,
    enableGmCommands: config.enableGmCommands,
    onRoomTickSample: (roomId, tickMs, playerCount) => {
      const prev = roomMetrics.get(roomId);
      const nextAvg = prev ? prev.avgTickMs * 0.9 + tickMs * 0.1 : tickMs;
      roomMetrics.set(roomId, { avgTickMs: nextAvg, players: playerCount });
    },
    onRoomDisposed: (roomId) => {
      roomMetrics.delete(roomId);
    },
  });

  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    let tickSum = 0;
    for (const m of roomMetrics.values()) {
      tickSum += m.avgTickMs;
    }
    const avgTickMs =
      roomMetrics.size > 0
        ? Number((tickSum / roomMetrics.size).toFixed(2))
        : 0;
    const payload: HealthStatus = {
      ok: true,
      playersOnline: sessions.onlineCount,
      roomsActive: roomMetrics.size,
      uptime: Math.floor(process.uptime()),
      avgTickMs,
    };
    res.json(payload);
  });

  app.use(
    '/api',
    createAuthRouter({
      repo,
      jwtSecret: config.jwtSecret,
      sessions,
    }),
  );

  app.use(
    '/colyseus',
    createBasicAuthMiddleware(config.monitorUser, config.monitorPass),
    monitor(),
  );

  if (fs.existsSync(DEFAULT_CLIENT_DIST)) {
    app.use(express.static(DEFAULT_CLIENT_DIST));
    app.get('*', (req, res, next) => {
      if (
        req.path.startsWith('/api') ||
        req.path.startsWith('/colyseus') ||
        req.path.startsWith('/ws')
      ) {
        next();
        return;
      }
      res.sendFile(path.join(DEFAULT_CLIENT_DIST, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const colyseusServer = new Server({
    greet: false,
    gracefullyShutdown: false,
    transport: new WebSocketTransport({
      server: httpServer,
    }),
  });

  colyseusServer
    .define('zone', ZoneRoom)
    .filterBy(['mapId', 'paragonTier']);

  let boundPort = config.port;

  return {
    config,
    dbContext,
    repo,
    sessions,
    parties,
    chat,
    social,
    endgame,
    app,
    httpServer,
    colyseusServer,
    get port() {
      return boundPort;
    },
    async start(portOverride?: number): Promise<number> {
      const targetPort = portOverride ?? config.port;
      await colyseusServer.listen(targetPort);
      const addr = httpServer.address();
      if (addr && typeof addr === 'object') {
        boundPort = addr.port;
      }
      return boundPort;
    },
    async stop(): Promise<void> {
      await colyseusServer.gracefullyShutdown(false);
      dbContext.sqlite.close();
    },
  };
}
