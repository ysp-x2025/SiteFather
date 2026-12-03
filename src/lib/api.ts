import type { AuthUser, HealthInfo, WebsiteDetail, WebsiteSummary } from '../types.ts';
import { getTelegramInitData } from './telegram.ts';

let memorySessionToken = '';

export function setMemorySessionToken(token: string): void {
  memorySessionToken = token;
}

export function getAuthHeaders(extraHeaders?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extraHeaders || {}) };
  const initData = getTelegramInitData();
  if (initData) {
    headers['X-Telegram-Init-Data'] = initData;
  } else if (memorySessionToken) {
    headers['Authorization'] = `Bearer ${memorySessionToken}`;
  }
  return headers;
}

async function handleJsonResponse<T>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;
  if (!res.ok) {
    const message = data?.error || `Request failed with status ${res.status}`;
    throw new Error(message);
  }
  return data as T;
}

export async function fetchHealth(): Promise<HealthInfo> {
  const res = await fetch('/api/health');
  return handleJsonResponse<HealthInfo>(res);
}

export async function authenticateSession(): Promise<{
  user: AuthUser;
  authMode: 'telegram' | 'browser_preview';
  botUsername: string;
}> {
  const initData = getTelegramInitData();
  if (initData) {
    const res = await fetch('/api/auth/telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData }),
    });
    return handleJsonResponse(res);
  }

  const res = await fetch('/api/auth/browser-session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile: 'default', firstName: 'Preview Developer' }),
  });
  const data = await handleJsonResponse<{
    user: AuthUser;
    token: string;
    authMode: 'browser_preview';
    botUsername: string;
  }>(res);
  setMemorySessionToken(data.token);
  return { user: data.user, authMode: data.authMode, botUsername: data.botUsername };
}

export async function listWebsites(search = ''): Promise<WebsiteSummary[]> {
  const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
  const res = await fetch(`/api/websites${qs}`, {
    headers: getAuthHeaders(),
  });
  const data = await handleJsonResponse<{ websites: WebsiteSummary[] }>(res);
  return data.websites;
}

export async function checkSlugAvailability(
  slug: string,
  excludeId?: number
): Promise<{ available: boolean; valid: boolean; normalized: string; error?: string }> {
  const params = new URLSearchParams({ slug });
  if (excludeId) params.set('excludeId', String(excludeId));
  const res = await fetch(`/api/websites/check-slug?${params.toString()}`, {
    headers: getAuthHeaders(),
  });
  return handleJsonResponse(res);
}

export async function createWebsiteRequest(formData: FormData): Promise<WebsiteDetail> {
  const res = await fetch('/api/websites', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: formData,
  });
  const data = await handleJsonResponse<{ website: WebsiteDetail }>(res);
  return data.website;
}

export async function getWebsiteDetail(id: number): Promise<WebsiteDetail> {
  const res = await fetch(`/api/websites/${id}`, {
    headers: getAuthHeaders(),
  });
  const data = await handleJsonResponse<{ website: WebsiteDetail }>(res);
  return data.website;
}

export async function updateWebsiteInfoRequest(
  id: number,
  payload: {
    displayName?: string;
    description?: string;
    slug?: string;
    status?: 'published' | 'paused' | 'draft';
  }
): Promise<WebsiteDetail> {
  const res = await fetch(`/api/websites/${id}`, {
    method: 'PATCH',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await handleJsonResponse<{ website: WebsiteDetail }>(res);
  return data.website;
}

export async function updateWebsiteIconRequest(id: number, iconFile: File): Promise<WebsiteDetail> {
  const fd = new FormData();
  fd.append('icon', iconFile);
  const res = await fetch(`/api/websites/${id}/icon`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: fd,
  });
  const data = await handleJsonResponse<{ website: WebsiteDetail }>(res);
  return data.website;
}

export async function uploadWebsiteBundleRequest(id: number, siteFile: File): Promise<WebsiteDetail> {
  const fd = new FormData();
  fd.append('siteFile', siteFile);
  const res = await fetch(`/api/websites/${id}/upload`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: fd,
  });
  const data = await handleJsonResponse<{ website: WebsiteDetail }>(res);
  return data.website;
}

export async function getWebsiteSourceRequest(
  id: number,
  filePath = 'index.html'
): Promise<{ filePath: string; content: string; editableFiles: string[] }> {
  const res = await fetch(`/api/websites/${id}/source?file=${encodeURIComponent(filePath)}`, {
    headers: getAuthHeaders(),
  });
  return handleJsonResponse(res);
}

export async function saveWebsiteSourceRequest(
  id: number,
  filePath: string,
  content: string
): Promise<WebsiteDetail> {
  const res = await fetch(`/api/websites/${id}/source`, {
    method: 'PUT',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ filePath, content }),
  });
  const data = await handleJsonResponse<{ website: WebsiteDetail }>(res);
  return data.website;
}

export async function updateWebsiteSettingsRequest(
  id: number,
  settings: Record<string, string>
): Promise<WebsiteDetail> {
  const res = await fetch(`/api/websites/${id}/settings`, {
    method: 'PUT',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ settings }),
  });
  const data = await handleJsonResponse<{ website: WebsiteDetail }>(res);
  return data.website;
}

export async function restoreWebsiteVersionRequest(
  id: number,
  versionNumber: number
): Promise<WebsiteDetail> {
  const res = await fetch(`/api/websites/${id}/versions/${versionNumber}/restore`, {
    method: 'POST',
    headers: getAuthHeaders(),
  });
  const data = await handleJsonResponse<{ website: WebsiteDetail }>(res);
  return data.website;
}

export async function publishWebsiteToPagesRequest(id: number): Promise<WebsiteDetail> {
  const res = await fetch(`/api/websites/${id}/publish-pages`, {
    method: 'POST',
    headers: getAuthHeaders(),
  });
  const data = await handleJsonResponse<{ website: WebsiteDetail }>(res);
  return data.website;
}

export async function deleteWebsiteRequest(id: number): Promise<void> {
  const res = await fetch(`/api/websites/${id}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  await handleJsonResponse<{ deleted: boolean }>(res);
}

export async function downloadAuthenticatedFile(url: string, fallbackFileName: string): Promise<void> {
  const res = await fetch(url, { headers: getAuthHeaders() });
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/);
  const fileName = match?.[1] || fallbackFileName;
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(blobUrl);
}
