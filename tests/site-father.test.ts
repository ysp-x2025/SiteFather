import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import AdmZip from 'adm-zip';

const testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'site-father-test-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(testRoot, 'test.db');
process.env.STORAGE_ROOT = path.join(testRoot, 'storage');
process.env.TELEGRAM_BOT_TOKEN = '123456:TEST_BOT_TOKEN_FOR_INITDATA_VERIFICATION';
process.env.ALLOW_BROWSER_DEV_AUTH = 'true';

// Dynamic imports after env vars are configured
const { createServerApp } = await import('../server.ts');
const { closeDb } = await import('../database/db.ts');
const { verifyTelegramInitData } = await import('../backend/middleware/auth.ts');

let server: http.Server;
let baseUrl: string;
let tokenUserA = '';
let tokenUserB = '';
let createdHtmlSiteId = 0;
let createdZipSiteId = 0;

function signTestInitData(userObj: { id: number; username: string; first_name: string }, botToken: string) {
  const authDate = Math.floor(Date.now() / 1000);
  const params = new URLSearchParams({
    auth_date: String(authDate),
    query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
    user: JSON.stringify(userObj),
  });
  const pairs: string[] = [];
  params.forEach((v, k) => pairs.push(`${k}=${v}`));
  pairs.sort((a, b) => a.localeCompare(b));
  const dataCheckString = pairs.join('\n');
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

before(async () => {
  const app = await createServerApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;

  // Create two distinct authenticated users via browser-session endpoint
  const resA = await fetch(`${baseUrl}/api/auth/browser-session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile: 'user_a', firstName: 'Alice' }),
  });
  const dataA = (await resA.json()) as { token: string };
  tokenUserA = dataA.token;

  const resB = await fetch(`${baseUrl}/api/auth/browser-session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile: 'user_b', firstName: 'Bob' }),
  });
  const dataB = (await resB.json()) as { token: string };
  tokenUserB = dataB.token;
});

after(async () => {
  closeDb();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(testRoot, { recursive: true, force: true });
});

test('Telegram initData HMAC-SHA256 verification succeeds for valid payload and rejects tampering', () => {
  const validInitData = signTestInitData(
    { id: 987654321, username: 'alice_tg', first_name: 'Alice' },
    process.env.TELEGRAM_BOT_TOKEN!
  );
  const verified = verifyTelegramInitData(validInitData, process.env.TELEGRAM_BOT_TOKEN!);
  assert.equal(verified.telegramId, '987654321');
  assert.equal(verified.username, 'alice_tg');

  const tampered = validInitData.replace('alice_tg', 'mallory_tg');
  assert.throws(() => verifyTelegramInitData(tampered, process.env.TELEGRAM_BOT_TOKEN!));
});

test('Create website with icon + index.html and serve it publicly at /s/:slug/', async () => {
  const form = new FormData();
  form.append('displayName', 'My Portfolio');
  form.append('description', 'Personal site');
  form.append('slug', 'myportfolio');
  form.append(
    'siteFile',
    new Blob(['<!doctype html><html><head><title>Hi</title></head><body><h1>Hello v1</h1></body></html>'], {
      type: 'text/html',
    }),
    'index.html'
  );
  // Minimal 1x1 PNG header bytes
  const pngBytes = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
    'hex'
  );
  form.append('icon', new Blob([new Uint8Array(pngBytes)], { type: 'image/png' }), 'avatar.png');

  const res = await fetch(`${baseUrl}/api/websites`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenUserA}` },
    body: form,
  });
  assert.equal(res.status, 201);
  const body = (await res.json()) as {
    website: { id: number; slug: string; hosting_url: string; icon_url: string };
  };
  createdHtmlSiteId = body.website.id;
  assert.equal(body.website.slug, 'myportfolio');
  assert.ok(body.website.hosting_url.endsWith('/s/myportfolio'));
  assert.ok(body.website.icon_url.startsWith('/api/icons/'));

  // Public access works without auth
  const publicRes = await fetch(`${baseUrl}/s/myportfolio/`);
  assert.equal(publicRes.status, 200);
  const html = await publicRes.text();
  assert.match(html, /<h1>Hello v1<\/h1>/);
  assert.match(html, /__sf-icon/);
});

test('Upload ZIP website with CSS/JS/images and reject path traversal or missing index.html', async () => {
  // Valid ZIP bundle
  const validZip = new AdmZip();
  validZip.addFile(
    'index.html',
    Buffer.from('<!doctype html><html><head><link rel="stylesheet" href="css/app.css"></head><body><script src="js/main.js"></script></body></html>')
  );
  validZip.addFile('css/app.css', Buffer.from('body { background: #17212b; }'));
  validZip.addFile('js/main.js', Buffer.from('console.log("loaded");'));

  const form = new FormData();
  form.append('displayName', 'Zip Bundle Site');
  form.append('description', 'Multi-asset ZIP');
  form.append('slug', 'zipbundle');
  form.append('siteFile', new Blob([new Uint8Array(validZip.toBuffer())], { type: 'application/zip' }), 'site.zip');

  const res = await fetch(`${baseUrl}/api/websites`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenUserA}` },
    body: form,
  });
  assert.equal(res.status, 201);
  const data = (await res.json()) as { website: { id: number; files: Array<{ file_path: string }> } };
  createdZipSiteId = data.website.id;
  assert.equal(data.website.files.length, 3);

  const cssRes = await fetch(`${baseUrl}/s/zipbundle/css/app.css`);
  assert.equal(cssRes.status, 200);
  assert.match(await cssRes.text(), /background: #17212b/);

  // Reject ZIP missing index.html
  const noIndexZip = new AdmZip();
  noIndexZip.addFile('about.html', Buffer.from('<h1>No Index</h1>'));
  const badForm1 = new FormData();
  badForm1.append('displayName', 'Bad Zip 1');
  badForm1.append('slug', 'badzip1');
  badForm1.append('siteFile', new Blob([new Uint8Array(noIndexZip.toBuffer())], { type: 'application/zip' }), 'bad1.zip');
  const badRes1 = await fetch(`${baseUrl}/api/websites`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenUserA}` },
    body: badForm1,
  });
  assert.equal(badRes1.status, 400);

  // Reject ZIP with path traversal
  const traversalZip = new AdmZip();
  traversalZip.addFile('index.html', Buffer.from('<h1>Ok</h1>'));
  traversalZip.addFile('escape.txt', Buffer.from('evil'));
  traversalZip.getEntries()[1].entryName = '../escape.txt';
  const badForm2 = new FormData();
  badForm2.append('displayName', 'Bad Zip 2');
  badForm2.append('slug', 'badzip2');
  badForm2.append('siteFile', new Blob([new Uint8Array(traversalZip.toBuffer())], { type: 'application/zip' }), 'bad2.zip');
  const badRes2 = await fetch(`${baseUrl}/api/websites`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenUserA}` },
    body: badForm2,
  });
  assert.equal(badRes2.status, 400);
});

test('Edit HTML, save changes, verify live output, and restore version 1', async () => {
  const saveRes = await fetch(`${baseUrl}/api/websites/${createdHtmlSiteId}/source`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${tokenUserA}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      filePath: 'index.html',
      content: '<!doctype html><html><body><h1>Updated v2</h1></body></html>',
    }),
  });
  assert.equal(saveRes.status, 200);

  const liveV2 = await (await fetch(`${baseUrl}/s/myportfolio/`)).text();
  assert.match(liveV2, /<h1>Updated v2<\/h1>/);

  // Restore version 1
  const restoreRes = await fetch(`${baseUrl}/api/websites/${createdHtmlSiteId}/versions/1/restore`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenUserA}` },
  });
  assert.equal(restoreRes.status, 200);

  const liveRestored = await (await fetch(`${baseUrl}/s/myportfolio/`)).text();
  assert.match(liveRestored, /<h1>Hello v1<\/h1>/);
});

test('Update website name, slug, backup ZIP, and enforce User A vs User B ownership isolation', async () => {
  // User B cannot read, edit, or delete User A's website
  const getByB = await fetch(`${baseUrl}/api/websites/${createdHtmlSiteId}`, {
    headers: { Authorization: `Bearer ${tokenUserB}` },
  });
  assert.equal(getByB.status, 404);

  const patchByB = await fetch(`${baseUrl}/api/websites/${createdHtmlSiteId}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${tokenUserB}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ displayName: 'Hacked' }),
  });
  assert.equal(patchByB.status, 404);

  const deleteByB = await fetch(`${baseUrl}/api/websites/${createdHtmlSiteId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${tokenUserB}` },
  });
  assert.equal(deleteByB.status, 404);

  // User A renames display name & slug
  const patchByA = await fetch(`${baseUrl}/api/websites/${createdHtmlSiteId}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${tokenUserA}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ displayName: 'Renamed Portfolio', slug: 'renamed-site' }),
  });
  assert.equal(patchByA.status, 200);

  const newSlugRes = await fetch(`${baseUrl}/s/renamed-site/`);
  assert.equal(newSlugRes.status, 200);

  // Download backup ZIP
  const backupRes = await fetch(`${baseUrl}/api/websites/${createdZipSiteId}/backup`, {
    headers: { Authorization: `Bearer ${tokenUserA}` },
  });
  assert.equal(backupRes.status, 200);
  const backupBuf = Buffer.from(await backupRes.arrayBuffer());
  const backupZip = new AdmZip(backupBuf);
  assert.ok(backupZip.getEntry('index.html'));

  // User A deletes website
  const delRes = await fetch(`${baseUrl}/api/websites/${createdHtmlSiteId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${tokenUserA}` },
  });
  assert.equal(delRes.status, 200);

  const afterDelRes = await fetch(`${baseUrl}/s/renamed-site/`);
  assert.equal(afterDelRes.status, 404);
});
