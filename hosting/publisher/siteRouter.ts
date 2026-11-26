import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import mime from 'mime-types';
import { config } from '../../backend/config.ts';
import { getWebsiteBySlug, getWebsiteSettingsMap } from '../../backend/services/websiteService.ts';
import { storageProvider } from '../storage/localStorageProvider.ts';

export function createSitePreviewToken(websiteId: number, ownerId: number): string {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const payload = `${websiteId}.${ownerId}.${exp}`;
  const sig = crypto.createHmac('sha256', config.sessionSecret).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

export function verifySitePreviewToken(token: string, websiteId: number, ownerId: number): boolean {
  const parts = token.split('.');
  if (parts.length !== 4) return false;
  const [tid, oid, expStr, sig] = parts;
  if (Number(tid) !== websiteId || Number(oid) !== ownerId) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;

  const expected = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(`${tid}.${oid}.${expStr}`)
    .digest('hex');
  const sigBuf = Buffer.from(sig, 'hex');
  const expBuf = Buffer.from(expected, 'hex');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

function renderStatusPage(title: string, message: string, statusCode: number): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} — Site Father</title>
  <style>
    body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center; background:#17212b; color:#fff; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; padding:24px; }
    .box { max-width:420px; width:100%; background:#232e3c; border:1px solid #2b3947; border-radius:16px; padding:28px; text-align:center; }
    .code { font-size:13px; color:#50a8eb; font-weight:600; letter-spacing:0.06em; margin-bottom:8px; }
    h1 { font-size:20px; margin:0 0 10px; font-weight:600; }
    p { font-size:14px; line-height:1.5; color:#8b9bab; margin:0; }
  </style>
</head>
<body>
  <div class="box">
    <div class="code">HTTP ${statusCode}</div>
    <h1>${title}</h1>
    <p>${message}</p>
  </div>
</body>
</html>`;
}

export function createPublicHostingRouter(): express.Router {
  const router = express.Router();

  // Serve hosted static site files at /s/:slug and /s/:slug/*
  router.get(['/s/:slug', '/s/:slug/*'], (req, res) => {
    const rawWildcard = (req.params as Record<string, string>)[0];
    if (rawWildcard === undefined && !req.path.endsWith('/')) {
      const queryIndex = req.originalUrl.indexOf('?');
      const querySuffix = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : '';
      return res.redirect(302, `/s/${encodeURIComponent(req.params.slug)}/${querySuffix}`);
    }

    const slug = (req.params.slug || '').toLowerCase().trim();
    const website = getWebsiteBySlug(slug);

    if (!website) {
      return res
        .status(404)
        .type('html')
        .send(renderStatusPage('Website Not Found', 'No published website exists at this URL.', 404));
    }

    const settings = getWebsiteSettingsMap(website.id);
    const visibility = settings.visibility || 'public';
    const previewToken = typeof req.query.preview_token === 'string' ? req.query.preview_token : '';
    const hasOwnerPreview = previewToken
      ? verifySitePreviewToken(previewToken, website.id, website.owner_id)
      : false;

    if (website.status === 'paused' && !hasOwnerPreview) {
      return res
        .status(503)
        .type('html')
        .send(
          renderStatusPage(
            'Hosting Paused',
            'This website is currently paused by its owner in Site Father.',
            503
          )
        );
    }

    if (visibility === 'private' && !hasOwnerPreview) {
      return res
        .status(403)
        .type('html')
        .send(
          renderStatusPage(
            'Private Website',
            'This website is set to private visibility. Only the owner can preview it.',
            403
          )
        );
    }

    // Serve uploaded website icon at /s/:slug/__sf-icon or fallback /favicon.ico
    const requestedRel = (rawWildcard || '').replace(/^\/+/, '');

    if (requestedRel === '__sf-icon' && website.icon_url?.startsWith('/api/icons/')) {
      const iconFile = website.icon_url.slice('/api/icons/'.length);
      const iconPath = storageProvider.resolveIconPath(iconFile);
      if (iconPath) {
        const iconMime = mime.lookup(iconPath) || 'image/png';
        res.setHeader('Content-Type', String(iconMime));
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.sendFile(iconPath);
      }
    }

    const siteCurrentDir = storageProvider.getSiteCurrentDir(website.id);
    let targetRel = requestedRel || 'index.html';

    // Support clean directory paths
    if (targetRel.endsWith('/')) {
      targetRel = `${targetRel}index.html`;
    }

    let resolvedPath: string;
    try {
      resolvedPath = storageProvider.resolveConfined(siteCurrentDir, targetRel);
    } catch {
      return res
        .status(403)
        .type('html')
        .send(renderStatusPage('Forbidden', 'Invalid file path.', 403));
    }

    // If clean URLs enabled and file not found, try .html suffix or folder/index.html
    if (!fs.existsSync(resolvedPath) || fs.statSync(resolvedPath).isDirectory()) {
      if (fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isDirectory()) {
        const dirIndex = storageProvider.resolveConfined(siteCurrentDir, path.posix.join(targetRel, 'index.html'));
        if (fs.existsSync(dirIndex)) {
          resolvedPath = dirIndex;
          targetRel = path.posix.join(targetRel, 'index.html');
        }
      } else if (settings.clean_urls !== 'false' && !path.posix.extname(targetRel)) {
        const htmlCandidate = storageProvider.resolveConfined(siteCurrentDir, `${targetRel}.html`);
        if (fs.existsSync(htmlCandidate) && fs.statSync(htmlCandidate).isFile()) {
          resolvedPath = htmlCandidate;
          targetRel = `${targetRel}.html`;
        }
      }
    }

    // Fallback favicon.ico to custom uploaded icon if site bundle has no favicon.ico
    if (
      targetRel === 'favicon.ico' &&
      (!fs.existsSync(resolvedPath) || !fs.statSync(resolvedPath).isFile()) &&
      website.icon_url?.startsWith('/api/icons/')
    ) {
      const iconFile = website.icon_url.slice('/api/icons/'.length);
      const iconPath = storageProvider.resolveIconPath(iconFile);
      if (iconPath) {
        const iconMime = mime.lookup(iconPath) || 'image/png';
        res.setHeader('Content-Type', String(iconMime));
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.sendFile(iconPath);
      }
    }

    if (!fs.existsSync(resolvedPath) || !fs.statSync(resolvedPath).isFile()) {
      // Custom 404.html if uploaded inside the site
      const custom404 = storageProvider.resolveConfined(siteCurrentDir, '404.html');
      if (settings.custom_404 !== 'false' && fs.existsSync(custom404) && fs.statSync(custom404).isFile()) {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.status(404).type('html').sendFile(custom404);
      }
      return res
        .status(404)
        .type('html')
        .send(renderStatusPage('Page Not Found', 'The requested file does not exist on this site.', 404));
    }

    const contentType = String(mime.lookup(resolvedPath) || 'application/octet-stream');
    const cacheSeconds = Number.parseInt(settings.cache_max_age || '60', 10);
    const cacheControl =
      Number.isFinite(cacheSeconds) && cacheSeconds >= 0
        ? `public, max-age=${cacheSeconds}`
        : 'public, max-age=60';

    // Security & isolation headers for hosted untrusted static sites
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
    );

    // Inject website icon as favicon if HTML doesn't already declare one and an icon was uploaded
    if (
      (contentType.includes('text/html') || targetRel.endsWith('.html') || targetRel.endsWith('.htm')) &&
      website.icon_url?.startsWith('/api/icons/')
    ) {
      let html = fs.readFileSync(resolvedPath, 'utf-8');
      if (!/rel=["'](?:shortcut )?icon["']/i.test(html)) {
        const iconTag = `<link rel="icon" href="/s/${encodeURIComponent(slug)}/__sf-icon" />`;
        if (/<\/head>/i.test(html)) {
          html = html.replace(/<\/head>/i, `  ${iconTag}\n</head>`);
        } else {
          html = `${iconTag}\n${html}`;
        }
      }
      return res.send(html);
    }

    return res.sendFile(resolvedPath);
  });

  return router;
}
