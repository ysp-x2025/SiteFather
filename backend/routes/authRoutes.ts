import express from 'express';
import { config } from '../config.ts';
import {
  type AuthenticatedRequest,
  requireAuth,
  signSessionToken,
  upsertUser,
  verifyTelegramInitData,
} from '../middleware/auth.ts';
import { listWebsitesByOwner } from '../services/websiteService.ts';

export function createAuthRouter(): express.Router {
  const router = express.Router();

  router.post('/telegram', (req, res) => {
    const initData =
      typeof req.body?.initData === 'string'
        ? req.body.initData
        : req.header('X-Telegram-Init-Data') || '';

    if (!initData) {
      return res.status(400).json({ error: 'Missing Telegram initData.' });
    }
    if (!config.telegramBotToken) {
      return res.status(503).json({
        error: 'Server TELEGRAM_BOT_TOKEN is not configured.',
      });
    }

    try {
      const verified = verifyTelegramInitData(initData, config.telegramBotToken);
      const user = upsertUser(verified);
      return res.json({
        user,
        authMode: 'telegram',
        botUsername: config.telegramBotUsername,
      });
    } catch (err) {
      return res.status(401).json({
        error: err instanceof Error ? err.message : 'Telegram authentication failed.',
      });
    }
  });

  // Preview/development browser authentication outside Telegram WebApp
  router.post('/browser-session', (req, res) => {
    if (!config.allowBrowserDevAuth) {
      return res.status(403).json({
        error: 'Browser preview login is disabled in production. Open Site Father inside Telegram.',
      });
    }

    const profile = typeof req.body?.profile === 'string' ? req.body.profile : 'default';
    const safeProfile = profile.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'default';
    const telegramId = `browser_${safeProfile}`;
    const firstName =
      typeof req.body?.firstName === 'string' && req.body.firstName.trim()
        ? req.body.firstName.trim().slice(0, 32)
        : 'Preview Developer';

    const user = upsertUser({
      telegramId,
      username: `preview_${safeProfile}`,
      firstName,
    });
    const token = signSessionToken(user);

    return res.json({
      user,
      token,
      authMode: 'browser_preview',
      botUsername: config.telegramBotUsername,
    });
  });

  router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const reqHost = req.get('x-forwarded-host') || req.get('host');
    const reqProto = req.get('x-forwarded-proto') || req.protocol;
    const websites = listWebsitesByOwner(user.id, undefined, reqHost, reqProto);
    return res.json({
      user,
      websiteCount: websites.length,
      botUsername: config.telegramBotUsername,
    });
  });

  return router;
}
