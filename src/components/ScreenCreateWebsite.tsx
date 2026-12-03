import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  FileArchive,
  FileCode2,
  Loader2,
  Sparkles,
  Upload,
  X,
  AlertCircle,
} from 'lucide-react';
import { checkSlugAvailability, createWebsiteRequest } from '../lib/api.ts';
import { triggerHaptic } from '../lib/telegram.ts';
import type { WebsiteDetail } from '../types.ts';

interface ScreenCreateWebsiteProps {
  cloudflarePagesConfigured: boolean;
  onBack: () => void;
  onCreated: (website: WebsiteDetail) => void;
}

function toSlugDraft(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+/, '');
}

export function ScreenCreateWebsite({
  cloudflarePagesConfigured,
  onBack,
  onCreated,
}: ScreenCreateWebsiteProps) {
  const [displayName, setDisplayName] = useState('');
  const [description, setDescription] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);

  const [iconFile, setIconFile] = useState<File | null>(null);
  const [iconPreview, setIconPreview] = useState<string | null>(null);
  const [siteFile, setSiteFile] = useState<File | null>(null);

  const [slugStatus, setSlugStatus] = useState<{
    checking: boolean;
    valid: boolean;
    available: boolean;
    message?: string;
  }>({ checking: false, valid: false, available: false });

  const [submitting, setSubmitting] = useState(false);
  const [stageText, setStageText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const iconInputRef = useRef<HTMLInputElement>(null);
  const siteInputRef = useRef<HTMLInputElement>(null);

  // Auto-suggest slug from Display Name until user manually edits slug
  useEffect(() => {
    if (!slugTouched && displayName) {
      const generated = toSlugDraft(displayName).replace(/-+$/, '');
      setSlug(generated);
    }
  }, [displayName, slugTouched]);

  // Debounced live slug availability check against backend DB
  useEffect(() => {
    const trimmed = slug.trim().toLowerCase();
    if (!trimmed) {
      setSlugStatus({ checking: false, valid: false, available: false });
      return;
    }

    setSlugStatus((prev) => ({ ...prev, checking: true }));
    const timer = setTimeout(async () => {
      try {
        const res = await checkSlugAvailability(trimmed);
        setSlugStatus({
          checking: false,
          valid: res.valid,
          available: res.available,
          message: res.error,
        });
      } catch {
        setSlugStatus({
          checking: false,
          valid: false,
          available: false,
          message: 'Could not verify URL availability.',
        });
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [slug]);

  useEffect(() => {
    return () => {
      if (iconPreview) URL.revokeObjectURL(iconPreview);
    };
  }, [iconPreview]);

  const handleIconPick = (file: File | undefined) => {
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!['png', 'jpg', 'jpeg', 'webp', 'ico'].includes(ext)) {
      setError('Unsupported icon format. Use PNG, JPG, JPEG, WEBP, or ICO.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Website icon exceeds 5 MB limit.');
      return;
    }
    setError(null);
    if (iconPreview) URL.revokeObjectURL(iconPreview);
    setIconFile(file);
    setIconPreview(URL.createObjectURL(file));
  };

  const handleSiteFilePick = (file: File | undefined) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.html') && !lower.endsWith('.htm') && !lower.endsWith('.zip')) {
      setError('Unsupported upload. Select an index.html, .html file, or .zip archive.');
      return;
    }
    setError(null);
    setSiteFile(file);
  };

  const handleAttachStarterHtml = () => {
    const siteTitle = displayName.trim() || 'My Website';
    const siteDesc = description.trim() || 'Hosted on Site Father.';
    const starterHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${siteTitle}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #0f172a;
      color: #f8fafc;
    }
    main {
      max-width: 640px;
      width: 100%;
      background: #1e293b;
      border: 1px solid #334155;
      border-radius: 16px;
      padding: 32px;
    }
    h1 { margin: 0 0 12px; font-size: 28px; }
    p { margin: 0; color: #cbd5e1; line-height: 1.6; }
  </style>
</head>
<body>
  <main>
    <h1>${siteTitle}</h1>
    <p>${siteDesc}</p>
  </main>
</body>
</html>`;
    const file = new File([starterHtml], 'index.html', { type: 'text/html' });
    setSiteFile(file);
    setError(null);
    triggerHaptic('selection');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (displayName.trim().length < 2) {
      setError('Please enter a Website Display Name (at least 2 characters).');
      return;
    }
    if (!slug.trim()) {
      setError('Please enter a Website URL Name.');
      return;
    }
    if (!siteFile) {
      setError('Please upload an index.html file or a .zip website archive.');
      return;
    }

    setSubmitting(true);
    setStageText('Uploading website...');

    try {
      const fd = new FormData();
      fd.append('displayName', displayName.trim());
      fd.append('description', description.trim());
      fd.append('slug', slug.trim().toLowerCase());
      fd.append('siteFile', siteFile);
      if (iconFile) {
        fd.append('icon', iconFile);
      }

      const validateTimer = setTimeout(() => setStageText('Validating HTML...'), 350);
      const publishTimer = setTimeout(() => setStageText('Publishing website...'), 700);

      try {
        const created = await createWebsiteRequest(fd);
        triggerHaptic('success');
        onCreated(created);
      } finally {
        clearTimeout(validateTimer);
        clearTimeout(publishTimer);
      }
    } catch (err) {
      triggerHaptic('error');
      setError(err instanceof Error ? err.message : 'Failed to create website.');
    } finally {
      setSubmitting(false);
      setStageText('');
    }
  };

  const originPreview =
    typeof window !== 'undefined' ? `${window.location.origin}/s/` : 'https://your-domain.com/s/';

  return (
    <div className="flex flex-col min-h-full">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 flex items-center gap-3 px-4 h-14 bg-[#17212b]/95 backdrop-blur-md border-b border-[#212d3b]">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to My hosting"
          className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-full text-[#8b9bab] hover:text-white hover:bg-[#212d3b] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-[17px] font-semibold text-white truncate">New website</h1>
      </header>

      <form onSubmit={handleSubmit} className="flex-1 flex flex-col justify-between pb-24">
        <div className="px-4 pt-6 space-y-6 max-w-2xl w-full mx-auto">
          {/* Icon Upload Area (matches BotFather New Bot top icon picker) */}
          <div className="flex flex-col items-center text-center">
            <div className="relative">
              <button
                type="button"
                onClick={() => iconInputRef.current?.click()}
                className="w-24 h-24 rounded-full bg-[#212d3b] border-2 border-dashed border-[#344659] hover:border-[#2ea6ff] flex flex-col items-center justify-center overflow-hidden transition-colors cursor-pointer group"
                aria-label="Upload website icon"
              >
                {iconPreview ? (
                  <img
                    src={iconPreview}
                    alt="Website icon preview"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center text-[#2ea6ff] group-hover:text-[#52b6ff]">
                    <Camera className="w-7 h-7 mb-1" />
                    <span className="text-[11px] font-medium">Icon</span>
                  </div>
                )}
              </button>
              {iconPreview && (
                <button
                  type="button"
                  onClick={() => {
                    if (iconPreview) URL.revokeObjectURL(iconPreview);
                    setIconFile(null);
                    setIconPreview(null);
                  }}
                  aria-label="Remove icon"
                  className="absolute -top-1 -right-1 w-7 h-7 rounded-full bg-[#17212b] border border-[#2b3947] text-[#8b9bab] hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <input
              ref={iconInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.webp,.ico,image/png,image/jpeg,image/webp,image/x-icon"
              className="hidden"
              onChange={(e) => handleIconPick(e.target.files?.[0])}
            />

            <h2 className="mt-4 text-[20px] font-semibold text-white">New website</h2>
            <p className="mt-1 text-[14px] text-[#8b9bab] max-w-sm">
              Set your website name, unique hosting URL, and upload an HTML file or ZIP bundle.
            </p>
          </div>

          {/* Error Banner */}
          {error && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#ef5350]/12 border border-[#ef5350]/35 text-[#ff8a80] text-[13px]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Field 1: Website Display Name */}
          <div className="space-y-1.5">
            <label htmlFor="sf-display-name" className="block px-1 text-[13px] font-medium text-[#2ea6ff]">
              Website Display Name
            </label>
            <input
              id="sf-display-name"
              type="text"
              required
              maxLength={64}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="My Portfolio"
              className="w-full h-12 px-4 rounded-xl bg-[#212d3b] text-[15px] text-white placeholder-[#68798b] border border-[#2b3947] focus:border-[#2ea6ff] focus:outline-none transition-colors"
            />
            <p className="px-1 text-[12px] text-[#788898]">
              Shown inside My hosting. This is not your public URL slug.
            </p>
          </div>

          {/* Field 2: Website Description */}
          <div className="space-y-1.5">
            <label htmlFor="sf-description" className="block px-1 text-[13px] font-medium text-[#2ea6ff]">
              Website Description (Optional)
            </label>
            <textarea
              id="sf-description"
              rows={2}
              maxLength={300}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="My personal portfolio website."
              className="w-full px-4 py-3 rounded-xl bg-[#212d3b] text-[15px] text-white placeholder-[#68798b] border border-[#2b3947] focus:border-[#2ea6ff] focus:outline-none transition-colors resize-none"
            />
          </div>

          {/* Field 3: Website URL Name */}
          <div className="space-y-1.5">
            <label htmlFor="sf-slug" className="block px-1 text-[13px] font-medium text-[#2ea6ff]">
              Website URL Name
            </label>
            <div className="flex items-center rounded-xl bg-[#212d3b] border border-[#2b3947] focus-within:border-[#2ea6ff] transition-colors overflow-hidden">
              <span className="pl-3.5 pr-1 text-[13px] font-mono text-[#788898] shrink-0 select-none">
                /s/
              </span>
              <input
                id="sf-slug"
                type="text"
                required
                maxLength={48}
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(toSlugDraft(e.target.value));
                }}
                placeholder="myportfolio"
                className="flex-1 h-12 pr-3 bg-transparent text-[15px] font-mono text-white placeholder-[#68798b] focus:outline-none min-w-0"
              />
              {slug.trim() && (
                <div className="pr-3.5 shrink-0">
                  {slugStatus.checking ? (
                    <Loader2 className="w-4 h-4 text-[#8b9bab] animate-spin" />
                  ) : slugStatus.valid && slugStatus.available ? (
                    <CheckCircle2 className="w-4 h-4 text-[#4caf50]" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-[#ef5350]" />
                  )}
                </div>
              )}
            </div>
            <div className="px-1 flex flex-col gap-0.5">
              {cloudflarePagesConfigured ? (
                <span className="text-[12px] font-mono text-[#8b9bab] truncate">
                  https://{slug.trim().replace(/-+$/, '') || 'myportfolio'}-&lt;id&gt;.pages.dev
                </span>
              ) : (
                <>
                  <span className="text-[12px] font-mono text-[#8b9bab] truncate">
                    {originPreview}
                    {slug.trim().replace(/-+$/, '') || 'myportfolio'}
                  </span>
                  <span className="text-[11px] text-[#788898]">
                    Target Pages format: https://{slug.trim().replace(/-+$/, '') || 'myportfolio'}
                    -&lt;id&gt;.pages.dev (connect Cloudflare credentials to deploy to *.pages.dev)
                  </span>
                </>
              )}
              {slug.trim() && !slugStatus.checking && slugStatus.message && (
                <span className="text-[12px] text-[#ef5350]">{slugStatus.message}</span>
              )}
              {slug.trim() && !slugStatus.checking && slugStatus.valid && slugStatus.available && (
                <span className="text-[12px] text-[#4caf50]">URL name is available.</span>
              )}
            </div>
          </div>

          {/* Field 4: HTML / ZIP File Upload */}
          <div className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <label className="text-[13px] font-medium text-[#2ea6ff]">
                HTML File Upload
              </label>
              <button
                type="button"
                onClick={handleAttachStarterHtml}
                className="inline-flex items-center gap-1 text-[12px] font-medium text-[#2ea6ff] hover:text-[#52b6ff] cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Use Starter HTML</span>
              </button>
            </div>

            <input
              ref={siteInputRef}
              type="file"
              accept=".html,.htm,.zip,text/html,application/zip"
              className="hidden"
              onChange={(e) => handleSiteFilePick(e.target.files?.[0])}
            />

            <button
              type="button"
              onClick={() => siteInputRef.current?.click()}
              className="w-full rounded-2xl bg-[#212d3b] hover:bg-[#273545] border border-dashed border-[#344659] hover:border-[#2ea6ff] p-4 text-left transition-colors cursor-pointer"
            >
              {siteFile ? (
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-xl bg-[#2ea6ff]/15 text-[#2ea6ff] flex items-center justify-center shrink-0">
                    {siteFile.name.toLowerCase().endsWith('.zip') ? (
                      <FileArchive className="w-5 h-5" />
                    ) : (
                      <FileCode2 className="w-5 h-5" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[14px] font-medium text-white truncate">
                      {siteFile.name}
                    </div>
                    <div className="text-[12px] text-[#8b9bab] tabular-nums">
                      {(siteFile.size / 1024).toFixed(1)} KB · Tap to replace file
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-xl bg-[#1b2633] text-[#2ea6ff] flex items-center justify-center shrink-0">
                    <Upload className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[14px] font-medium text-white">
                      Select index.html or .zip archive
                    </div>
                    <div className="text-[12px] text-[#8b9bab]">
                      Supports HTML, CSS, JS, images &amp; fonts inside ZIP
                    </div>
                  </div>
                </div>
              )}
            </button>
          </div>
        </div>

        {/* Fixed Bottom Create Button (matches BotFather fixed bottom blue CTA) */}
        <div className="fixed bottom-0 left-0 right-0 lg:left-auto lg:right-auto lg:sticky lg:bottom-0 z-20 p-4 pb-safe bg-[#17212b]/95 backdrop-blur-md border-t border-[#212d3b]">
          <div className="max-w-2xl mx-auto">
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 rounded-xl bg-[#2ea6ff] hover:bg-[#3eb0ff] disabled:opacity-60 text-white text-[15px] font-semibold flex items-center justify-center gap-2 active:scale-[0.99] transition-all cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{stageText || 'Publishing website...'}</span>
                </>
              ) : (
                <span>Create Website</span>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
