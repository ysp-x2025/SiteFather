import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getDb } from '../../database/db.ts';
import { config } from '../config.ts';

export interface UserRecord {
  id: number;
  telegram_id: string;
  username: string | null;
  first_name: string;
  created_at: string;
}

export interface AuthenticatedRequest extends Request {
  authUser?: UserRecord;
}

export interface VerifiedTelegramUser {
  telegramId: string;
  username: string | null;
  firstName: string;
}

export function verifyTelegramInitData(
  initDataRaw: string,
  botToken: string,
  maxAgeSeconds = 86400
): VerifiedTelegramUser {
  if (!initDataRaw || !botToken) {
    throw new Error('Missing Telegram initData or bot token.');
  }

  const params = new URLSearchParams(initDataRaw);
  const hash = params.get('hash');
  if (!hash) {
    throw new Error('Missing Telegram initData signature hash.');
  }

  const authDateStr = params.get('auth_date');
  const authDate = authDateStr ? Number.parseInt(authDateStr, 10) : 0;
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDate) || authDate <= 0 || nowSec - authDate > maxAgeSeconds) {
    throw new Error('Telegram initData has expired. Please reopen the Mini App.');
  }

  const pairs: string[] = [];
  params.forEach((value, key) => {
    if (key !== 'hash') {
      pairs.push(`${key}=${value}`);
    }
  });
  pairs.sort((a, b) => a.localeCompare(b));
  const dataCheckString = pairs.join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const computedHash = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest('hex');

  const hashBuf = Buffer.from(hash, 'hex');
  const computedBuf = Buffer.from(computedHash, 'hex');
  if (hashBuf.length !== computedBuf.length || !crypto.timingSafeEqual(hashBuf, computedBuf)) {
    throw new Error('Invalid Telegram initData signature.');
  }

  const userJson = params.get('user');
  if (!userJson) {
    throw new Error('Missing user payload in Telegram initData.');
  }

  let parsedUser: { id?: number | string; username?: string; first_name?: string };
  try {
    parsedUser = JSON.parse(userJson);
  } catch {
    throw new Error('Malformed user JSON in Telegram initData.');
  }

  if (!parsedUser.id) {
    throw new Error('Missing Telegram user ID in initData.');
  }

  return {
    telegramId: String(parsedUser.id),
    username: parsedUser.username ? String(parsedUser.username) : null,
    firstName: parsedUser.first_name ? String(parsedUser.first_name) : 'Telegram User',
  };
}

export function upsertUser(input: VerifiedTelegramUser): UserRecord {
  const db = getDb();
  const existing = db
    .prepare('SELECT id, telegram_id, username, first_name, created_at FROM users WHERE telegram_id = ?')
    .get(input.telegramId) as UserRecord | undefined;

  if (existing) {
    if (existing.username !== input.username || existing.first_name !== input.firstName) {
      db.prepare('UPDATE users SET username = ?, first_name = ? WHERE id = ?').run(
        input.username,
        input.firstName,
        existing.id
      );
      return {
        ...existing,
        username: input.username,
        first_name: input.firstName,
      };
    }
    return existing;
  }

  const info = db
    .prepare('INSERT INTO users (telegram_id, username, first_name) VALUES (?, ?, ?)')
    .run(input.telegramId, input.username, input.firstName);

  return db
    .prepare('SELECT id, telegram_id, username, first_name, created_at FROM users WHERE id = ?')
    .get(info.lastInsertRowid) as UserRecord;
}

export function signSessionToken(user: UserRecord): string {
  const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7;
  const payload = Buffer.from(
    JSON.stringify({ uid: user.id, tid: user.telegram_id, exp }),
    'utf-8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string): UserRecord | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      uid?: number;
      tid?: string;
      exp?: number;
    };
    if (!decoded.uid || !decoded.tid || !decoded.exp) return null;
    if (decoded.exp < Math.floor(Date.now() / 1000)) return null;

    const db = getDb();
    const user = db
      .prepare('SELECT id, telegram_id, username, first_name, created_at FROM users WHERE id = ? AND telegram_id = ?')
      .get(decoded.uid, decoded.tid) as UserRecord | undefined;
    return user ?? null;
  } catch {
    return null;
  }
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const initData = req.header('X-Telegram-Init-Data') || '';
  const authHeader = req.header('Authorization') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (initData) {
    if (!config.telegramBotToken) {
      res.status(503).json({
        error: 'Server TELEGRAM_BOT_TOKEN is not configured to verify Telegram initData.',
      });
      return;
    }
    try {
      const verified = verifyTelegramInitData(initData, config.telegramBotToken);
      req.authUser = upsertUser(verified);
      next();
      return;
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Invalid Telegram authentication.',
      });
      return;
    }
  }

  if (bearerToken) {
    const user = verifySessionToken(bearerToken);
    if (user) {
      req.authUser = user;
      next();
      return;
    }
    res.status(401).json({ error: 'Invalid or expired session token.' });
    return;
  }

  res.status(401).json({
    error: 'Authentication required. Open Site Father inside Telegram or start a preview session.',
  });
}
