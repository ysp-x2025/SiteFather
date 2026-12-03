import { useState } from 'react';
import { ChevronRight, Globe, Plus, Search, X } from 'lucide-react';
import type { WebsiteSummary } from '../types.ts';
import { SiteAvatar } from './SiteAvatar.tsx';

const SITE_FATHER_AVATAR = '/src/assets/images/site_father_logo_1795701676820.jpg';

interface ScreenMyHostingProps {
  websites: WebsiteSummary[];
  loading: boolean;
  error: string | null;
  searchQuery: string;
  selectedWebsiteId: number | null;
  onSearchChange: (q: string) => void;
  onCreateNew: () => void;
  onSelectWebsite: (website: WebsiteSummary) => void;
  onRetry: () => void;
}

export function ScreenMyHosting({
  websites,
  loading,
  error,
  searchQuery,
  selectedWebsiteId,
  onSearchChange,
  onCreateNew,
  onSelectWebsite,
  onRetry,
}: ScreenMyHostingProps) {
  const [showLearnMore, setShowLearnMore] = useState(false);

  return (
    <div className="flex flex-col min-h-full pb-8">
      {/* BotFather-style centered brand header */}
      <div className="flex flex-col items-center text-center px-5 pt-7 pb-5">
        <div className="mb-3.5">
          <SiteAvatar src={SITE_FATHER_AVATAR} name="Site Father" size="xl" isBrand />
        </div>
        <h1 className="text-[22px] font-semibold tracking-tight text-white">Site Father</h1>
        <p className="mt-1.5 text-[14px] leading-relaxed text-[#8b9bab] max-w-sm">
          Create, publish, and manage HTML websites directly inside Telegram.
        </p>
        <button
          type="button"
          onClick={() => setShowLearnMore(true)}
          className="mt-1.5 text-[14px] font-medium text-[#2ea6ff] hover:text-[#52b6ff] transition-colors min-h-[36px] px-3 cursor-pointer"
        >
          Learn More
        </button>
      </div>

      {/* Search Bar */}
      <div className="px-4 mb-5">
        <div className="relative flex items-center">
          <Search className="w-4 h-4 text-[#788898] absolute left-3.5 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search"
            aria-label="Search hosted websites"
            className="w-full h-11 pl-10 pr-10 rounded-xl bg-[#212d3b] text-[15px] text-white placeholder-[#788898] border border-transparent focus:border-[#2ea6ff] focus:outline-none transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2 min-w-[36px] min-h-[36px] flex items-center justify-center text-[#788898] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* My hosting section */}
      <div className="px-4">
        <div className="flex items-center justify-between px-1 mb-2">
          <h2 className="text-[14px] font-semibold text-[#2ea6ff]">My hosting</h2>
          {websites.length > 0 && (
            <span className="text-[12px] text-[#788898] tabular-nums">
              {websites.length} {websites.length === 1 ? 'website' : 'websites'}
            </span>
          )}
        </div>

        <div className="rounded-2xl bg-[#212d3b] overflow-hidden border border-[#2b3947]/70 divide-y divide-[#17212b]">
          {/* Create a New Website Action Row */}
          <button
            type="button"
            onClick={onCreateNew}
            className="w-full flex items-center gap-3.5 px-4 py-3.5 min-h-[60px] text-left hover:bg-[#273545] active:bg-[#2b3b4c] transition-colors cursor-pointer"
          >
            <div className="w-11 h-11 rounded-full bg-[#2ea6ff]/15 text-[#2ea6ff] flex items-center justify-center shrink-0">
              <Plus className="w-6 h-6 stroke-[2.2]" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[15px] font-medium text-[#2ea6ff] truncate">
                Create a New Website
              </div>
              <div className="text-[13px] text-[#8b9bab] truncate">
                Upload HTML or ZIP archive to publish live
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-[#66788a] shrink-0" />
          </button>

          {/* Loading Skeleton */}
          {loading && websites.length === 0 && (
            <div className="divide-y divide-[#17212b]">
              {[1, 2].map((item) => (
                <div key={item} className="flex items-center gap-3.5 px-4 py-3.5 min-h-[64px]">
                  <div className="w-11 h-11 rounded-full bg-[#2b3947] animate-pulse shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-36 bg-[#2b3947] rounded animate-pulse" />
                    <div className="h-3 w-24 bg-[#2b3947] rounded animate-pulse" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Error State */}
          {error && !loading && (
            <div className="px-4 py-5 text-center">
              <p className="text-[14px] text-[#ef5350] mb-3">{error}</p>
              <button
                type="button"
                onClick={onRetry}
                className="px-4 py-2 rounded-lg bg-[#2ea6ff] text-white text-[13px] font-medium hover:bg-[#3cb0ff] cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {/* Empty State */}
          {!loading && !error && websites.length === 0 && (
            <div className="px-5 py-8 text-center">
              <Globe className="w-8 h-8 text-[#5d6f82] mx-auto mb-2.5" />
              <p className="text-[14px] font-medium text-white">
                {searchQuery ? 'No matching websites found' : 'No hosted websites yet'}
              </p>
              <p className="mt-1 text-[13px] text-[#8b9bab]">
                {searchQuery
                  ? 'Try a different display name or URL slug.'
                  : 'Tap "Create a New Website" above to publish your first HTML site.'}
              </p>
            </div>
          )}

          {/* Real Website Rows */}
          {websites.map((site) => {
            const isSelected = selectedWebsiteId === site.id;
            return (
              <button
                key={site.id}
                type="button"
                onClick={() => onSelectWebsite(site)}
                className={`w-full flex items-center gap-3.5 px-4 py-3 min-h-[64px] text-left transition-colors cursor-pointer ${
                  isSelected ? 'bg-[#2a394a]' : 'hover:bg-[#273545] active:bg-[#2b3b4c]'
                }`}
              >
                <SiteAvatar src={site.icon_url} name={site.display_name} size="md" />
                <div className="flex-1 min-w-0">
                  <div className="text-[15px] font-medium text-white truncate">
                    {site.display_name}
                  </div>
                  <div className="flex items-center gap-1.5 text-[13px] text-[#8b9bab] truncate">
                    <span className="font-mono truncate">
                      {site.hosting_provider === 'cloudflare_pages'
                        ? site.hosting_url.replace(/^https?:\/\//, '')
                        : `/s/${site.slug}`}
                    </span>
                    {site.status === 'paused' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#ffb74d]">Paused</span>
                      </>
                    )}
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-[#66788a] shrink-0" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Learn More Modal */}
      {showLearnMore && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="About Site Father"
        >
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[#212d3b] border border-[#2b3947] p-6 pb-safe shadow-2xl">
            <div className="flex items-center gap-3.5 mb-4">
              <SiteAvatar src={SITE_FATHER_AVATAR} name="Site Father" size="md" isBrand />
              <div>
                <h3 className="text-[17px] font-semibold text-white">About Site Father</h3>
                <p className="text-[13px] text-[#8b9bab]">Telegram Static Website Hosting</p>
              </div>
            </div>
            <div className="space-y-3 text-[14px] leading-relaxed text-[#cfd8e3]">
              <p>
                Site Father lets you publish static HTML websites, CSS, JavaScript, images, and
                full ZIP bundles directly to live HTTPS URLs.
              </p>
              <p>
                Every site receives a unique public link, a built-in source code editor with
                syntax highlighting, automatic version snapshots, and instant ZIP backups.
              </p>
              <p className="text-[13px] text-[#8b9bab]">
                Bot commands: /start, /myhosting, /newsite, /mysites, /settings, /help
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowLearnMore(false)}
              className="mt-5 w-full h-11 rounded-xl bg-[#2ea6ff] hover:bg-[#3cb0ff] text-white text-[15px] font-medium transition-colors cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
