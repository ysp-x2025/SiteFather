import path from 'node:path';
import express from 'express';
import mime from 'mime-types';
import multer from 'multer';
import { storageProvider } from '../../hosting/storage/localStorageProvider.ts';
import { config } from '../config.ts';
import { type AuthenticatedRequest, requireAuth } from '../middleware/auth.ts';
import { uploadRateLimiter } from '../middleware/rateLimit.ts';
import {
  createWebsite,
  deleteWebsite,
  getWebsiteByIdForOwner,
  getWebsiteSourceFile,
  isSlugAvailable,
  listWebsitesByOwner,
  replaceWebsiteBundle,
  restoreWebsiteVersion,
  saveWebsiteSourceFile,
  syncWebsiteToCloudflarePages,
  updateWebsiteIcon,
  updateWebsiteInfo,
  updateWebsiteSettings,
} from '../services/websiteService.ts';
import {
  ALLOWED_ICON_EXTENSIONS,
  ALLOWED_ICON_MIME_TYPES,
  validateSlug,
} from '../validators/siteValidator.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.maxUploadBytes,
    files: 2,
  },
});

function getRequestOriginParts(req: express.Request): { reqHost?: string; reqProto?: string } {
  const reqHost = req.get('x-forwarded-host') || req.get('host') || undefined;
  const reqProto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  return { reqHost, reqProto };
}

function validateUploadedIcon(file?: Express.Multer.File): void {
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Website icon exceeds maximum size (5 MB).');
  }
  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_ICON_EXTENSIONS.has(ext) && !ALLOWED_ICON_MIME_TYPES.has(file.mimetype)) {
    throw new Error('Unsupported icon format. Allowed formats: PNG, JPG, JPEG, WEBP, ICO.');
  }
}

export function createPublicIconsRouter(): express.Router {
  const router = express.Router();
  router.get('/:filename', (req, res) => {
    const resolved = storageProvider.resolveIconPath(req.params.filename);
    if (!resolved) {
      return res.status(404).json({ error: 'Icon not found.' });
    }
    const contentType = String(mime.lookup(resolved) || 'image/png');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.sendFile(resolved);
  });
  return router;
}

export function createWebsiteRouter(): express.Router {
  const router = express.Router();

  router.use(requireAuth);

  // GET /api/websites?search=...
  router.get('/', (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const { reqHost, reqProto } = getRequestOriginParts(req);
    const websites = listWebsitesByOwner(user.id, search, reqHost, reqProto);
    return res.json({ websites });
  });

  // GET /api/websites/check-slug?slug=myportfolio&excludeId=1
  router.get('/check-slug', (req: AuthenticatedRequest, res) => {
    const rawSlug = typeof req.query.slug === 'string' ? req.query.slug : '';
    const excludeId =
      typeof req.query.excludeId === 'string' ? Number.parseInt(req.query.excludeId, 10) : undefined;
    const validation = validateSlug(rawSlug);
    if (!validation.valid) {
      return res.json({
        available: false,
        valid: false,
        normalized: validation.normalized,
        error: validation.error,
      });
    }
    const available = isSlugAvailable(
      validation.normalized,
      Number.isFinite(excludeId) ? excludeId : undefined
    );
    return res.json({
      available,
      valid: true,
      normalized: validation.normalized,
      error: available ? undefined : 'Website URL already exists.',
    });
  });

  // POST /api/websites
  router.post(
    '/',
    uploadRateLimiter,
    upload.fields([
      { name: 'siteFile', maxCount: 1 },
      { name: 'icon', maxCount: 1 },
    ]),
    async (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const filesMap = (req.files as Record<string, Express.Multer.File[]> | undefined) || {};
      const siteFile = filesMap.siteFile?.[0];
      const iconFile = filesMap.icon?.[0];

      if (!siteFile) {
        return res.status(400).json({ error: 'Please upload an index.html file or .zip website archive.' });
      }

      try {
        validateUploadedIcon(iconFile);
        const { reqHost, reqProto } = getRequestOriginParts(req);
        const website = await createWebsite({
          ownerId: user.id,
          displayName: String(req.body?.displayName ?? ''),
          description: String(req.body?.description ?? ''),
          slug: String(req.body?.slug ?? ''),
          siteFileBuffer: siteFile.buffer,
          siteFileName: siteFile.originalname,
          siteFileMime: siteFile.mimetype,
          iconFile: iconFile ? { buffer: iconFile.buffer, originalname: iconFile.originalname } : null,
          reqHost,
          reqProto,
        });
        return res.status(201).json({ website });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to create website.';
        const status = message.includes('already exists') ? 409 : 400;
        return res.status(status).json({ error: message });
      }
    }
  );

  // GET /api/websites/:id
  router.get('/:id', (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const websiteId = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(websiteId)) {
      return res.status(400).json({ error: 'Invalid website ID.' });
    }
    const { reqHost, reqProto } = getRequestOriginParts(req);
    const website = getWebsiteByIdForOwner(websiteId, user.id, reqHost, reqProto);
    if (!website) {
      return res.status(404).json({ error: 'Website not found.' });
    }
    return res.json({ website });
  });

  // PATCH /api/websites/:id
  router.patch('/:id', async (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const websiteId = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(websiteId)) {
      return res.status(400).json({ error: 'Invalid website ID.' });
    }
    try {
      const { reqHost, reqProto } = getRequestOriginParts(req);
      const website = await updateWebsiteInfo({
        websiteId,
        ownerId: user.id,
        displayName: req.body?.displayName,
        description: req.body?.description,
        slug: req.body?.slug,
        status: req.body?.status,
        reqHost,
        reqProto,
      });
      return res.json({ website });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update website.';
      const status = message.includes('not found') ? 404 : message.includes('already exists') ? 409 : 400;
      return res.status(status).json({ error: message });
    }
  });

  // POST /api/websites/:id/publish-pages
  router.post('/:id/publish-pages', async (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const websiteId = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(websiteId)) {
      return res.status(400).json({ error: 'Invalid website ID.' });
    }
    try {
      const { reqHost, reqProto } = getRequestOriginParts(req);
      const website = await syncWebsiteToCloudflarePages(websiteId, user.id, reqHost, reqProto);
      return res.json({ website });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to publish to Cloudflare Pages.';
      return res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  // POST /api/websites/:id/icon
  router.post(
    '/:id/icon',
    uploadRateLimiter,
    upload.single('icon'),
    async (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const websiteId = Number.parseInt(req.params.id, 10);
      if (!Number.isFinite(websiteId)) {
        return res.status(400).json({ error: 'Invalid website ID.' });
      }
      if (!req.file) {
        return res.status(400).json({ error: 'Please select an icon image file.' });
      }
      try {
        validateUploadedIcon(req.file);
        const { reqHost, reqProto } = getRequestOriginParts(req);
        const website = await updateWebsiteIcon({
          websiteId,
          ownerId: user.id,
          iconBuffer: req.file.buffer,
          originalName: req.file.originalname,
          reqHost,
          reqProto,
        });
        return res.json({ website });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to update icon.';
        return res.status(message.includes('not found') ? 404 : 400).json({ error: message });
      }
    }
  );

  // POST /api/websites/:id/upload
  router.post(
    '/:id/upload',
    uploadRateLimiter,
    upload.single('siteFile'),
    async (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const websiteId = Number.parseInt(req.params.id, 10);
      if (!Number.isFinite(websiteId)) {
        return res.status(400).json({ error: 'Invalid website ID.' });
      }
      if (!req.file) {
        return res.status(400).json({ error: 'Please upload an HTML file or .zip archive.' });
      }
      try {
        const { reqHost, reqProto } = getRequestOriginParts(req);
        const website = await replaceWebsiteBundle({
          websiteId,
          ownerId: user.id,
          fileBuffer: req.file.buffer,
          fileName: req.file.originalname,
          fileMime: req.file.mimetype,
          reqHost,
          reqProto,
        });
        return res.json({ website });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to upload website files.';
        return res.status(message.includes('not found') ? 404 : 400).json({ error: message });
      }
    }
  );

  // GET /api/websites/:id/source?file=index.html
  router.get('/:id/source', (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const websiteId = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(websiteId)) {
      return res.status(400).json({ error: 'Invalid website ID.' });
    }
    const filePath = typeof req.query.file === 'string' ? req.query.file : 'index.html';
    try {
      const result = getWebsiteSourceFile({ websiteId, ownerId: user.id, filePath });
      return res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load source file.';
      return res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  // PUT /api/websites/:id/source
  router.put('/:id/source', async (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const websiteId = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(websiteId)) {
      return res.status(400).json({ error: 'Invalid website ID.' });
    }
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    const filePath = typeof req.body?.filePath === 'string' ? req.body.filePath : 'index.html';
    try {
      const { reqHost, reqProto } = getRequestOriginParts(req);
      const website = await saveWebsiteSourceFile({
        websiteId,
        ownerId: user.id,
        filePath,
        content,
        reqHost,
        reqProto,
      });
      return res.json({ website });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save HTML.';
      return res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  // GET /api/websites/:id/download-source
  router.get('/:id/download-source', (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const websiteId = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(websiteId)) {
      return res.status(400).json({ error: 'Invalid website ID.' });
    }
    const filePath = typeof req.query.file === 'string' ? req.query.file : 'index.html';
    try {
      const website = getWebsiteByIdForOwner(websiteId, user.id);
      if (!website) {
        return res.status(404).json({ error: 'Website not found.' });
      }
      const { content } = getWebsiteSourceFile({ websiteId, ownerId: user.id, filePath });
      const downloadName = path.posix.basename(filePath) || 'index.html';
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${website.slug}-${downloadName}"`);
      return res.send(content);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to download source.';
      return res.status(400).json({ error: message });
    }
  });

  // GET /api/websites/:id/backup
  router.get('/:id/backup', (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const websiteId = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(websiteId)) {
      return res.status(400).json({ error: 'Invalid website ID.' });
    }
    const website = getWebsiteByIdForOwner(websiteId, user.id);
    if (!website) {
      return res.status(404).json({ error: 'Website not found.' });
    }
    const zipBuffer = storageProvider.createZipBufferFromCurrent(website.id);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${website.slug}-backup.zip"`);
    return res.send(zipBuffer);
  });

  // POST /api/websites/:id/versions/:versionNumber/restore
  router.post('/:id/versions/:versionNumber/restore', async (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const websiteId = Number.parseInt(req.params.id, 10);
    const versionNumber = Number.parseInt(req.params.versionNumber, 10);
    if (!Number.isFinite(websiteId) || !Number.isFinite(versionNumber)) {
      return res.status(400).json({ error: 'Invalid website or version ID.' });
    }
    try {
      const { reqHost, reqProto } = getRequestOriginParts(req);
      const website = await restoreWebsiteVersion({
        websiteId,
        ownerId: user.id,
        versionNumber,
        reqHost,
        reqProto,
      });
      return res.json({ website });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to restore version.';
      return res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  // GET /api/websites/:id/versions/:versionNumber/download
  router.get('/:id/versions/:versionNumber/download', (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const websiteId = Number.parseInt(req.params.id, 10);
    const versionNumber = Number.parseInt(req.params.versionNumber, 10);
    if (!Number.isFinite(websiteId) || !Number.isFinite(versionNumber)) {
      return res.status(400).json({ error: 'Invalid website or version ID.' });
    }
    const website = getWebsiteByIdForOwner(websiteId, user.id);
    if (!website) {
      return res.status(404).json({ error: 'Website not found.' });
    }
    try {
      const zipBuffer = storageProvider.createZipBufferFromVersion(website.id, versionNumber);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${website.slug}-v${versionNumber}.zip"`
      );
      return res.send(zipBuffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Version archive not found.';
      return res.status(404).json({ error: message });
    }
  });

  // PUT /api/websites/:id/settings
  router.put('/:id/settings', async (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const websiteId = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(websiteId)) {
      return res.status(400).json({ error: 'Invalid website ID.' });
    }
    try {
      const { reqHost, reqProto } = getRequestOriginParts(req);
      const website = await updateWebsiteSettings({
        websiteId,
        ownerId: user.id,
        settings: req.body?.settings && typeof req.body.settings === 'object' ? req.body.settings : req.body,
        reqHost,
        reqProto,
      });
      return res.json({ website });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update settings.';
      return res.status(message.includes('not found') ? 404 : 400).json({ error: message });
    }
  });

  // DELETE /api/websites/:id
  router.delete('/:id', async (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const websiteId = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(websiteId)) {
      return res.status(400).json({ error: 'Invalid website ID.' });
    }
    const deleted = await deleteWebsite(websiteId, user.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Website not found.' });
    }
    return res.json({ deleted: true, id: websiteId });
  });

  return router;
}
