import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

  // Frontend serving (Vite dev middleware in dev, static dist/ in non-dev)
  if (config.nodeEnv === 'development') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    } else if (config.nodeEnv !== 'test') {
      app.get('/', (_req, res) => {
        res.status(200).json({ ok: true, service: 'site-father' });
      });
    }
  }

  return app;
}

const currentFile = fileURLToPath(import.meta.url);
const isDirectExecution =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(currentFile);

if (isDirectExecution) {
  try {
    const app = await createServerApp();
    const server = app.listen(config.port, '0.0.0.0', () => {
      console.log(`[Site Father] Server listening on http://0.0.0.0:${config.port}`);
    });

    void startTelegramBot().catch((err) => {
      console.error('[Site Father Bot] Startup error:', err);
    });

    const shutdown = () => {
      stopTelegramBot();
      try {
        closeDb();
      } catch {
        // Ignore close errors during shutdown
      }
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 3000).unref();
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (err) {
    console.error('[Site Father] Fatal startup error:', err);
    process.exit(1);
  }
}
