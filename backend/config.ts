import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

const rawPort = Number.parseInt(process.env.PORT ?? '3000', 10);
const rawMaxUploadMb = Number.parseInt(process.env.MAX_UPLOAD_MB ?? '20', 10);

const sessionSecret =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

export const config = {
  port: Number.isFinite(rawPort) ? rawPort : 3000,
  nodeEnv: process.env.NODE_ENV ?? 'development',
  appUrl: (process.env.APP_URL ?? '').replace(/\/+$/, ''),
  publicSitesBaseUrl: (process.env.PUBLIC_SITES_BASE_URL ?? '').replace(/\/+$/, ''),
  telegramBotToken: (process.env.TELEGRAM_BOT_TOKEN ?? '').trim(),
  telegramBotUsername: (process.env.TELEGRAM_BOT_USERNAME ?? '').trim().replace(/^@/, ''),
  allowBrowserDevAuth:
    process.env.ALLOW_BROWSER_DEV_AUTH !== 'false' &&
    !(process.env.NODE_ENV === 'production' && Boolean((process.env.TELEGRAM_BOT_TOKEN ?? '').trim())),
  databasePath: process.env.DATABASE_PATH ?? path.resolve(process.cwd(), 'storage', 'site-father.db'),
  storageRoot: path.resolve(process.env.STORAGE_ROOT ?? path.resolve(process.cwd(), 'storage')),
  storageDriver: (process.env.STORAGE_DRIVER ?? 'local') as 'local' | 'r2',
  maxUploadBytes: (Number.isFinite(rawMaxUploadMb) ? rawMaxUploadMb : 20) * 1024 * 1024,
  maxUncompressedZipBytes: 40 * 1024 * 1024,
  maxZipFiles: 250,
  sessionSecret,
};

export function resolveBaseUrl(reqHost?: string, reqProto?: string): string {
  if (config.appUrl && !config.appUrl.includes('MY_APP_URL')) {
    return config.appUrl;
  }
  if (reqHost) {
    const proto = reqProto || 'https';
    return `${proto}://${reqHost}`;
  }
  return `http://localhost:${config.port}`;
}

export function buildHostingUrl(slug: string, reqHost?: string, reqProto?: string): string {
  const base =
    config.publicSitesBaseUrl && !config.publicSitesBaseUrl.includes('MY_APP_URL')
      ? config.publicSitesBaseUrl
      : resolveBaseUrl(reqHost, reqProto);
  return `${base}/s/${slug}`;
}
