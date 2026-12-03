import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { config } from './backend/config.ts';
import { apiRateLimiter } from './backend/middleware/rateLimit.ts';
import { createAuthRouter } from './backend/routes/authRoutes.ts';
import { createPublicIconsRouter, createWebsiteRouter } from './backend/routes/websiteRoutes.ts';
import { startTelegramBot, stopTelegramBot } from './bot/bot.ts';
import { closeDb, getDb } from './database/db.ts';
import { createPublicHostingRouter } from './hosting/publisher/siteRouter.ts';

export async function createServerApp(): Promise<express.Express> {
  // Initialize SQLite database & run migrations
  getDb();

  const app = express();
  app.set('trust proxy', 1);

  // Body parsing
  app.use(express.json({ limit: '8mb' }));
  app.use(express.urlencoded({ extended: true, limit: '8mb' }));

  // Health endpoint
  app.get('/api/health', async (_req, res) => {
    const { isCloudflarePagesConfigured, shouldUseCloudflarePages } = await import('./backend/config.ts');
    res.json({
      ok: true,
      service: 'site-father',
      botConfigured: Boolean(config.telegramBotToken),
      allowBrowserDevAuth: config.allowBrowserDevAuth,
      botUsername: config.telegramBotUsername,
      storageDriver: config.storageDriver,
      cloudflarePagesConfigured: isCloudflarePagesConfigured(),
      hostingProvider: shouldUseCloudflarePages() ? 'cloudflare_pages' : 'local',
    });
  });

  // Public icon assets and API routes
  app.use('/api/icons', createPublicIconsRouter());
  app.use('/api/auth', apiRateLimiter, createAuthRouter());
  app.use('/api/websites', apiRateLimiter, createWebsiteRouter());

  // Public Static Website Hosting Engine (/s/:slug and /s/:slug/*)
  app.use(createPublicHostingRouter());

  // Error handler for multer / JSON payload errors
  app.use(
    (
      err: Error & { code?: string },
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err?.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: 'Upload exceeds maximum allowed file size.' });
      }
      if (err) {
        return res.status(400).json({ error: err.message || 'Bad request.' });
      }
      next();
    }
  );

  // Frontend serving (Vite dev middleware in dev, static dist/ in prod)
  if (config.nodeEnv === 'development') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (config.nodeEnv === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  return app;
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);

if (isDirectExecution) {
  const app = await createServerApp();
  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`[Site Father] Server listening on http://0.0.0.0:${config.port}`);
  });

  void startTelegramBot();

  const shutdown = () => {
    stopTelegramBot();
    closeDb();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
