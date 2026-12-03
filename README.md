# Site Father — Telegram Website Hosting Platform

Site Father is a Telegram Bot + Telegram Mini App + Public Static Website Hosting Platform modeled after Telegram's `@BotFather` dark interface. Users can create, upload, edit, version, back up, and publish static HTML websites (single `.html` files or multi-asset `.zip` bundles) directly to live HTTPS URLs (`/s/{website-slug}`).

---

## Key Features

- **BotFather-Style Telegram Mini App**:
  - **My hosting**: Site Father profile header, dynamic search, `Create a New Website` action, and user-scoped website list loaded from SQLite.
  - **New website**: Icon upload (`PNG`, `JPG`, `JPEG`, `WEBP`, `ICO`), Website Display Name, Website Description, live-validated Website URL Name (`/s/{slug}`), and HTML/ZIP file upload.
  - **Website Management**: Website Profile, Hosting Link (`Copy`, `Open`, `Pause`/`Republish`), all 10 Settings actions (including Visibility, Hosting Settings, Custom Domain CNAME settings, Backup ZIP, Delete), and all 8 HTML Management actions.
- **Built-in CodeMirror 6 Source Editor**: Syntax highlighting, line numbers, find & replace, multi-file switching for ZIP bundles, unsaved changes warning, live save & publish, and real preview.
- **Version History & Backups**: Automatic version snapshots on every upload, edit, or restore, with 1-click version restore and `.zip` export.
- **Telegram Bot (`Telegraf`)**:
  - Supports `/start`, `/help`, `/myhosting`, `/newsite`, `/mysites`, `/settings`, plus direct `.html`/`.zip` document uploads in chat.
  - Automatically registers the native Telegram chat Menu Button (`setChatMenuButton`) labeled **Open** to launch the Mini App.
- **Security**:
  - Official Telegram `initData` HMAC-SHA256 verification on backend API routes.
  - Strict user ownership isolation (`owner_id` verified on every API call).
  - ZIP path traversal, symlink, executable extension, and ZIP-bomb protection.
  - Static-only serving with `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and rate limiting.

---

## Project Structure

- `server.ts` — Express server entry point (API, public hosting `/s/:slug`, Telegram bot, Vite/static SPA)
- `bot/bot.ts` — Telegraf bot commands, document upload handler, and `setChatMenuButton` setup
- `backend/` — Auth middleware (`initData` HMAC-SHA256), rate limiters, validators, services, and REST routes
- `database/` — SQLite schema (`sqlite.sql`), PostgreSQL schema (`postgres.sql`), migrations, and DB connection
- `hosting/` — Local persistent storage provider, Cloudflare R2 adapter contract, ZIP extractor, and public `/s/:slug/*` router
- `src/` — React + TypeScript + Tailwind CSS Telegram Mini App UI & CodeMirror 6 editor
- `tests/` — Automated integration test suite (`node:test`)

---

## Quick Start (Local / Development)

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   Copy `.env.example` to `.env` and fill in your credentials:
   ```bash
   cp .env.example .env
   ```
   Required variables for full Telegram integration:
   - `TELEGRAM_BOT_TOKEN`: Token obtained from `@BotFather` on Telegram.
   - `APP_URL`: Public HTTPS URL pointing to your running server (e.g. `https://sitefather.example.com`). Required by Telegram for Mini Apps and `setChatMenuButton`.

3. **Run in development**:
   ```bash
   npm run dev
   ```

4. **Run automated tests**:
   ```bash
   npm test
   ```

5. **Build & run in production**:
   ```bash
   npm run build
   npm start
   ```

---

## Telegram Bot & Menu Button Setup

1. Open `@BotFather` in Telegram and run `/newbot` to create your bot and copy the Bot Token.
2. Set `TELEGRAM_BOT_TOKEN` and `APP_URL` (must be `https://`) in your `.env` or deployment environment.
3. Start the server (`npm start` or `docker compose up -d`).
4. On startup, `bot/bot.ts` automatically calls:
   - `bot.telegram.setMyCommands(...)`
   - `bot.telegram.setChatMenuButton({ menuButton: { type: 'web_app', text: 'Open', web_app: { url: APP_URL } } })`
5. Open your bot in Telegram, tap **Open** in the chat Menu Button (or send `/start` and tap **Open**) to launch the Site Father Mini App.

---

## Cloudflare Pages (`https://<name>-<id>.pages.dev`) Setup

Site Father supports publishing websites directly to `https://<name>-<id>.pages.dev` via the Cloudflare Pages Direct Upload API:

1. Find your **Cloudflare Account ID** in the Cloudflare Dashboard URL or **Workers & Pages -> Overview** right sidebar.
2. Create an API Token at **My Profile -> API Tokens -> Create Token -> Custom Token** with permission:
   - **Account** -> **Cloudflare Pages** -> **Edit**
3. Set `CF_ACCOUNT_ID` and `CF_API_TOKEN` in your `.env` (or AI Studio Secrets) and restart the server.
4. Every newly created or synced website will deploy automatically to `https://<slug>-<id>.pages.dev`.

---

## Production Deployment (Docker + HTTPS + Domain)

1. **Docker Compose**:
   ```bash
   docker compose up -d --build
   ```
   Data is persisted in the `site_father_storage` volume (`/app/storage/site-father.db` and `/app/storage/sites/`).

2. **HTTPS Reverse Proxy (Nginx / Caddy / Cloudflare Tunnel)**:
   - Telegram Mini Apps require HTTPS. Put Nginx, Caddy, or Cloudflare Tunnel in front of port `3000`.
   - For isolated untrusted HTML execution in production, configure `PUBLIC_SITES_BASE_URL=https://sites.yourdomain.com` pointing to a separate origin/Cloudflare Worker serving `storage/sites/` so user JavaScript cannot share an origin with the management Mini App.

3. **Backups & Updates**:
   - **Backup**: Back up `/app/storage/site-father.db` (using `sqlite3 site-father.db ".backup backup.db"`) and `/app/storage/sites/` + `/app/storage/icons/`.
   - **Update**: Pull latest changes, run `npm install && npm run build`, and restart the server or run `docker compose up -d --build`.

4. **Managing from Android**:
   - Open Telegram on your Android phone, open your Site Father bot, and tap the native **Open** Menu Button at the bottom-left of the chat input bar.
   - You can upload HTML/ZIP files from Android file storage, edit HTML in the mobile-friendly CodeMirror editor, copy public hosting links, and restore previous versions directly on mobile.
