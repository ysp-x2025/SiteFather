import path from 'node:path';

export const RESERVED_SLUGS = new Set([
  'api',
  'admin',
  'app',
  'assets',
  'auth',
  'bot',
  'cdn',
  'dashboard',
  'health',
  'help',
  'hosting',
  'icons',
  'login',
  'public',
  'root',
  's',
  'settings',
  'site',
  'sites',
  'static',
  'status',
  'storage',
  'system',
  'telegram',
  'uploads',
  'www',
]);

export const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])?$/;

export const ALLOWED_ICON_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.ico']);

export const ALLOWED_ICON_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
]);

export const ALLOWED_SITE_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.css',
  '.js',
  '.mjs',
  '.json',
  '.txt',
  '.xml',
  '.svg',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.avif',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.mp4',
  '.webm',
  '.mp3',
  '.wav',
  '.ogg',
  '.pdf',
  '.webmanifest',
  '.map',
]);

export const BLOCKED_EXECUTABLE_EXTENSIONS = new Set([
  '.php',
  '.phtml',
  '.exe',
  '.dll',
  '.bat',
  '.cmd',
  '.sh',
  '.bash',
  '.zsh',
  '.ps1',
  '.py',
  '.rb',
  '.pl',
  '.cgi',
  '.jsp',
  '.asp',
  '.aspx',
  '.jar',
  '.war',
  '.so',
  '.dylib',
  '.bin',
  '.msi',
  '.deb',
  '.rpm',
]);

export function sanitizeSlugInput(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function validateSlug(slug: string): { valid: boolean; normalized: string; error?: string } {
  const normalized = slug.toLowerCase().trim();
  if (!normalized) {
    return { valid: false, normalized, error: 'Website URL name is required.' };
  }
  if (normalized.length < 3 || normalized.length > 48) {
    return {
      valid: false,
      normalized,
      error: 'Website URL name must be between 3 and 48 characters.',
    };
  }
  if (!SLUG_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Use only lowercase letters, numbers, and hyphens (no leading or trailing hyphen).',
    };
  }
  if (RESERVED_SLUGS.has(normalized)) {
    return {
      valid: false,
      normalized,
      error: `"${normalized}" is a reserved URL name. Please choose another.`,
    };
  }
  return { valid: true, normalized };
}

export function validateDisplayName(name: string): { valid: boolean; value: string; error?: string } {
  const value = name.trim().replace(/\s+/g, ' ');
  if (value.length < 2 || value.length > 64) {
    return {
      valid: false,
      value,
      error: 'Website display name must be between 2 and 64 characters.',
    };
  }
  return { valid: true, value };
}

export function validateDescription(description: string): { valid: boolean; value: string; error?: string } {
  const value = description.trim();
  if (value.length > 300) {
    return {
      valid: false,
      value,
      error: 'Website description must be 300 characters or less.',
    };
  }
  return { valid: true, value };
}

export function validateCustomDomain(domain: string): { valid: boolean; value: string; error?: string } {
  const value = domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!value) {
    return { valid: true, value: '' };
  }
  const domainRegex = /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
  if (!domainRegex.test(value)) {
    return {
      valid: false,
      value,
      error: 'Enter a valid domain name (e.g. portfolio.example.com).',
    };
  }
  return { valid: true, value };
}

export function validateHtmlContent(html: string): { valid: boolean; error?: string } {
  const trimmed = html.trim();
  if (!trimmed) {
    return { valid: false, error: 'HTML content cannot be empty.' };
  }
  if (Buffer.byteLength(trimmed, 'utf-8') > 5 * 1024 * 1024) {
    return { valid: false, error: 'Single HTML file exceeds 5 MB limit.' };
  }
  const lower = trimmed.toLowerCase();
  const looksLikeHtml =
    lower.includes('<!doctype') ||
    lower.includes('<html') ||
    lower.includes('<head') ||
    lower.includes('<body') ||
    lower.includes('<div') ||
    lower.includes('<h1') ||
    lower.includes('<p') ||
    lower.includes('<script') ||
    lower.includes('<style');
  if (!looksLikeHtml) {
    return { valid: false, error: 'Invalid HTML file. File must contain valid HTML markup.' };
  }
  return { valid: true };
}

export function isSafeSiteAssetPath(relPath: string): { safe: boolean; normalized: string; reason?: string } {
  if (!relPath || relPath.includes('\0') || relPath.includes('\\')) {
    return { safe: false, normalized: '', reason: 'Invalid characters in file path.' };
  }
  if (path.isAbsolute(relPath) || relPath.startsWith('/')) {
    return { safe: false, normalized: '', reason: 'Absolute paths are not allowed in website archives.' };
  }
  const posixNormalized = path.posix.normalize(relPath).replace(/^\.\//, '');
  if (
    !posixNormalized ||
    posixNormalized === '.' ||
    posixNormalized.startsWith('..') ||
    posixNormalized.includes('/../')
  ) {
    return { safe: false, normalized: '', reason: 'Path traversal detected in archive.' };
  }

  const baseName = path.posix.basename(posixNormalized);
  if (baseName.startsWith('__MACOSX') || posixNormalized.startsWith('__MACOSX/')) {
    return { safe: false, normalized: '', reason: 'Ignore macOS metadata.' };
  }

  const ext = path.posix.extname(baseName).toLowerCase();
  if (BLOCKED_EXECUTABLE_EXTENSIONS.has(ext)) {
    return {
      safe: false,
      normalized: posixNormalized,
      reason: `Executable or server-side file type "${ext}" is not permitted.`,
    };
  }
  if (ext && !ALLOWED_SITE_EXTENSIONS.has(ext)) {
    return {
      safe: false,
      normalized: posixNormalized,
      reason: `Unsupported file extension "${ext}".`,
    };
  }

  return { safe: true, normalized: posixNormalized };
}
