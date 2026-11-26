import path from 'node:path';
import AdmZip from 'adm-zip';
import { config } from '../../backend/config.ts';
import { isSafeSiteAssetPath, validateHtmlContent } from '../../backend/validators/siteValidator.ts';

export interface ExtractedSiteFile {
  relPath: string;
  content: Buffer;
}

export function extractUploadedWebsiteFiles(
  fileBuffer: Buffer,
  originalName: string,
  mimeType?: string
): ExtractedSiteFile[] {
  const ext = path.extname(originalName).toLowerCase();
  const isZip =
    ext === '.zip' ||
    mimeType === 'application/zip' ||
    mimeType === 'application/x-zip-compressed';

  if (!isZip) {
    if (ext !== '.html' && ext !== '.htm' && mimeType !== 'text/html') {
      throw new Error('Unsupported upload format. Upload an index.html, .html file, or .zip archive.');
    }
    const htmlStr = fileBuffer.toString('utf-8');
    const htmlCheck = validateHtmlContent(htmlStr);
    if (!htmlCheck.valid) {
      throw new Error(htmlCheck.error || 'Invalid HTML file.');
    }
    return [{ relPath: 'index.html', content: fileBuffer }];
  }

  let zip: AdmZip;
  try {
    zip = new AdmZip(fileBuffer);
  } catch {
    throw new Error('Invalid or corrupted ZIP archive.');
  }

  const entries = zip.getEntries();
  if (entries.length === 0) {
    throw new Error('ZIP archive is empty.');
  }

  const rawFiles: Array<{ relPath: string; content: Buffer }> = [];
  let totalUncompressed = 0;

  for (const entry of entries) {
    if (entry.isDirectory) {
      continue;
    }

    // Reject symlinks (POSIX symlink mode 0o120000 in upper 16 bits of externalFileAttr)
    const unixMode = (entry.header.attr >>> 16) & 0o170000;
    if (unixMode === 0o120000) {
      throw new Error(`Symbolic links are not allowed in ZIP archive ("${entry.entryName}").`);
    }

    const rawName = entry.entryName;
    if (rawName.startsWith('__MACOSX/') || path.posix.basename(rawName).startsWith('._')) {
      continue;
    }

    const safety = isSafeSiteAssetPath(rawName);
    if (!safety.safe) {
      if (safety.reason === 'Ignore macOS metadata.') continue;
      throw new Error(safety.reason || `Unsafe file path "${rawName}".`);
    }

    const data = entry.getData();
    totalUncompressed += data.byteLength;
    if (totalUncompressed > config.maxUncompressedZipBytes) {
      throw new Error(
        `Extracted ZIP size exceeds maximum allowed limit (${Math.round(
          config.maxUncompressedZipBytes / (1024 * 1024)
        )} MB).`
      );
    }

    rawFiles.push({ relPath: safety.normalized, content: data });
    if (rawFiles.length > config.maxZipFiles) {
      throw new Error(`ZIP archive exceeds maximum file count (${config.maxZipFiles} files).`);
    }
  }

  if (rawFiles.length === 0) {
    throw new Error('ZIP archive contains no valid website files.');
  }

  // If no root index.html, check if all files share a single top-level directory containing index.html
  const hasRootIndex = rawFiles.some((f) => f.relPath.toLowerCase() === 'index.html');
  let normalizedFiles = rawFiles;

  if (!hasRootIndex) {
    const firstSegments = new Set(
      rawFiles.map((f) => (f.relPath.includes('/') ? f.relPath.split('/')[0] : ''))
    );
    if (firstSegments.size === 1) {
      const topDir = Array.from(firstSegments)[0];
      if (topDir) {
        const stripped = rawFiles.map((f) => ({
          relPath: f.relPath.slice(topDir.length + 1),
          content: f.content,
        }));
        if (stripped.some((f) => f.relPath.toLowerCase() === 'index.html')) {
          normalizedFiles = stripped;
        }
      }
    }
  }

  const indexEntry = normalizedFiles.find((f) => f.relPath.toLowerCase() === 'index.html');
  if (!indexEntry) {
    throw new Error('ZIP file is missing index.html at the root directory.');
  }

  // Normalize exact 'index.html' casing if uploaded as INDEX.HTML
  const finalFiles = normalizedFiles.map((f) =>
    f.relPath.toLowerCase() === 'index.html' ? { relPath: 'index.html', content: f.content } : f
  );

  const indexHtmlCheck = validateHtmlContent(indexEntry.content.toString('utf-8'));
  if (!indexHtmlCheck.valid) {
    throw new Error(`index.html validation failed: ${indexHtmlCheck.error}`);
  }

  return finalFiles;
}
