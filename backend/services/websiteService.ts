import { getDb } from '../../database/db.ts';
import {
  deleteCloudflarePagesProject,
  deployWebsiteStorageToCloudflarePages,
} from '../../hosting/publisher/cloudflarePagesPublisher.ts';
import { createSitePreviewToken } from '../../hosting/publisher/siteRouter.ts';
import { extractUploadedWebsiteFiles } from '../../hosting/publisher/zipExtractor.ts';
import { storageProvider } from '../../hosting/storage/localStorageProvider.ts';
import {
  buildLocalHostingUrl,
  buildPagesDevUrl,
  buildPagesProjectName,
  generatePagesShortId,
  isCloudflarePagesConfigured,
  shouldUseCloudflarePages,
} from '../config.ts';
import {
  validateCustomDomain,
  validateDescription,
  validateDisplayName,
  validateHtmlContent,
  validateSlug,
} from '../validators/siteValidator.ts';

export interface WebsiteRow {
  id: number;
  owner_id: number;
  display_name: string;
  description: string;
  slug: string;
  pages_id: string;
  cf_project_name: string | null;
  cf_deployment_id: string | null;
  icon_url: string | null;
  hosting_url: string;
  status: 'published' | 'paused' | 'draft';
  created_at: string;
  updated_at: string;
}

export interface WebsiteSummaryView extends WebsiteRow {
  target_pages_url: string;
  hosting_provider: 'cloudflare_pages' | 'local';
}

export interface WebsiteFileRow {
  id: number;
  website_id: number;
  file_path: string;
  storage_key: string;
  file_size: number;
  mime_type: string;
  created_at: string;
}

export interface WebsiteVersionRow {
  id: number;
  website_id: number;
  version_number: number;
  storage_location: string;
  created_at: string;
}

export interface WebsiteDetail extends WebsiteSummaryView {
  files: WebsiteFileRow[];
  versions: WebsiteVersionRow[];
  settings: Record<string, string>;
  preview_url: string;
}

const DEFAULT_SETTINGS: Record<string, string> = {
  visibility: 'public',
  clean_urls: 'true',
  custom_404: 'true',
  cache_max_age: '60',
  custom_domain: '',
};

function ensureWebsitePagesId(row: WebsiteRow): string {
  if (row.pages_id && row.pages_id.trim()) {
    return row.pages_id.trim();
  }
  const newPagesId = generatePagesShortId(6);
  const db = getDb();
  db.prepare('UPDATE websites SET pages_id = ? WHERE id = ?').run(newPagesId, row.id);
  return newPagesId;
}

function enrichWebsiteRow(row: WebsiteRow, reqHost?: string, reqProto?: string): WebsiteSummaryView {
  const pagesId = ensureWebsitePagesId(row);
  const targetPagesUrl = buildPagesDevUrl(row.slug, pagesId);
  const isPagesDeployed = Boolean(row.cf_deployment_id && row.hosting_url.endsWith('.pages.dev'));
  const resolvedHostingUrl = isPagesDeployed
    ? row.hosting_url
    : buildLocalHostingUrl(row.slug, reqHost, reqProto);

  return {
    ...row,
    pages_id: pagesId,
    hosting_url: resolvedHostingUrl,
    target_pages_url: targetPagesUrl,
    hosting_provider: isPagesDeployed ? 'cloudflare_pages' : 'local',
  };
}

async function maybeDeployToCloudflarePages(websiteId: number): Promise<void> {
  if (!shouldUseCloudflarePages()) {
    return;
  }

  if (!isCloudflarePagesConfigured()) {
    throw new Error(
      'Cloudflare Pages is enabled, but CF_ACCOUNT_ID and CF_API_TOKEN are not configured.'
    );
  }

  const db = getDb();
  const row = db
    .prepare(
      'SELECT id, owner_id, display_name, description, slug, pages_id, cf_project_name, cf_deployment_id, icon_url, hosting_url, status, created_at, updated_at FROM websites WHERE id = ?'
    )
    .get(websiteId) as WebsiteRow | undefined;

  if (!row) return;

  const pagesId = ensureWebsitePagesId(row);
  const desiredProjectName = buildPagesProjectName(row.slug, pagesId);
  const previousProjectName = row.cf_project_name;

  const settings = getWebsiteSettingsMap(row.id);
  const cacheMaxAge = Number.parseInt(settings.cache_max_age || '60', 10);

  const result = await deployWebsiteStorageToCloudflarePages({
    websiteId: row.id,
    projectName: desiredProjectName,
    iconUrl: row.icon_url,
    status: row.status,
    visibility: settings.visibility || 'public',
    cacheMaxAgeSeconds: Number.isFinite(cacheMaxAge) ? cacheMaxAge : 60,
  });

  db.prepare(
    `UPDATE websites
     SET cf_project_name = ?, cf_deployment_id = ?, hosting_url = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(result.projectName, result.deploymentId, result.hostingUrl, row.id);

  if (previousProjectName && previousProjectName !== desiredProjectName) {
    await deleteCloudflarePagesProject(previousProjectName);
  }
}

export function getWebsiteBySlug(slug: string): WebsiteRow | null {
  const db = getDb();
  const row = db
    .prepare(
      'SELECT id, owner_id, display_name, description, slug, pages_id, cf_project_name, cf_deployment_id, icon_url, hosting_url, status, created_at, updated_at FROM websites WHERE slug = ?'
    )
    .get(slug.toLowerCase().trim()) as WebsiteRow | undefined;
  return row ?? null;
}

export function getWebsiteSettingsMap(websiteId: number): Record<string, string> {
  const db = getDb();
  const rows = db
    .prepare('SELECT setting_key, setting_value FROM website_settings WHERE website_id = ?')
    .all(websiteId) as Array<{ setting_key: string; setting_value: string }>;

  const map: Record<string, string> = { ...DEFAULT_SETTINGS };
  for (const r of rows) {
    map[r.setting_key] = r.setting_value;
  }
  return map;
}

export function isSlugAvailable(slug: string, excludeWebsiteId?: number): boolean {
  const validation = validateSlug(slug);
  if (!validation.valid) return false;
  const db = getDb();
  const existing = excludeWebsiteId
    ? (db
        .prepare('SELECT id FROM websites WHERE slug = ? AND id != ?')
        .get(validation.normalized, excludeWebsiteId) as { id: number } | undefined)
    : (db
        .prepare('SELECT id FROM websites WHERE slug = ?')
        .get(validation.normalized) as { id: number } | undefined);
  return !existing;
}

export function listWebsitesByOwner(
  ownerId: number,
  search?: string,
  reqHost?: string,
  reqProto?: string
): WebsiteSummaryView[] {
  const db = getDb();
  const trimmed = (search ?? '').trim().toLowerCase();
  const rows = trimmed
    ? (db
        .prepare(
          `SELECT id, owner_id, display_name, description, slug, pages_id, cf_project_name, cf_deployment_id, icon_url, hosting_url, status, created_at, updated_at
           FROM websites
           WHERE owner_id = ? AND (LOWER(display_name) LIKE ? OR LOWER(slug) LIKE ? OR LOWER(description) LIKE ? OR LOWER(hosting_url) LIKE ?)
           ORDER BY datetime(updated_at) DESC, id DESC`
        )
        .all(ownerId, `%${trimmed}%`, `%${trimmed}%`, `%${trimmed}%`, `%${trimmed}%`) as WebsiteRow[])
    : (db
        .prepare(
          `SELECT id, owner_id, display_name, description, slug, pages_id, cf_project_name, cf_deployment_id, icon_url, hosting_url, status, created_at, updated_at
           FROM websites
           WHERE owner_id = ?
           ORDER BY datetime(updated_at) DESC, id DESC`
        )
        .all(ownerId) as WebsiteRow[]);

  return rows.map((row) => enrichWebsiteRow(row, reqHost, reqProto));
}

export function getWebsiteByIdForOwner(
  websiteId: number,
  ownerId: number,
  reqHost?: string,
  reqProto?: string
): WebsiteDetail | null {
  const db = getDb();
  const website = db
    .prepare(
      'SELECT id, owner_id, display_name, description, slug, pages_id, cf_project_name, cf_deployment_id, icon_url, hosting_url, status, created_at, updated_at FROM websites WHERE id = ? AND owner_id = ?'
    )
    .get(websiteId, ownerId) as WebsiteRow | undefined;

  if (!website) return null;

  const files = db
    .prepare(
      'SELECT id, website_id, file_path, storage_key, file_size, mime_type, created_at FROM website_files WHERE website_id = ? ORDER BY file_path ASC'
    )
    .all(website.id) as WebsiteFileRow[];

  const versions = db
    .prepare(
      'SELECT id, website_id, version_number, storage_location, created_at FROM website_versions WHERE website_id = ? ORDER BY version_number DESC'
    )
    .all(website.id) as WebsiteVersionRow[];

  const settings = getWebsiteSettingsMap(website.id);
  const enriched = enrichWebsiteRow(website, reqHost, reqProto);
  const localUrl = buildLocalHostingUrl(website.slug, reqHost, reqProto);
  const previewToken = createSitePreviewToken(website.id, website.owner_id);

  // If paused or private, owner preview uses authenticated local preview_token; otherwise open the live hosting_url
  const previewUrl =
    website.status === 'paused' || settings.visibility === 'private'
      ? `${localUrl}/?preview_token=${encodeURIComponent(previewToken)}`
      : enriched.hosting_provider === 'cloudflare_pages'
        ? enriched.hosting_url
        : `${localUrl}/?preview_token=${encodeURIComponent(previewToken)}`;

  return {
    ...enriched,
    preview_url: previewUrl,
    files,
    versions,
    settings,
  };
}

export async function createWebsite(params: {
  ownerId: number;
  displayName: string;
  description: string;
  slug: string;
  siteFileBuffer: Buffer;
  siteFileName: string;
  siteFileMime?: string;
  iconFile?: { buffer: Buffer; originalname: string } | null;
  reqHost?: string;
  reqProto?: string;
}): Promise<WebsiteDetail> {
  const nameCheck = validateDisplayName(params.displayName);
  if (!nameCheck.valid) throw new Error(nameCheck.error);

  const descCheck = validateDescription(params.description);
  if (!descCheck.valid) throw new Error(descCheck.error);

  const slugCheck = validateSlug(params.slug);
  if (!slugCheck.valid) throw new Error(slugCheck.error);

  if (!isSlugAvailable(slugCheck.normalized)) {
    throw new Error('Website URL already exists. Please choose a different URL name.');
  }

  if (shouldUseCloudflarePages() && !isCloudflarePagesConfigured()) {
    throw new Error(
      'Cloudflare Pages is enabled, but CF_ACCOUNT_ID and CF_API_TOKEN are missing.'
    );
  }

  const extractedFiles = extractUploadedWebsiteFiles(
    params.siteFileBuffer,
    params.siteFileName,
    params.siteFileMime
  );

  const db = getDb();
  const pagesId = generatePagesShortId(6);
  const initialHostingUrl = buildLocalHostingUrl(slugCheck.normalized, params.reqHost, params.reqProto);

  const websiteId = db.transaction(() => {
    const insertSite = db
      .prepare(
        `INSERT INTO websites (owner_id, display_name, description, slug, pages_id, icon_url, hosting_url, status)
         VALUES (?, ?, ?, ?, ?, NULL, ?, 'published')`
      )
      .run(
        params.ownerId,
        nameCheck.value,
        descCheck.value,
        slugCheck.normalized,
        pagesId,
        initialHostingUrl
      );

    const newId = Number(insertSite.lastInsertRowid);

    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
      db.prepare('INSERT INTO website_settings (website_id, setting_key, setting_value) VALUES (?, ?, ?)').run(
        newId,
        k,
        v
      );
    }

    return newId;
  })();

  try {
    const { storedFiles } = storageProvider.writeSiteBundle(websiteId, 1, extractedFiles);
    const iconUrl = params.iconFile
      ? storageProvider.saveIcon(websiteId, params.iconFile.originalname, params.iconFile.buffer)
      : null;

    db.transaction(() => {
      if (iconUrl) {
        db.prepare('UPDATE websites SET icon_url = ? WHERE id = ?').run(iconUrl, websiteId);
      }

      const insertFile = db.prepare(
        `INSERT INTO website_files (website_id, file_path, storage_key, file_size, mime_type)
         VALUES (?, ?, ?, ?, ?)`
      );
      for (const f of storedFiles) {
        insertFile.run(websiteId, f.filePath, f.storageKey, f.fileSize, f.mimeType);
      }

      db.prepare(
        'INSERT INTO website_versions (website_id, version_number, storage_location) VALUES (?, ?, ?)'
      ).run(websiteId, 1, `sites/${websiteId}/versions/v1`);
    })();

    await maybeDeployToCloudflarePages(websiteId);
  } catch (err) {
    db.prepare('DELETE FROM websites WHERE id = ?').run(websiteId);
    storageProvider.deleteWebsiteStorage(websiteId, null);
    throw err;
  }

  const created = getWebsiteByIdForOwner(websiteId, params.ownerId, params.reqHost, params.reqProto);
  if (!created) {
    throw new Error('Failed to load created website.');
  }
  return created;
}

export async function updateWebsiteInfo(params: {
  websiteId: number;
  ownerId: number;
  displayName?: string;
  description?: string;
  slug?: string;
  status?: 'published' | 'paused' | 'draft';
  reqHost?: string;
  reqProto?: string;
}): Promise<WebsiteDetail> {
  const existing = getWebsiteByIdForOwner(params.websiteId, params.ownerId, params.reqHost, params.reqProto);
  if (!existing) {
    throw new Error('Website not found or access denied.');
  }

  let nextName = existing.display_name;
  if (params.displayName !== undefined) {
    const check = validateDisplayName(params.displayName);
    if (!check.valid) throw new Error(check.error);
    nextName = check.value;
  }

  let nextDescription = existing.description;
  if (params.description !== undefined) {
    const check = validateDescription(params.description);
    if (!check.valid) throw new Error(check.error);
    nextDescription = check.value;
  }

  let nextSlug = existing.slug;
  if (params.slug !== undefined) {
    const check = validateSlug(params.slug);
    if (!check.valid) throw new Error(check.error);
    if (check.normalized !== existing.slug && !isSlugAvailable(check.normalized, existing.id)) {
      throw new Error('Website URL already exists. Please choose another.');
    }
    nextSlug = check.normalized;
  }

  let nextStatus = existing.status;
  if (params.status !== undefined) {
    if (!['published', 'paused', 'draft'].includes(params.status)) {
      throw new Error('Invalid hosting status.');
    }
    nextStatus = params.status;
  }

  const nextHostingUrl =
    existing.hosting_provider === 'cloudflare_pages'
      ? buildPagesDevUrl(nextSlug, existing.pages_id)
      : buildLocalHostingUrl(nextSlug, params.reqHost, params.reqProto);

  const db = getDb();
  db.prepare(
    `UPDATE websites
     SET display_name = ?, description = ?, slug = ?, hosting_url = ?, status = ?, updated_at = datetime('now')
     WHERE id = ? AND owner_id = ?`
  ).run(nextName, nextDescription, nextSlug, nextHostingUrl, nextStatus, existing.id, params.ownerId);

  if (nextSlug !== existing.slug || nextStatus !== existing.status) {
    await maybeDeployToCloudflarePages(existing.id);
  }

  return getWebsiteByIdForOwner(existing.id, params.ownerId, params.reqHost, params.reqProto)!;
}

export async function updateWebsiteIcon(params: {
  websiteId: number;
  ownerId: number;
  iconBuffer: Buffer;
  originalName: string;
  reqHost?: string;
  reqProto?: string;
}): Promise<WebsiteDetail> {
  const existing = getWebsiteByIdForOwner(params.websiteId, params.ownerId, params.reqHost, params.reqProto);
  if (!existing) {
    throw new Error('Website not found or access denied.');
  }

  const newIconUrl = storageProvider.saveIcon(existing.id, params.originalName, params.iconBuffer);
  storageProvider.deleteIconByUrl(existing.icon_url);

  const db = getDb();
  db.prepare(`UPDATE websites SET icon_url = ?, updated_at = datetime('now') WHERE id = ? AND owner_id = ?`).run(
    newIconUrl,
    existing.id,
    params.ownerId
  );

  await maybeDeployToCloudflarePages(existing.id);

  return getWebsiteByIdForOwner(existing.id, params.ownerId, params.reqHost, params.reqProto)!;
}

export async function replaceWebsiteBundle(params: {
  websiteId: number;
  ownerId: number;
  fileBuffer: Buffer;
  fileName: string;
  fileMime?: string;
  reqHost?: string;
  reqProto?: string;
}): Promise<WebsiteDetail> {
  const existing = getWebsiteByIdForOwner(params.websiteId, params.ownerId, params.reqHost, params.reqProto);
  if (!existing) {
    throw new Error('Website not found or access denied.');
  }

  const extractedFiles = extractUploadedWebsiteFiles(params.fileBuffer, params.fileName, params.fileMime);
  const db = getDb();
  const maxRow = db
    .prepare('SELECT COALESCE(MAX(version_number), 0) AS max_ver FROM website_versions WHERE website_id = ?')
    .get(existing.id) as { max_ver: number };
  const nextVersion = maxRow.max_ver + 1;

  const { storedFiles } = storageProvider.writeSiteBundle(existing.id, nextVersion, extractedFiles);

  db.transaction(() => {
    db.prepare('DELETE FROM website_files WHERE website_id = ?').run(existing.id);
    const insertFile = db.prepare(
      'INSERT INTO website_files (website_id, file_path, storage_key, file_size, mime_type) VALUES (?, ?, ?, ?, ?)'
    );
    for (const f of storedFiles) {
      insertFile.run(existing.id, f.filePath, f.storageKey, f.fileSize, f.mimeType);
    }

    db.prepare(
      'INSERT INTO website_versions (website_id, version_number, storage_location) VALUES (?, ?, ?)'
    ).run(existing.id, nextVersion, `sites/${existing.id}/versions/v${nextVersion}`);

    db.prepare(`UPDATE websites SET status = 'published', updated_at = datetime('now') WHERE id = ?`).run(
      existing.id
    );
  })();

  await maybeDeployToCloudflarePages(existing.id);

  return getWebsiteByIdForOwner(existing.id, params.ownerId, params.reqHost, params.reqProto)!;
}

export function getWebsiteSourceFile(params: {
  websiteId: number;
  ownerId: number;
  filePath?: string;
}): { filePath: string; content: string; editableFiles: string[] } {
  const existing = getWebsiteByIdForOwner(params.websiteId, params.ownerId);
  if (!existing) {
    throw new Error('Website not found or access denied.');
  }

  const editableExtensions = ['.html', '.htm', '.css', '.js', '.mjs', '.json', '.txt', '.svg', '.xml'];
  const editableFiles = existing.files
    .map((f) => f.file_path)
    .filter((p) => editableExtensions.some((ext) => p.toLowerCase().endsWith(ext)));

  const targetRel = params.filePath?.trim() || 'index.html';
  const content = storageProvider.readSiteFileText(existing.id, targetRel);

  return { filePath: targetRel, content, editableFiles };
}

export async function saveWebsiteSourceFile(params: {
  websiteId: number;
  ownerId: number;
  filePath?: string;
  content: string;
  reqHost?: string;
  reqProto?: string;
}): Promise<WebsiteDetail> {
  const existing = getWebsiteByIdForOwner(params.websiteId, params.ownerId, params.reqHost, params.reqProto);
  if (!existing) {
    throw new Error('Website not found or access denied.');
  }

  const targetRel = (params.filePath ?? 'index.html').trim() || 'index.html';
  if (targetRel.toLowerCase() === 'index.html' || targetRel.toLowerCase().endsWith('.html')) {
    const htmlCheck = validateHtmlContent(params.content);
    if (!htmlCheck.valid) {
      throw new Error(htmlCheck.error || 'Invalid HTML content.');
    }
  }

  const storedFiles = storageProvider.writeSingleEditableFile(existing.id, targetRel, params.content);

  const db = getDb();
  const maxRow = db
    .prepare('SELECT COALESCE(MAX(version_number), 0) AS max_ver FROM website_versions WHERE website_id = ?')
    .get(existing.id) as { max_ver: number };
  const nextVersion = maxRow.max_ver + 1;
  const storageLoc = storageProvider.snapshotCurrentToVersion(existing.id, nextVersion);

  db.transaction(() => {
    db.prepare('DELETE FROM website_files WHERE website_id = ?').run(existing.id);
    const insertFile = db.prepare(
      'INSERT INTO website_files (website_id, file_path, storage_key, file_size, mime_type) VALUES (?, ?, ?, ?, ?)'
    );
    for (const f of storedFiles) {
      insertFile.run(existing.id, f.filePath, f.storageKey, f.fileSize, f.mimeType);
    }

    db.prepare(
      'INSERT INTO website_versions (website_id, version_number, storage_location) VALUES (?, ?, ?)'
    ).run(existing.id, nextVersion, storageLoc);

    db.prepare(`UPDATE websites SET updated_at = datetime('now') WHERE id = ?`).run(existing.id);
  })();

  await maybeDeployToCloudflarePages(existing.id);

  return getWebsiteByIdForOwner(existing.id, params.ownerId, params.reqHost, params.reqProto)!;
}

export async function restoreWebsiteVersion(params: {
  websiteId: number;
  ownerId: number;
  versionNumber: number;
  reqHost?: string;
  reqProto?: string;
}): Promise<WebsiteDetail> {
  const existing = getWebsiteByIdForOwner(params.websiteId, params.ownerId, params.reqHost, params.reqProto);
  if (!existing) {
    throw new Error('Website not found or access denied.');
  }

  const versionExists = existing.versions.some((v) => v.version_number === params.versionNumber);
  if (!versionExists) {
    throw new Error(`Version v${params.versionNumber} does not exist.`);
  }

  const storedFiles = storageProvider.restoreVersionToCurrent(existing.id, params.versionNumber);

  const db = getDb();
  const maxRow = db
    .prepare('SELECT COALESCE(MAX(version_number), 0) AS max_ver FROM website_versions WHERE website_id = ?')
    .get(existing.id) as { max_ver: number };
  const nextVersion = maxRow.max_ver + 1;
  const storageLoc = storageProvider.snapshotCurrentToVersion(existing.id, nextVersion);

  db.transaction(() => {
    db.prepare('DELETE FROM website_files WHERE website_id = ?').run(existing.id);
    const insertFile = db.prepare(
      'INSERT INTO website_files (website_id, file_path, storage_key, file_size, mime_type) VALUES (?, ?, ?, ?, ?)'
    );
    for (const f of storedFiles) {
      insertFile.run(existing.id, f.filePath, f.storageKey, f.fileSize, f.mimeType);
    }

    db.prepare(
      'INSERT INTO website_versions (website_id, version_number, storage_location) VALUES (?, ?, ?)'
    ).run(existing.id, nextVersion, storageLoc);

    db.prepare(`UPDATE websites SET status = 'published', updated_at = datetime('now') WHERE id = ?`).run(
      existing.id
    );
  })();

  await maybeDeployToCloudflarePages(existing.id);

  return getWebsiteByIdForOwner(existing.id, params.ownerId, params.reqHost, params.reqProto)!;
}

export async function updateWebsiteSettings(params: {
  websiteId: number;
  ownerId: number;
  settings: Record<string, string>;
  reqHost?: string;
  reqProto?: string;
}): Promise<WebsiteDetail> {
  const existing = getWebsiteByIdForOwner(params.websiteId, params.ownerId, params.reqHost, params.reqProto);
  if (!existing) {
    throw new Error('Website not found or access denied.');
  }

  const allowedKeys = new Set([
    'visibility',
    'clean_urls',
    'custom_404',
    'cache_max_age',
    'custom_domain',
  ]);

  const sanitizedEntries: Array<[string, string]> = [];
  for (const [key, rawVal] of Object.entries(params.settings)) {
    if (!allowedKeys.has(key)) continue;
    const val = String(rawVal ?? '').trim();

    if (key === 'visibility') {
      if (!['public', 'unlisted', 'private'].includes(val)) {
        throw new Error('Visibility must be public, unlisted, or private.');
      }
      sanitizedEntries.push([key, val]);
    } else if (key === 'clean_urls' || key === 'custom_404') {
      sanitizedEntries.push([key, val === 'false' ? 'false' : 'true']);
    } else if (key === 'cache_max_age') {
      const num = Number.parseInt(val, 10);
      if (!Number.isFinite(num) || num < 0 || num > 31536000) {
        throw new Error('Cache max-age must be between 0 and 31536000 seconds.');
      }
      sanitizedEntries.push([key, String(num)]);
    } else if (key === 'custom_domain') {
      const check = validateCustomDomain(val);
      if (!check.valid) throw new Error(check.error);
      sanitizedEntries.push([key, check.value]);
    }
  }

  const db = getDb();
  db.transaction(() => {
    const upsert = db.prepare(
      `INSERT INTO website_settings (website_id, setting_key, setting_value)
       VALUES (?, ?, ?)
       ON CONFLICT(website_id, setting_key) DO UPDATE SET setting_value = excluded.setting_value`
    );
    for (const [k, v] of sanitizedEntries) {
      upsert.run(existing.id, k, v);
    }
    db.prepare(`UPDATE websites SET updated_at = datetime('now') WHERE id = ?`).run(existing.id);
  })();

  await maybeDeployToCloudflarePages(existing.id);

  return getWebsiteByIdForOwner(existing.id, params.ownerId, params.reqHost, params.reqProto)!;
}

export async function syncWebsiteToCloudflarePages(
  websiteId: number,
  ownerId: number,
  reqHost?: string,
  reqProto?: string
): Promise<WebsiteDetail> {
  const existing = getWebsiteByIdForOwner(websiteId, ownerId, reqHost, reqProto);
  if (!existing) {
    throw new Error('Website not found or access denied.');
  }
  if (!isCloudflarePagesConfigured()) {
    throw new Error(
      'Cloudflare Pages credentials are not configured yet. Add CF_ACCOUNT_ID and CF_API_TOKEN to your server environment.'
    );
  }
  await maybeDeployToCloudflarePages(existing.id);
  return getWebsiteByIdForOwner(existing.id, ownerId, reqHost, reqProto)!;
}

export async function deleteWebsite(websiteId: number, ownerId: number): Promise<boolean> {
  const db = getDb();
  const existing = db
    .prepare('SELECT id, icon_url, cf_project_name FROM websites WHERE id = ? AND owner_id = ?')
    .get(websiteId, ownerId) as
    | { id: number; icon_url: string | null; cf_project_name: string | null }
    | undefined;

  if (!existing) {
    return false;
  }

  await deleteCloudflarePagesProject(existing.cf_project_name);
  db.prepare('DELETE FROM websites WHERE id = ? AND owner_id = ?').run(websiteId, ownerId);
  storageProvider.deleteWebsiteStorage(websiteId, existing.icon_url);
  return true;
}
