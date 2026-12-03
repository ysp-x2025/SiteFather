import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import mime from 'mime-types';
import { config } from '../../backend/config.ts';
import { isSafeSiteAssetPath } from '../../backend/validators/siteValidator.ts';
import type { ExtractedSiteFile } from '../publisher/zipExtractor.ts';

export interface StoredFileMeta {
  filePath: string;
  storageKey: string;
  fileSize: number;
  mimeType: string;
}

class LocalStorageProvider {
  private getRoot(): string {
    const root = config.storageRoot;
    fs.mkdirSync(root, { recursive: true });
    return root;
  }

  private getIconsDir(): string {
    const dir = path.join(this.getRoot(), 'icons');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  private getSiteBaseDir(websiteId: number): string {
    const dir = path.join(this.getRoot(), 'sites', String(websiteId));
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  public getSiteCurrentDir(websiteId: number): string {
    const dir = path.join(this.getSiteBaseDir(websiteId), 'current');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  private getSiteVersionDir(websiteId: number, versionNumber: number): string {
    return path.join(this.getSiteBaseDir(websiteId), 'versions', `v${versionNumber}`);
  }

  public resolveConfined(baseDir: string, relPath: string): string {
    const normalizedRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalizedRel || normalizedRel.includes('\0')) {
      throw new Error('Invalid file path.');
    }
    const baseResolved = path.resolve(baseDir);
    const targetResolved = path.resolve(baseResolved, normalizedRel);
    if (
      targetResolved !== baseResolved &&
      !targetResolved.startsWith(baseResolved + path.sep)
    ) {
      throw new Error('Path traversal attempt blocked.');
    }
    return targetResolved;
  }

  public scanDirectoryFiles(dir: string, websiteId: number): StoredFileMeta[] {
    if (!fs.existsSync(dir)) return [];
    const results: StoredFileMeta[] = [];

    const walk = (currentDir: string) => {
      const entries = fs.readdirSync(currentDir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(currentDir, entry.name);
        if (entry.isDirectory()) {
          walk(fullPath);
        } else if (entry.isFile()) {
          const relPath = path.relative(dir, fullPath).replace(/\\/g, '/');
          const stat = fs.statSync(fullPath);
          results.push({
            filePath: relPath,
            storageKey: `sites/${websiteId}/current/${relPath}`,
            fileSize: stat.size,
            mimeType: String(mime.lookup(relPath) || 'application/octet-stream'),
          });
        }
      }
    };

    walk(dir);
    results.sort((a, b) => a.filePath.localeCompare(b.filePath));
    return results;
  }

  public scanCurrentFiles(websiteId: number): StoredFileMeta[] {
    return this.scanDirectoryFiles(this.getSiteCurrentDir(websiteId), websiteId);
  }

  public writeSiteBundle(
    websiteId: number,
    versionNumber: number,
    files: ExtractedSiteFile[]
  ): { storedFiles: StoredFileMeta[] } {
    const currentDir = this.getSiteCurrentDir(websiteId);
    fs.rmSync(currentDir, { recursive: true, force: true });
    fs.mkdirSync(currentDir, { recursive: true });

    const versionDir = this.getSiteVersionDir(websiteId, versionNumber);
    fs.rmSync(versionDir, { recursive: true, force: true });
    fs.mkdirSync(versionDir, { recursive: true });

    for (const file of files) {
      const safety = isSafeSiteAssetPath(file.relPath);
      if (!safety.safe) {
        throw new Error(safety.reason || `Unsafe file path "${file.relPath}".`);
      }

      const curDest = this.resolveConfined(currentDir, safety.normalized);
      fs.mkdirSync(path.dirname(curDest), { recursive: true });
      fs.writeFileSync(curDest, file.content);

      const verDest = this.resolveConfined(versionDir, safety.normalized);
      fs.mkdirSync(path.dirname(verDest), { recursive: true });
      fs.writeFileSync(verDest, file.content);
    }

    return { storedFiles: this.scanCurrentFiles(websiteId) };
  }

  public readSiteFileText(websiteId: number, relPath: string): string {
    const safety = isSafeSiteAssetPath(relPath);
    if (!safety.safe) {
      throw new Error(safety.reason || 'Invalid file path.');
    }
    const currentDir = this.getSiteCurrentDir(websiteId);
    const fullPath = this.resolveConfined(currentDir, safety.normalized);
    if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
      throw new Error(`File "${safety.normalized}" not found.`);
    }
    return fs.readFileSync(fullPath, 'utf-8');
  }

  public writeSingleEditableFile(
    websiteId: number,
    relPath: string,
    content: string
  ): StoredFileMeta[] {
    const safety = isSafeSiteAssetPath(relPath);
    if (!safety.safe) {
      throw new Error(safety.reason || 'Invalid file path.');
    }
    const currentDir = this.getSiteCurrentDir(websiteId);
    const fullPath = this.resolveConfined(currentDir, safety.normalized);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, 'utf-8');
    return this.scanCurrentFiles(websiteId);
  }

  public snapshotCurrentToVersion(websiteId: number, versionNumber: number): string {
    const currentDir = this.getSiteCurrentDir(websiteId);
    const versionDir = this.getSiteVersionDir(websiteId, versionNumber);
    fs.rmSync(versionDir, { recursive: true, force: true });
    fs.mkdirSync(versionDir, { recursive: true });
    fs.cpSync(currentDir, versionDir, { recursive: true });
    return `sites/${websiteId}/versions/v${versionNumber}`;
  }

  public restoreVersionToCurrent(websiteId: number, versionNumber: number): StoredFileMeta[] {
    const versionDir = this.getSiteVersionDir(websiteId, versionNumber);
    if (!fs.existsSync(versionDir)) {
      throw new Error(`Version v${versionNumber} files not found.`);
    }
    const currentDir = this.getSiteCurrentDir(websiteId);
    fs.rmSync(currentDir, { recursive: true, force: true });
    fs.mkdirSync(currentDir, { recursive: true });
    fs.cpSync(versionDir, currentDir, { recursive: true });
    return this.scanCurrentFiles(websiteId);
  }

  public saveIcon(websiteId: number, originalName: string, buffer: Buffer): string {
    const ext = path.extname(originalName).toLowerCase() || '.png';
    const allowedExts = new Set(['.png', '.jpg', '.jpeg', '.webp', '.ico']);
    const safeExt = allowedExts.has(ext) ? ext : '.png';
    const rand = crypto.randomBytes(6).toString('hex');
    const filename = `site-${websiteId}-${Date.now()}-${rand}${safeExt}`;
    const dest = path.join(this.getIconsDir(), filename);
    fs.writeFileSync(dest, buffer);
    return `/api/icons/${filename}`;
  }

  public resolveIconPath(filename: string): string | null {
    if (!filename || filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
      return null;
    }
    const iconsDir = path.resolve(this.getIconsDir());
    const fullPath = path.resolve(iconsDir, filename);
    if (!fullPath.startsWith(iconsDir + path.sep)) {
      return null;
    }
    if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
      return null;
    }
    return fullPath;
  }

  public deleteIconByUrl(iconUrl: string | null | undefined): void {
    if (!iconUrl || !iconUrl.startsWith('/api/icons/')) return;
    const filename = iconUrl.slice('/api/icons/'.length);
    const resolved = this.resolveIconPath(filename);
    if (resolved && fs.existsSync(resolved)) {
      fs.rmSync(resolved, { force: true });
    }
  }

  private createZipBufferFromDir(dir: string): Buffer {
    const zip = new AdmZip();
    const walk = (current: string) => {
      if (!fs.existsSync(current)) return;
      const entries = fs.readdirSync(current, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(current, entry.name);
        if (entry.isDirectory()) {
          walk(fullPath);
        } else if (entry.isFile()) {
          const rel = path.relative(dir, fullPath).replace(/\\/g, '/');
          zip.addFile(rel, fs.readFileSync(fullPath));
        }
      }
    };
    walk(dir);
    return zip.toBuffer();
  }

  public createZipBufferFromCurrent(websiteId: number): Buffer {
    return this.createZipBufferFromDir(this.getSiteCurrentDir(websiteId));
  }

  public createZipBufferFromVersion(websiteId: number, versionNumber: number): Buffer {
    const versionDir = this.getSiteVersionDir(websiteId, versionNumber);
    if (!fs.existsSync(versionDir)) {
      throw new Error(`Version v${versionNumber} not found.`);
    }
    return this.createZipBufferFromDir(versionDir);
  }

  public deleteWebsiteStorage(websiteId: number, iconUrl: string | null | undefined): void {
    this.deleteIconByUrl(iconUrl);
    const siteDir = path.join(this.getRoot(), 'sites', String(websiteId));
    fs.rmSync(siteDir, { recursive: true, force: true });
  }
}

export const storageProvider = new LocalStorageProvider();
