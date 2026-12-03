import { type Context, Markup, Telegraf } from 'telegraf';
import { config, resolveBaseUrl } from '../backend/config.ts';
import { upsertUser } from '../backend/middleware/auth.ts';
import { createWebsite, listWebsitesByOwner } from '../backend/services/websiteService.ts';
import { sanitizeSlugInput } from '../backend/validators/siteValidator.ts';

let botInstance: Telegraf | null = null;
let botStopping = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

function getMiniAppUrl(): string {
  const base = resolveBaseUrl();
  return base;
}

function syncTelegramUser(from: { id: number; username?: string; first_name?: string }) {
  return upsertUser({
    telegramId: String(from.id),
    username: from.username ?? null,
    firstName: from.first_name ?? 'Telegram User',
  });
}

export async function startTelegramBot(): Promise<Telegraf | null> {
  if (!config.telegramBotToken) {
    console.log('[Site Father Bot] TELEGRAM_BOT_TOKEN not set — Telegram Bot polling skipped.');
    return null;
  }

  botStopping = false;
  const bot = new Telegraf(config.telegramBotToken);
  botInstance = bot;

  bot.catch((err) => {
    console.error('[Site Father Bot] Update handler error:', err);
  });

  const miniAppUrl = getMiniAppUrl();
  const hasHttpsMiniApp = miniAppUrl.startsWith('https://');

  const openKeyboard = () =>
    hasHttpsMiniApp
      ? Markup.inlineKeyboard([[Markup.button.webApp('Open', miniAppUrl)]])
      : Markup.inlineKeyboard([[Markup.button.url('Open Site Father', miniAppUrl)]]);

  bot.start(async (ctx) => {
    if (ctx.from) {
      syncTelegramUser(ctx.from);
    }
    await ctx.reply(
      [
        'Welcome to Site Father.',
        '',
        'Create, publish, and manage your HTML websites directly through Telegram.',
        '',
        'Tap Open below or use the Menu Button to launch your hosting dashboard.',
      ].join('\n'),
      openKeyboard()
    );
  });

  bot.help(async (ctx) => {
    if (ctx.from) {
      syncTelegramUser(ctx.from);
    }
    await ctx.reply(
      [
        'Site Father — Commands',
        '',
        '/start — Welcome message & Mini App launcher',
        '/myhosting — View your hosted websites',
        '/mysites — List your published website URLs',
        '/newsite — Create a new hosted HTML website',
        '/settings — Account & hosting settings',
        '/help — Show this help message',
        '',
        'Tip: You can also send an index.html or .zip website archive directly here to publish it immediately!',
      ].join('\n'),
      openKeyboard()
    );
  });

  const handleListSites = async (ctx: Context) => {
    if (!ctx.from) return;
    const user = syncTelegramUser(ctx.from);
    const websites = listWebsitesByOwner(user.id);

    if (websites.length === 0) {
      await ctx.reply(
        'You have not created any websites yet.\n\nTap Open to create and publish your first HTML website.',
        openKeyboard()
      );
      return;
    }

    const lines = websites.map(
      (site, idx) =>
        `${idx + 1}. ${site.display_name} (${site.status})\n   Slug: /s/${site.slug}\n   URL: ${site.hosting_url}`
    );

    const buttons: Array<
      Array<ReturnType<typeof Markup.button.url> | ReturnType<typeof Markup.button.webApp>>
    > = websites.slice(0, 5).map((site) => [
      Markup.button.url(`Open ${site.display_name}`, site.hosting_url),
    ]);
    if (hasHttpsMiniApp) {
      buttons.push([Markup.button.webApp('Open Site Father', miniAppUrl)]);
    }

    await ctx.reply(
      ['My hosting', '', ...lines].join('\n'),
      Markup.inlineKeyboard(buttons)
    );
  };

  bot.command('myhosting', handleListSites);
  bot.command('mysites', handleListSites);

  bot.command('newsite', async (ctx) => {
    if (ctx.from) {
      syncTelegramUser(ctx.from);
    }
    await ctx.reply(
      [
        'Create a New Website',
        '',
        'Tap Open to launch Site Father and upload your website icon, display name, URL slug, and HTML or ZIP files.',
        '',
        'Or upload an .html / .zip file directly in this chat (with your desired site name in the caption).',
      ].join('\n'),
      openKeyboard()
    );
  });

  bot.command('settings', async (ctx) => {
    if (!ctx.from) return;
    const user = syncTelegramUser(ctx.from);
    const websites = listWebsitesByOwner(user.id);

    await ctx.reply(
      [
        'Site Father — Account & Hosting Settings',
        '',
        `Account: ${user.first_name}${user.username ? ` (@${user.username})` : ''}`,
        `Published Websites: ${websites.length}`,
        `Storage Driver: ${config.storageDriver.toUpperCase()}`,
        '',
        'Tap Open to manage individual website settings, HTML source, custom domains, and backups.',
      ].join('\n'),
      openKeyboard()
    );
  });

  // Synchronized direct file upload from Telegram chat
  bot.on('document', async (ctx) => {
    if (!ctx.from || !ctx.message.document) return;
    const doc = ctx.message.document;
    const fileName = doc.file_name || 'index.html';
    const lower = fileName.toLowerCase();

    if (!lower.endsWith('.html') && !lower.endsWith('.htm') && !lower.endsWith('.zip')) {
      await ctx.reply('Please upload an .html file or a .zip archive containing index.html.');
      return;
    }

    if (doc.file_size && doc.file_size > config.maxUploadBytes) {
      await ctx.reply('Upload exceeds the maximum allowed size.');
      return;
    }

    const user = syncTelegramUser(ctx.from);
    const caption = (ctx.message.caption || '').trim();
    const displayName = caption || fileName.replace(/\.(html|htm|zip)$/i, '') || 'My Website';
    const baseSlug = sanitizeSlugInput(displayName) || `site-${Date.now().toString(36)}`;
    const uniqueSlug = `${baseSlug.slice(0, 36)}-${Math.random().toString(36).slice(2, 6)}`;

    try {
      const fileLink = await ctx.telegram.getFileLink(doc.file_id);
      const response = await fetch(fileLink.toString());
      if (!response.ok) {
        throw new Error('Failed to download file from Telegram.');
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      const website = await createWebsite({
        ownerId: user.id,
        displayName,
        description: 'Published via Site Father Telegram Bot',
        slug: uniqueSlug,
        siteFileBuffer: buffer,
        siteFileName: fileName,
        siteFileMime: doc.mime_type,
      });

      const actionButtons = [
        [Markup.button.url('Open Website', website.hosting_url)],
        ...(hasHttpsMiniApp ? [[Markup.button.webApp('Manage in Site Father', miniAppUrl)]] : []),
      ];

      await ctx.reply(
        [
          `Website published successfully.`,
          '',
          `Name: ${website.display_name}`,
          `URL: ${website.hosting_url}`,
        ].join('\n'),
        Markup.inlineKeyboard(actionButtons)
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to publish website.';
      await ctx.reply(`Could not publish website: ${msg}`);
    }
  });

  // Register official bot commands & native Telegram Menu Button ("Open")
  try {
    await bot.telegram.setMyCommands([
      { command: 'start', description: 'Open Site Father' },
      { command: 'myhosting', description: 'View my hosted websites' },
      { command: 'newsite', description: 'Create a new website' },
      { command: 'mysites', description: 'List my website URLs' },
      { command: 'settings', description: 'Hosting account settings' },
      { command: 'help', description: 'Show help and commands' },
    ]);

    if (hasHttpsMiniApp) {
      await bot.telegram.setChatMenuButton({
        menuButton: {
          type: 'web_app',
          text: 'Open',
          web_app: { url: miniAppUrl },
        },
      });
      console.log(`[Site Father Bot] Configured Telegram Menu Button "Open" -> ${miniAppUrl}`);
    } else {
      console.log(
        `[Site Father Bot] APP_URL (${miniAppUrl}) is not HTTPS; setChatMenuButton skipped until HTTPS URL is configured.`
      );
    }
  } catch (err) {
    console.error('[Site Father Bot] Failed to register commands/menu button:', err);
  }

  const launchWithRetry = (attempt = 0) => {
    if (botStopping) return;
    bot
      .launch({}, () => {
        console.log('[Site Father Bot] Telegraf bot started and polling.');
      })
      .catch((err: unknown) => {
        if (botStopping) return;
        const message = err instanceof Error ? err.message : String(err);
        const isConflict = message.includes('409') || message.includes('Conflict');
        if (isConflict && attempt < 10) {
          const delayMs = Math.min(15000, 3000 + attempt * 2000);
          console.warn(
            `[Site Father Bot] Polling conflict (409); retrying in ${Math.round(delayMs / 1000)}s...`
          );
          retryTimer = setTimeout(() => launchWithRetry(attempt + 1), delayMs);
          return;
        }
        console.error('[Site Father Bot] Polling stopped:', message);
      });
  };

  launchWithRetry(0);
  return botInstance;
}

export function stopTelegramBot(): void {
  botStopping = true;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  if (botInstance) {
    try {
      botInstance.stop('SIGTERM');
    } catch {
      // Ignore if polling has not started yet
    }
    botInstance = null;
  }
}
