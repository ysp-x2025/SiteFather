import { useCallback, useEffect, useState } from 'react';
import { Globe, Loader2, ShieldAlert } from 'lucide-react';
import { ScreenCreateWebsite } from './components/ScreenCreateWebsite.tsx';
import { ScreenManageWebsite } from './components/ScreenManageWebsite.tsx';
import { ScreenMyHosting } from './components/ScreenMyHosting.tsx';
import {
  authenticateSession,
  deleteWebsiteRequest,
  fetchHealth,
  getWebsiteDetail,
  listWebsites,
} from './lib/api.ts';
import { getTelegramWebApp, initTelegramMiniApp, triggerHaptic } from './lib/telegram.ts';
import type { AuthUser, WebsiteDetail, WebsiteSummary } from './types.ts';

type ActiveScreen = 'my_hosting' | 'create_website' | 'manage_website';

export default function App() {
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [cloudflarePagesConfigured, setCloudflarePagesConfigured] = useState(false);

  const [websites, setWebsites] = useState<WebsiteSummary[]>([]);
  const [loadingSites, setLoadingSites] = useState(false);
  const [sitesError, setSitesError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [screen, setScreen] = useState<ActiveScreen>('my_hosting');
  const [selectedWebsite, setSelectedWebsite] = useState<WebsiteDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const refreshWebsites = useCallback(async (search = '') => {
    setLoadingSites(true);
    setSitesError(null);
    try {
      const list = await listWebsites(search);
      setWebsites(list);
    } catch (err) {
      setSitesError(err instanceof Error ? err.message : 'Failed to load hosted websites.');
    } finally {
      setLoadingSites(false);
    }
  }, []);

  // Initialize Telegram Mini App SDK & authenticate session
  useEffect(() => {
    initTelegramMiniApp();

    let cancelled = false;
    (async () => {
      try {
        const [auth, health] = await Promise.all([
          authenticateSession(),
          fetchHealth().catch(() => null),
        ]);
        if (cancelled) return;
        setUser(auth.user);
        setCloudflarePagesConfigured(Boolean(health?.cloudflarePagesConfigured));
        await refreshWebsites('');
      } catch (err) {
        if (cancelled) return;
        setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
      } finally {
        if (!cancelled) setAuthLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [refreshWebsites]);

  // Dynamic search filtering via backend query
  useEffect(() => {
    if (!user) return;
    const timer = setTimeout(() => {
      void refreshWebsites(searchQuery);
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery, user, refreshWebsites]);

  // Native Telegram BackButton integration
  useEffect(() => {
    const tg = getTelegramWebApp();
    if (!tg?.BackButton) return;

    const handleTelegramBack = () => {
      triggerHaptic('light');
      setScreen('my_hosting');
    };

    if (screen === 'my_hosting') {
      tg.BackButton.hide();
    } else {
      tg.BackButton.show();
      tg.BackButton.onClick(handleTelegramBack);
    }

    return () => {
      tg.BackButton.offClick(handleTelegramBack);
    };
  }, [screen]);

  const handleOpenWebsite = async (site: WebsiteSummary) => {
    triggerHaptic('selection');
    setLoadingDetail(true);
    setScreen('manage_website');
    try {
      const detail = await getWebsiteDetail(site.id);
      setSelectedWebsite(detail);
    } catch (err) {
      setSitesError(err instanceof Error ? err.message : 'Failed to load website details.');
      setScreen('my_hosting');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleCreated = async (created: WebsiteDetail) => {
    setSelectedWebsite(created);
    setScreen('manage_website');
    await refreshWebsites(searchQuery);
  };

  const handleUpdated = async (updated: WebsiteDetail) => {
    setSelectedWebsite(updated);
    await refreshWebsites(searchQuery);
  };

  const handleDelete = async (site: WebsiteDetail) => {
    await deleteWebsiteRequest(site.id);
    setSelectedWebsite(null);
    setScreen('my_hosting');
    await refreshWebsites(searchQuery);
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#17212b] flex flex-col items-center justify-center p-6 text-center">
        <Loader2 className="w-7 h-7 animate-spin text-[#2ea6ff] mb-3" />
        <p className="text-[14px] text-[#8b9bab]">Connecting to Site Father...</p>
      </div>
    );
  }

  if (authError || !user) {
    return (
      <div className="min-h-screen bg-[#17212b] flex items-center justify-center p-6">
        <div className="max-w-sm w-full rounded-2xl bg-[#212d3b] border border-[#2b3947] p-6 text-center">
          <ShieldAlert className="w-9 h-9 text-[#ef5350] mx-auto mb-3" />
          <h1 className="text-[18px] font-semibold text-white">Telegram Authentication Required</h1>
          <p className="mt-2 text-[14px] text-[#8b9bab] leading-relaxed">
            {authError || 'Please launch Site Father from your Telegram bot chat.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#17212b] text-white">
      {/* Desktop: 2-column BotFather workspace | Mobile: native single-stack navigation */}
      <div className="max-w-6xl mx-auto lg:grid lg:grid-cols-[380px_1fr] lg:min-h-screen lg:border-x lg:border-[#212d3b]">
        {/* Left / Primary Screen A (My hosting) */}
        <aside
          className={`${
            screen === 'my_hosting' ? 'block' : 'hidden lg:block'
          } lg:border-r lg:border-[#212d3b] lg:overflow-y-auto`}
        >
          <ScreenMyHosting
            websites={websites}
            loading={loadingSites}
            error={sitesError}
            searchQuery={searchQuery}
            selectedWebsiteId={selectedWebsite?.id ?? null}
            onSearchChange={setSearchQuery}
            onCreateNew={() => {
              triggerHaptic('light');
              setScreen('create_website');
            }}
            onSelectWebsite={(site) => void handleOpenWebsite(site)}
            onRetry={() => void refreshWebsites(searchQuery)}
          />
        </aside>

        {/* Right / Active Detail Screen (Create New Website or Website Management) */}
        <main
          className={`${
            screen === 'my_hosting' ? 'hidden lg:flex lg:flex-col' : 'flex flex-col min-h-screen'
          } bg-[#17212b]`}
        >
          {screen === 'create_website' ? (
            <ScreenCreateWebsite
              cloudflarePagesConfigured={cloudflarePagesConfigured}
              onBack={() => setScreen('my_hosting')}
              onCreated={(created) => void handleCreated(created)}
            />
          ) : screen === 'manage_website' ? (
            loadingDetail && !selectedWebsite ? (
              <div className="flex-1 flex items-center justify-center p-8">
                <Loader2 className="w-6 h-6 animate-spin text-[#2ea6ff]" />
              </div>
            ) : selectedWebsite ? (
              <ScreenManageWebsite
                website={selectedWebsite}
                cloudflarePagesConfigured={cloudflarePagesConfigured}
                onBack={() => setScreen('my_hosting')}
                onUpdated={(updated) => void handleUpdated(updated)}
                onDeleteConfirm={handleDelete}
              />
            ) : null
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center">
              <div className="w-16 h-16 rounded-full bg-[#212d3b] border border-[#2b3947] flex items-center justify-center text-[#2ea6ff] mb-4">
                <Globe className="w-8 h-8" />
              </div>
              <h2 className="text-[18px] font-semibold text-white">
                Select a website or create a new one
              </h2>
              <p className="mt-1.5 text-[14px] text-[#8b9bab] max-w-sm">
                Choose a website from My hosting on the left to manage its hosting URL, HTML source
                code, settings, and version history.
              </p>
              <button
                type="button"
                onClick={() => setScreen('create_website')}
                className="mt-5 px-5 h-11 rounded-xl bg-[#2ea6ff] hover:bg-[#3cb0ff] text-white text-[14px] font-semibold transition-colors cursor-pointer"
              >
                Create a New Website
              </button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
