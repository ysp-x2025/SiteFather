import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

const rawPort = Number.parseInt((process.env.PORT ?? '').trim() || '3000', 10);
const rawMaxUploadMb = Number.parseInt((process.env.MAX_UPLOAD_MB ?? '').trim() || '20', 10);

const sessionSecret =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const rawProvider = (process.env.HOSTING_PROVIDER ?? 'auto').trim().toLowerCase();

export const config = {
  port: Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 3000,
  nodeEnv: (process.env.NODE_ENV ?? '').trim() || 'development',
  appUrl: (process.env.APP_URL ?? '').trim().replace(/\/+$/, ''),
  publicSitesBaseUrl: (process.env.PUBLIC_SITES_BASE_URL ?? '').trim().replace(/\/+$/, ''),
  telegramBotToken: (process.env.TELEGRAM_BOT_TOKEN ?? '').trim(),
  telegramBotUsername: (process.env.TELEGRAM_BOT_USERNAME ?? '').trim().replace(/^@/, ''),
  allowBrowserDevAuth:
    process.env.ALLOW_BROWSER_DEV_AUTH !== 'false' &&
    !(
      (process.env.NODE_ENV ?? '').trim() === 'production' &&
      Boolean((process.env.TELEGRAM_BOT_TOKEN ?? '').trim())
    ),
  hostingProvider: (rawProvider === 'cloudflare_pages' || rawProvider === 'local'
    ? rawProvider
    : 'auto') as 'auto' | 'local' | 'cloudflare_pages',
  cfAccountId: (process.env.CF_ACCOUNT_ID ?? '').trim(),
  cfApiToken: (process.env.CF_API_TOKEN ?? '').trim(),
  databasePath:
    (process.env.DATABASE_PATH ?? '').trim() ||
    path.resolve(process.cwd(), 'storage', 'site-father.db'),
  storageRoot: path.resolve(
    (process.env.STORAGE_ROOT ?? '').trim() || path.resolve(process.cwd(), 'storage')
  ),
  storageDriver: 'local' as const,
  maxUploadBytes: (Number.isFinite(rawMaxUploadMb) && rawMaxUploadMb > 0 ? rawMaxUploadMb : 20) * 1024 * 1024,
  maxUncompressedZipBytes: 40 * 1024 * 1024,
  maxZipFiles: 250,
  sessionSecret,
};

export function isCloudflarePagesConfigured(): boolean {
  return Boolean(
    (process.env.CF_ACCOUNT_ID ?? config.cfAccountId).trim() &&
      (process.env.CF_API_TOKEN ?? config.cfApiToken).trim()
  );
}

export function shouldUseCloudflarePages(): boolean {
  const mode = (process.env.HOSTING_PROVIDER ?? config.hostingProvider).trim().toLowerCase();
  if (mode === 'local') return false;
  if (mode === 'cloudflare_pages') return true;
  return isCloudflarePagesConfigured();
}

export function getCloudflareCredentials(): { accountId: string; apiToken: string } {
  const accountId = (process.env.CF_ACCOUNT_ID ?? config.cfAccountId).trim();
  const apiToken = (process.env.CF_API_TOKEN ?? config.cfApiToken).trim();
  return { accountId, apiToken };
}

export function generatePagesShortId(length = 6): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function buildPagesProjectName(slug: string, pagesId: string): string {
  const cleanSlug = slug
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
  const cleanId = pagesId.toLowerCase().replace(/[^a-z0-9]/g, '') || 'site01';
  const maxSlugLen = Math.max(3, 58 - 1 - cleanId.length);
  const trimmedSlug = cleanSlug.slice(0, maxSlugLen).replace(/-+$/g, '') || 'site';
  return `${trimmedSlug}-${cleanId}`;
}

export function buildPagesDevUrl(slug: string, pagesId: string): string {
  return `https://${buildPagesProjectName(slug, pagesId)}.pages.dev`;
}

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

export function buildLocalHostingUrl(slug: string, reqHost?: string, reqProto?: string): string {
  const base =
    config.publicSitesBaseUrl && !config.publicSitesBaseUrl.includes('MY_APP_URL')
      ? config.publicSitesBaseUrl
      : resolveBaseUrl(reqHost, reqProto);
  return `${base}/s/${slug}`;
}

export function buildHostingUrl(slug: string, reqHost?: string, reqProto?: string): string {
  return buildLocalHostingUrl(slug, reqHost, reqProto);
}
