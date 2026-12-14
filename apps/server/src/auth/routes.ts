import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import {
  ALL_GENDERS,
  ALL_SECT_IDS,
  type AuthResponse,
  type CreateCharacterRequest,
  type Gender,
  type LoginRequest,
  type RegisterRequest,
  type SectId,
} from '@inksnow/shared';
import type { GameRepository } from '../db/repository.js';
import { toAccountDTO } from '../db/repository.js';
import type { SessionRegistry } from '../services/sessionRegistry.js';
import type { SlidingWindowRateLimiter } from '../services/rateLimiter.js';
import { signToken, verifyToken, type JwtClaims } from './jwt.js';
import { hashPassword, verifyPassword } from './password.js';

interface AuthedRequest extends Request {
  claims?: JwtClaims;
}

const USERNAME_RE = /^[a-zA-Z0-9_\u4e00-\u9fa5]{3,16}$/;
const CHAR_NAME_RE = /^[\w\u4e00-\u9fa5]{2,10}$/;

export function createAuthRouter(deps: {
  repo: GameRepository;
  jwtSecret: string;
  sessions: SessionRegistry;
  rateLimiter?: SlidingWindowRateLimiter;
  authRateLimitMax?: number;
  authRateLimitWindowMs?: number;
}): Router {
  const router = Router();
  const { repo, jwtSecret, sessions, rateLimiter } = deps;
  const maxReqs = deps.authRateLimitMax ?? 300;
  const windowMs = deps.authRateLimitWindowMs ?? 60_000;

  const checkRateLimit = (req: Request, res: Response, scope: string): boolean => {
    if (!rateLimiter) return true;
    const ip =
      (req.headers['x-real-ip'] as string) ||
      req.ip ||
      req.socket?.remoteAddress ||
      'unknown';
    const hit = rateLimiter.consume(`auth:${scope}:${ip}`, maxReqs, windowMs);
    if (!hit.allowed) {
      res.status(429).json({
        error: '请求过于频繁，请稍后再试',
        retryAfterMs: hit.retryAfterMs,
      });
      return false;
    }
    return true;
  };

  const requireAuth = (
    req: AuthedRequest,
    res: Response,
    next: NextFunction,
  ): void => {
    const header = req.headers.authorization;
    const token =
      header && header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const claims = token ? verifyToken(token, jwtSecret) : null;
    if (!claims) {
      res.status(401).json({ error: '登录凭证无效或已过期' });
      return;
    }
    req.claims = claims;
    next();
  };

  router.post('/auth/register', (req: Request, res: Response) => {
    if (!checkRateLimit(req, res, 'register')) return;
    const body = req.body as Partial<RegisterRequest>;
    const username = String(body.username ?? '').trim();
    const password = String(body.password ?? '');

    if (!USERNAME_RE.test(username)) {
      res
        .status(400)
        .json({ error: '用户名须为 3–16 位字母、数字、下划线或中文' });
      return;
    }
    if (password.length < 6 || password.length > 64) {
      res.status(400).json({ error: '密码长度须为 6–64 位' });
      return;
    }
    if (repo.findAccountByUsername(username)) {
      res.status(409).json({ error: '该用户名已注册' });
      return;
    }

    const { hash, salt } = hashPassword(password);
    const account = repo.createAccount(username, hash, salt);
    const token = signToken(
      { accountId: account.id, username: account.username },
      jwtSecret,
    );
    const payload: AuthResponse = {
      token,
      account: toAccountDTO(account),
    };
    res.status(201).json(payload);
  });

  router.post('/auth/login', (req: Request, res: Response) => {
    if (!checkRateLimit(req, res, 'login')) return;
    const body = req.body as Partial<LoginRequest>;
    const username = String(body.username ?? '').trim();
    const password = String(body.password ?? '');

    const account = repo.findAccountByUsername(username);
    if (!account || !verifyPassword(password, account.passwordHash, account.salt)) {
      res.status(401).json({ error: '用户名或密码错误' });
      return;
    }

    const token = signToken(
      { accountId: account.id, username: account.username },
      jwtSecret,
    );
    const payload: AuthResponse = {
      token,
      account: toAccountDTO(account),
    };
    res.json(payload);
  });

  router.get('/characters', requireAuth, (req: AuthedRequest, res: Response) => {
    const characters = repo.listCharactersByAccount(req.claims!.accountId);
    res.json({ characters });
  });

  router.post('/characters', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as Partial<CreateCharacterRequest>;
    const name = String(body.name ?? '').trim();
    const sect = (body.sect ?? 'blade') as SectId;
    const gender = (body.gender ?? 'male') as Gender;
    if (!CHAR_NAME_RE.test(name)) {
      res.status(400).json({ error: '角色名须为 2–10 位汉字、字母或数字' });
      return;
    }
    if (!ALL_SECT_IDS.includes(sect)) {
      res.status(400).json({ error: '无效的门派选择' });
      return;
    }
    if (!ALL_GENDERS.includes(gender)) {
      res.status(400).json({ error: '无效的性别选择' });
      return;
    }

    try {
      const character = repo.createCharacter(
        req.claims!.accountId,
        name,
        sect,
        gender,
      );
      res.status(201).json({ character });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.delete(
    '/characters/:id',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const characterId = String(req.params.id ?? '');
      await sessions.kickCharacter(characterId, '角色已被删除');
      const deleted = repo.deleteCharacter(req.claims!.accountId, characterId);
      if (!deleted) {
        res.status(404).json({ error: '角色不存在或无权操作' });
        return;
      }
      res.json({ ok: true });
    },
  );

  return router;
}
