import fs from 'node:fs';
import path from 'node:path';
import { blake3 } from '@noble/hashes/blake3.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import mime from 'mime-types';
import { getCloudflareCredentials } from '../../backend/config.ts';
import { storageProvider } from '../storage/localStorageProvider.ts';

const CF_API_BASE = 'https://api.cloudflare.com/client/v4';
const MAX_UPLOAD_BATCH_BYTES = 35 * 1024 * 1024;
const MAX_UPLOAD_BATCH_FILES = 200;

interface CloudflareApiResponse<T> {
  success: boolean;
  errors?: Array<{ code?: number; message?: string }>;
  messages?: Array<{ message?: string }>;
  result: T;
}

interface PagesAssetEntry {
  urlPath: string;
  key: string;
  base64Value: string;
  contentType: string;
  byteLength: number;
}

export interface CloudflareDeploymentResult {
  projectName: string;
  deploymentId: string;
  hostingUrl: string;
  deploymentUrl: string;
}

export function hashPagesAsset(content: Buffer, filePath: string): string {
  const base64Content = content.toString('base64');
  const extWithoutDot = path.posix.extname(filePath).replace(/^\./, '').toLowerCase();
  const input = Buffer.from(`${base64Content}${extWithoutDot}`, 'utf-8');
  return bytesToHex(blake3(input)).slice(0, 32);
}

async function cfRequest<T>(
  endpointPath: string,
  init: RequestInit,
  token: string
): Promise<{ status: number; data: CloudflareApiResponse<T> }> {
  const res = await fetch(`${CF_API_BASE}${endpointPath}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
  });

  const text = await res.text();
  let parsed: CloudflareApiResponse<T>;
  try {
    parsed = JSON.parse(text) as CloudflareApiResponse<T>;
  } catch {
    throw new Error(`Cloudflare API returned invalid response (HTTP ${res.status}).`);
  }

  return { status: res.status, data: parsed };
}

function formatCfErrors(data: CloudflareApiResponse<unknown>, fallback: string): string {
  if (Array.isArray(data.errors) && data.errors.length > 0) {
    return data.errors.map((e) => e.message || `Error ${e.code ?? ''}`).join('; ');
  }
  return fallback;
}

async function ensurePagesProject(
  accountId: string,
  apiToken: string,
  projectName: string
): Promise<void> {
  const getRes = await cfRequest<{ name: string; subdomain?: string }>(
    `/accounts/${encodeURIComponent(accountId)}/pages/projects/${encodeURIComponent(projectName)}`,
    { method: 'GET' },
    apiToken
  );

  if (getRes.status === 200 && getRes.data.success) {
    return;
  }

  if (getRes.status !== 404) {
    throw new Error(formatCfErrors(getRes.data, 'Failed to verify Cloudflare Pages project.'));
  }

  const createRes = await cfRequest<{ name: string; subdomain?: string }>(
    `/accounts/${encodeURIComponent(accountId)}/pages/projects`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: projectName,
        production_branch: 'main',
      }),
    },
    apiToken
  );

  if (!createRes.data.success) {
    throw new Error(formatCfErrors(createRes.data, 'Failed to create Cloudflare Pages project.'));
  }
}

async function getUploadToken(
  accountId: string,
  apiToken: string,
  projectName: string
): Promise<string> {
  const res = await cfRequest<{ jwt: string }>(
    `/accounts/${encodeURIComponent(accountId)}/pages/projects/${encodeURIComponent(projectName)}/upload-token`,
    { method: 'GET' },
    apiToken
  );

  if (!res.data.success || !res.data.result?.jwt) {
    throw new Error(formatCfErrors(res.data, 'Failed to obtain Cloudflare Pages upload token.'));
  }

  return res.data.result.jwt;
}

async function checkMissingHashes(uploadJwt: string, hashes: string[]): Promise<Set<string>> {
  if (hashes.length === 0) return new Set();
  const res = await cfRequest<string[]>(
    '/pages/assets/check-missing',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hashes }),
    },
    uploadJwt
  );

  if (!res.data.success || !Array.isArray(res.data.result)) {
    // Fallback to uploading all hashes if check-missing fails softly
    return new Set(hashes);
  }
  return new Set(res.data.result);
}

async function uploadAssetsBatched(uploadJwt: string, entries: PagesAssetEntry[]): Promise<void> {
  if (entries.length === 0) return;

  let batch: PagesAssetEntry[] = [];
  let batchBytes = 0;

  const flush = async () => {
    if (batch.length === 0) return;
    const payload = batch.map((entry) => ({
      key: entry.key,
      value: entry.base64Value,
      metadata: { contentType: entry.contentType },
      base64: true,
    }));

    const res = await cfRequest<unknown>(
      '/pages/assets/upload',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      uploadJwt
    );

    if (!res.data.success) {
      throw new Error(formatCfErrors(res.data, 'Failed to upload static assets to Cloudflare Pages.'));
    }

    batch = [];
    batchBytes = 0;
  };

  for (const entry of entries) {
    if (
      batch.length >= MAX_UPLOAD_BATCH_FILES ||
      (batch.length > 0 && batchBytes + entry.base64Value.length > MAX_UPLOAD_BATCH_BYTES)
    ) {
      await flush();
    }
    batch.push(entry);
    batchBytes += entry.base64Value.length;
  }

  await flush();
}

async function upsertHashes(uploadJwt: string, hashes: string[]): Promise<void> {
  if (hashes.length === 0) return;
  const res = await cfRequest<unknown>(
    '/pages/assets/upsert-hashes',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hashes }),
    },
    uploadJwt
  );

  if (!res.data.success) {
    throw new Error(formatCfErrors(res.data, 'Failed to register asset hashes on Cloudflare Pages.'));
  }
}

async function createPagesDeployment(params: {
  accountId: string;
  apiToken: string;
  projectName: string;
  manifest: Record<string, string>;
  headersContent?: string;
}): Promise<{ id: string; url: string }> {
  const form = new FormData();
  form.append('manifest', JSON.stringify(params.manifest));
  form.append('branch', 'main');
  if (params.headersContent) {
    form.append('_headers', new Blob([params.headersContent], { type: 'text/plain' }), '_headers');
  }

  const res = await cfRequest<{ id: string; url?: string }>(
    `/accounts/${encodeURIComponent(params.accountId)}/pages/projects/${encodeURIComponent(
      params.projectName
    )}/deployments`,
    {
      method: 'POST',
      body: form,
    },
    params.apiToken
  );

  if (!res.data.success || !res.data.result?.id) {
    throw new Error(formatCfErrors(res.data, 'Failed to create Cloudflare Pages deployment.'));
  }

  return {
    id: res.data.result.id,
    url: res.data.result.url || `https://${params.projectName}.pages.dev`,
  };
}

export async function deployFilesToCloudflarePages(params: {
  projectName: string;
  files: Array<{ relPath: string; content: Buffer }>;
  cacheMaxAgeSeconds?: number;
}): Promise<CloudflareDeploymentResult> {
  const { accountId, apiToken } = getCloudflareCredentials();
  if (!accountId || !apiToken) {
    throw new Error(
      'Cloudflare Pages credentials are not configured. Set CF_ACCOUNT_ID and CF_API_TOKEN.'
    );
  }

  await ensurePagesProject(accountId, apiToken, params.projectName);
  const uploadJwt = await getUploadToken(accountId, apiToken, params.projectName);

  const assetMap = new Map<string, PagesAssetEntry>();
  const manifest: Record<string, string> = {};

  for (const file of params.files) {
    const cleanRel = file.relPath.replace(/^\/+/, '');
    const urlPath = `/${cleanRel}`;
    const key = hashPagesAsset(file.content, cleanRel);
    const contentType = String(mime.lookup(cleanRel) || 'application/octet-stream');

    manifest[urlPath] = key;
    if (!assetMap.has(key)) {
      assetMap.set(key, {
        urlPath,
        key,
        base64Value: file.content.toString('base64'),
        contentType,
        byteLength: file.content.byteLength,
      });
    }
  }

  const allHashes = Array.from(assetMap.keys());
  const missingHashes = await checkMissingHashes(uploadJwt, allHashes);
  const missingEntries = Array.from(assetMap.values()).filter((e) => missingHashes.has(e.key));

  await uploadAssetsBatched(uploadJwt, missingEntries);
  await upsertHashes(uploadJwt, allHashes);

  const maxAge =
    Number.isFinite(params.cacheMaxAgeSeconds) && (params.cacheMaxAgeSeconds ?? 60) >= 0
      ? params.cacheMaxAgeSeconds
      : 60;

  const headersFile = [
    '/*',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: no-referrer',
    `  Cache-Control: public, max-age=${maxAge}`,
  ].join('\n');

  const deployment = await createPagesDeployment({
    accountId,
    apiToken,
    projectName: params.projectName,
    manifest,
    headersContent: headersFile,
  });

  return {
    projectName: params.projectName,
    deploymentId: deployment.id,
    hostingUrl: `https://${params.projectName}.pages.dev`,
    deploymentUrl: deployment.url,
  };
}

export async function deployWebsiteStorageToCloudflarePages(params: {
  websiteId: number;
  projectName: string;
  iconUrl: string | null;
  status: 'published' | 'paused' | 'draft';
  visibility: string;
  cacheMaxAgeSeconds?: number;
}): Promise<CloudflareDeploymentResult> {
  if (params.status === 'paused' || params.visibility === 'private') {
    const title = params.status === 'paused' ? 'Hosting Paused' : 'Private Website';
    const message =
      params.status === 'paused'
        ? 'This website is currently paused by its owner in Site Father.'
        : 'This website is set to private visibility in Site Father.';
    const statusHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} — Site Father</title>
  <style>
    body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center; background:#17212b; color:#fff; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; padding:24px; }
    .box { max-width:420px; width:100%; background:#232e3c; border:1px solid #2b3947; border-radius:16px; padding:28px; text-align:center; }
    h1 { font-size:20px; margin:0 0 10px; font-weight:600; }
    p { font-size:14px; line-height:1.5; color:#8b9bab; margin:0; }
  </style>
</head>
<body>
  <div class="box">
    <h1>${title}</h1>
    <p>${message}</p>
  </div>
</body>
</html>`;
    return deployFilesToCloudflarePages({
      projectName: params.projectName,
      files: [{ relPath: 'index.html', content: Buffer.from(statusHtml, 'utf-8') }],
      cacheMaxAgeSeconds: 10,
    });
  }

  const storedFiles = storageProvider.scanCurrentFiles(params.websiteId);
  const currentDir = storageProvider.getSiteCurrentDir(params.websiteId);

  let iconBuffer: Buffer | null = null;
  if (params.iconUrl?.startsWith('/api/icons/')) {
    const iconFile = params.iconUrl.slice('/api/icons/'.length);
    const iconPath = storageProvider.resolveIconPath(iconFile);
    if (iconPath && fs.existsSync(iconPath)) {
      iconBuffer = fs.readFileSync(iconPath);
    }
  }

  const bundleFiles: Array<{ relPath: string; content: Buffer }> = [];
  let hasFaviconIco = false;

  for (const meta of storedFiles) {
    const fullPath = storageProvider.resolveConfined(currentDir, meta.filePath);
    let content = fs.readFileSync(fullPath);
    if (meta.filePath.toLowerCase() === 'favicon.ico') {
      hasFaviconIco = true;
    }
    if (
      iconBuffer &&
      (meta.filePath.toLowerCase().endsWith('.html') || meta.filePath.toLowerCase().endsWith('.htm'))
    ) {
      let html = content.toString('utf-8');
      if (!/rel=["'](?:shortcut )?icon["']/i.test(html)) {
        const iconTag = '<link rel="icon" href="/__sf-icon.png" />';
        html = /<\/head>/i.test(html)
          ? html.replace(/<\/head>/i, `  ${iconTag}\n</head>`)
          : `${iconTag}\n${html}`;
        content = Buffer.from(html, 'utf-8');
      }
    }
    bundleFiles.push({ relPath: meta.filePath, content });
  }

  if (iconBuffer) {
    bundleFiles.push({ relPath: '__sf-icon.png', content: iconBuffer });
    if (!hasFaviconIco) {
      bundleFiles.push({ relPath: 'favicon.ico', content: iconBuffer });
    }
  }

  return deployFilesToCloudflarePages({
    projectName: params.projectName,
    files: bundleFiles,
    cacheMaxAgeSeconds: params.cacheMaxAgeSeconds,
  });
}

export async function deleteCloudflarePagesProject(projectName: string | null | undefined): Promise<void> {
  if (!projectName) return;
  const { accountId, apiToken } = getCloudflareCredentials();
  if (!accountId || !apiToken) return;

  try {
    await cfRequest<unknown>(
      `/accounts/${encodeURIComponent(accountId)}/pages/projects/${encodeURIComponent(projectName)}`,
      { method: 'DELETE' },
      apiToken
    );
  } catch {
    // Best-effort cleanup so local deletion isn't blocked if project was already deleted remotely
  }
}
