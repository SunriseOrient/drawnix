import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from './config.js';
import type { Database } from './db.js';
import { ApiError, badRequest, unauthorized } from './errors.js';
import { signAccessToken, verifyAccessToken, type AccessTokenPayload } from './jwt.js';
import { verifyPassword } from './password.js';

export type UserRow = {
  id: string;
  username: string;
  password_hash: string;
  created_at: Date | string;
  updated_at: Date | string;
};

export type SessionRow = {
  id: string;
  user_id: string;
  device_name: string | null;
  user_agent: string | null;
  refresh_token_hash: string;
  expires_at: Date | string;
  revoked_at: Date | string | null;
  last_seen_at: Date | string;
  created_at: Date | string;
};

export type PublicUser = {
  id: string;
  username: string;
};

export type PublicSession = {
  id: string;
  deviceName: string | null;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
};

export const REFRESH_COOKIE_NAME = 'drawnix_refresh';
export const REFRESH_COOKIE_PATH = '/api/auth';

export const normalizeUsername = (username: string): string => username.trim().toLowerCase();
export const hashRefreshToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const toPublicUser = (row: UserRow): PublicUser => ({ id: row.id, username: row.username });

export const toPublicSession = (row: SessionRow, currentSessionId?: string): PublicSession => ({
  id: row.id,
  deviceName: row.device_name,
  userAgent: row.user_agent,
  createdAt: toIso(row.created_at),
  lastSeenAt: toIso(row.last_seen_at),
  current: row.id === currentSessionId,
});

export type AuthContext = {
  db: Database;
  config: AppConfig;
  secret: string;
  cookieSecure: boolean;
};

export const requireAuth = (request: FastifyRequest, secret: string): AccessTokenPayload => {
  const header = request.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    throw unauthorized('AUTH_UNAUTHORIZED', 'Missing access token');
  }
  const payload = verifyAccessToken(header.slice('Bearer '.length).trim(), secret);
  if (!payload) {
    throw unauthorized('AUTH_UNAUTHORIZED', 'Invalid or expired access token');
  }
  return payload;
};

export class AuthService {
  constructor(private readonly ctx: AuthContext) {}

  private get db() {
    return this.ctx.db;
  }

  private get config() {
    return this.ctx.config;
  }

  private buildSessionExpiry(): Date {
    return new Date(Date.now() + this.config.auth.refreshTokenTtlSeconds * 1000);
  }

  private issueAccessToken(user: UserRow, sessionId: string): string {
    return signAccessToken(
      { sub: user.id, username: user.username, sid: sessionId },
      this.ctx.secret,
      this.config.auth.accessTokenTtlSeconds
    );
  }

  async login(input: {
    username: unknown;
    password: unknown;
    deviceName?: unknown;
    userAgent?: string | null;
  }): Promise<{
    accessToken: string;
    expiresIn: number;
    refreshToken: string;
    user: PublicUser;
    sessionId: string;
  }> {
    if (typeof input.username !== 'string' || typeof input.password !== 'string') {
      throw badRequest('username and password are required');
    }
    const username = normalizeUsername(input.username);
    if (!username || !input.password) {
      throw badRequest('username and password are required');
    }

    const result = await this.db.query<UserRow>('SELECT * FROM users WHERE username = $1', [
      username,
    ]);
    const user = result.rows[0];
    const passwordValid = user ? await verifyPassword(user.password_hash, input.password) : false;
    if (!user || !passwordValid) {
      throw unauthorized('AUTH_INVALID_CREDENTIALS', 'Invalid username or password');
    }

    const sessionId = randomUUID();
    const refreshToken = randomBytes(32).toString('base64url');
    const deviceName =
      typeof input.deviceName === 'string' && input.deviceName.trim()
        ? input.deviceName.trim().slice(0, 80)
        : (input.userAgent?.slice(0, 80) ?? null);
    await this.db.query(
      `INSERT INTO sessions
        (id, user_id, device_name, user_agent, refresh_token_hash, expires_at, last_seen_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, now(), now())`,
      [
        sessionId,
        user.id,
        deviceName,
        input.userAgent ?? null,
        hashRefreshToken(refreshToken),
        this.buildSessionExpiry().toISOString(),
      ]
    );

    return {
      accessToken: this.issueAccessToken(user, sessionId),
      expiresIn: this.config.auth.accessTokenTtlSeconds,
      refreshToken,
      user: toPublicUser(user),
      sessionId,
    };
  }

  async refresh(refreshToken: string | undefined): Promise<{
    accessToken: string;
    expiresIn: number;
    refreshToken: string;
    user: PublicUser;
    sessionId: string;
  }> {
    if (!refreshToken) {
      throw unauthorized('AUTH_INVALID_SESSION', 'Missing refresh token');
    }
    const result = await this.db.query<SessionRow>(
      `SELECT * FROM sessions WHERE refresh_token_hash = $1 AND revoked_at IS NULL`,
      [hashRefreshToken(refreshToken)]
    );
    const session = result.rows[0];
    if (!session || new Date(session.expires_at).getTime() <= Date.now()) {
      throw unauthorized('AUTH_INVALID_SESSION', 'Invalid or expired session');
    }
    const userResult = await this.db.query<UserRow>('SELECT * FROM users WHERE id = $1', [
      session.user_id,
    ]);
    const user = userResult.rows[0];
    if (!user) {
      throw unauthorized('AUTH_INVALID_SESSION', 'Session user not found');
    }

    const nextRefreshToken = randomBytes(32).toString('base64url');
    await this.db.query(
      `UPDATE sessions
       SET refresh_token_hash = $1, expires_at = $2, last_seen_at = now()
       WHERE id = $3`,
      [hashRefreshToken(nextRefreshToken), this.buildSessionExpiry().toISOString(), session.id]
    );

    return {
      accessToken: this.issueAccessToken(user, session.id),
      expiresIn: this.config.auth.accessTokenTtlSeconds,
      refreshToken: nextRefreshToken,
      user: toPublicUser(user),
      sessionId: session.id,
    };
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) {
      return;
    }
    await this.db.query(
      'UPDATE sessions SET revoked_at = now() WHERE refresh_token_hash = $1 AND revoked_at IS NULL',
      [hashRefreshToken(refreshToken)]
    );
  }

  async getCurrentUser(userId: string): Promise<PublicUser> {
    const result = await this.db.query<UserRow>('SELECT * FROM users WHERE id = $1', [userId]);
    const user = result.rows[0];
    if (!user) {
      throw unauthorized('AUTH_UNAUTHORIZED', 'User not found');
    }
    return toPublicUser(user);
  }

  async listSessions(userId: string, currentSessionId: string): Promise<PublicSession[]> {
    const result = await this.db.query<SessionRow>(
      `SELECT * FROM sessions
       WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
       ORDER BY last_seen_at DESC`,
      [userId]
    );
    return result.rows.map((row) => toPublicSession(row, currentSessionId));
  }

  async revokeSession(userId: string, sessionId: string): Promise<void> {
    const result = await this.db.query(
      `UPDATE sessions SET revoked_at = now()
       WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
       RETURNING id`,
      [sessionId, userId]
    );
    if (!result.rows || result.rows.length === 0) {
      throw new ApiError(404, 'SESSION_NOT_FOUND', 'Session not found');
    }
  }
}

type LoginRateState = { count: number; resetAt: number };

class LoginRateLimiter {
  private readonly attempts = new Map<string, LoginRateState>();

  constructor(
    private readonly maxAttempts: number,
    private readonly windowSeconds: number
  ) {}

  assertAllowed(key: string): void {
    const entry = this.attempts.get(key);
    if (!entry) {
      return;
    }
    if (entry.resetAt <= Date.now()) {
      this.attempts.delete(key);
      return;
    }
    if (entry.count >= this.maxAttempts) {
      throw new ApiError(429, 'RATE_LIMITED', 'Too many login attempts, try again later');
    }
  }

  recordFailure(key: string): void {
    const now = Date.now();
    const entry = this.attempts.get(key);
    if (!entry || entry.resetAt <= now) {
      this.attempts.set(key, { count: 1, resetAt: now + this.windowSeconds * 1000 });
      return;
    }
    entry.count += 1;
  }

  reset(key: string): void {
    this.attempts.delete(key);
  }
}

const setRefreshCookie = (reply: FastifyReply, token: string, ctx: AuthContext): void => {
  reply.setCookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: ctx.cookieSecure,
    path: REFRESH_COOKIE_PATH,
    maxAge: ctx.config.auth.refreshTokenTtlSeconds,
  });
};

const clearRefreshCookie = (reply: FastifyReply, ctx: AuthContext): void => {
  reply.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: ctx.cookieSecure,
    path: REFRESH_COOKIE_PATH,
  });
};

export const registerAuthRoutes = (app: FastifyInstance, ctx: AuthContext): void => {
  const service = new AuthService(ctx);
  const limiter = new LoginRateLimiter(
    ctx.config.auth.loginMaxAttempts,
    ctx.config.auth.loginWindowSeconds
  );

  app.post('/api/auth/login', async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    const rateKey = `${request.ip}:${typeof body.username === 'string' ? normalizeUsername(body.username) : ''}`;
    limiter.assertAllowed(rateKey);
    try {
      const result = await service.login({
        username: body.username,
        password: body.password,
        deviceName: body.deviceName,
        userAgent: request.headers['user-agent'] ?? null,
      });
      limiter.reset(rateKey);
      setRefreshCookie(reply, result.refreshToken, ctx);
      return {
        accessToken: result.accessToken,
        expiresIn: result.expiresIn,
        user: result.user,
      };
    } catch (error) {
      if (error instanceof ApiError && error.code === 'AUTH_INVALID_CREDENTIALS') {
        limiter.recordFailure(rateKey);
      }
      throw error;
    }
  });

  app.post('/api/auth/refresh', async (request, reply) => {
    const refreshToken = request.cookies[REFRESH_COOKIE_NAME];
    const result = await service.refresh(refreshToken);
    setRefreshCookie(reply, result.refreshToken, ctx);
    return {
      accessToken: result.accessToken,
      expiresIn: result.expiresIn,
      user: result.user,
    };
  });

  app.post('/api/auth/logout', async (request, reply) => {
    await service.logout(request.cookies[REFRESH_COOKIE_NAME]);
    clearRefreshCookie(reply, ctx);
    return reply.code(204).send();
  });

  app.get('/api/auth/me', async (request) => {
    const auth = requireAuth(request, ctx.secret);
    return service.getCurrentUser(auth.sub);
  });

  app.get('/api/auth/sessions', async (request) => {
    const auth = requireAuth(request, ctx.secret);
    return { items: await service.listSessions(auth.sub, auth.sid) };
  });

  app.delete('/api/auth/sessions/:id', async (request, reply) => {
    const auth = requireAuth(request, ctx.secret);
    const params = request.params as { id?: string };
    if (!params.id) {
      throw badRequest('session id is required');
    }
    await service.revokeSession(auth.sub, params.id);
    return reply.code(204).send();
  });
};
