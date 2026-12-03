import { useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Check,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileCode2,
  FileText,
  FileUp,
  Globe,
  History,
  Image as ImageIcon,
  Link2,
  Loader2,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Save,
  Settings,
  Sliders,
  Trash2,
  Type,
  AlertCircle,
  CheckCircle2,
  X,
} from 'lucide-react';
import {
  downloadAuthenticatedFile,
  publishWebsiteToPagesRequest,
  updateWebsiteIconRequest,
  updateWebsiteInfoRequest,
  updateWebsiteSettingsRequest,
  uploadWebsiteBundleRequest,
} from '../lib/api.ts';
import { openExternalUrl, triggerHaptic } from '../lib/telegram.ts';
import type { WebsiteDetail } from '../types.ts';
import { HtmlCodeEditor } from './HtmlCodeEditor.tsx';
import { SiteAvatar } from './SiteAvatar.tsx';
import { VersionHistoryModal } from './VersionHistoryModal.tsx';

interface ScreenManageWebsiteProps {
  website: WebsiteDetail;
  cloudflarePagesConfigured: boolean;
  onBack: () => void;
  onUpdated: (updated: WebsiteDetail) => void;
  onDeleteConfirm: (website: WebsiteDetail) => Promise<void>;
}

type ActiveDialog =
  | null
  | 'edit_info'
  | 'edit_name'
  | 'edit_slug'
  | 'edit_description'
  | 'visibility'
  | 'hosting_settings'
  | 'custom_domain'
  | 'delete_confirm';

export function ScreenManageWebsite({
  website,
  cloudflarePagesConfigured,
  onBack,
  onUpdated,
  onDeleteConfirm,
}: ScreenManageWebsiteProps) {
  const [copied, setCopied] = useState(false);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [activeDialog, setActiveDialog] = useState<ActiveDialog>(null);

  // Dialog form state
  const [draftName, setDraftName] = useState(website.display_name);
  const [draftSlug, setDraftSlug] = useState(website.slug);
  const [draftDesc, setDraftDesc] = useState(website.description);
  const [draftVisibility, setDraftVisibility] = useState(website.settings.visibility || 'public');
  const [draftCleanUrls, setDraftCleanUrls] = useState(website.settings.clean_urls !== 'false');
  const [draftCustom404, setDraftCustom404] = useState(website.settings.custom_404 !== 'false');
  const [draftCacheMaxAge, setDraftCacheMaxAge] = useState(website.settings.cache_max_age || '60');
  const [draftCustomDomain, setDraftCustomDomain] = useState(website.settings.custom_domain || '');
  const [savingDialog, setSavingDialog] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const iconInputRef = useRef<HTMLInputElement>(null);
  const htmlInputRef = useRef<HTMLInputElement>(null);

  const openDialog = (dialog: ActiveDialog) => {
    setDialogError(null);
    setDraftName(website.display_name);
    setDraftSlug(website.slug);
    setDraftDesc(website.description);
    setDraftVisibility(website.settings.visibility || 'public');
    setDraftCleanUrls(website.settings.clean_urls !== 'false');
    setDraftCustom404(website.settings.custom_404 !== 'false');
    setDraftCacheMaxAge(website.settings.cache_max_age || '60');
    setDraftCustomDomain(website.settings.custom_domain || '');
    setActiveDialog(dialog);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(website.hosting_url);
      setCopied(true);
      triggerHaptic('success');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setBanner({ type: 'error', text: 'Unable to copy URL to clipboard.' });
    }
  };

  const handleToggleStatus = async () => {
    const nextStatus = website.status === 'published' ? 'paused' : 'published';
    setBusyMessage(nextStatus === 'published' ? 'Republishing website...' : 'Pausing website...');
    setBanner(null);
    try {
      const updated = await updateWebsiteInfoRequest(website.id, { status: nextStatus });
      onUpdated(updated);
      triggerHaptic('success');
      setBanner({
        type: 'success',
        text: nextStatus === 'published' ? 'Website republished live.' : 'Website hosting paused.',
      });
    } catch (err) {
      triggerHaptic('error');
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update hosting status.',
      });
    } finally {
      setBusyMessage(null);
    }
  };

  const handleIconFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setBusyMessage('Updating website icon...');
    setBanner(null);
    try {
      const updated = await updateWebsiteIconRequest(website.id, file);
      onUpdated(updated);
      triggerHaptic('success');
      setBanner({ type: 'success', text: 'Website icon updated.' });
    } catch (err) {
      triggerHaptic('error');
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update website icon.',
      });
    } finally {
      setBusyMessage(null);
      if (iconInputRef.current) iconInputRef.current.value = '';
    }
  };

  const handleBundleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setBusyMessage('Uploading and publishing new HTML...');
    setBanner(null);
    try {
      const updated = await uploadWebsiteBundleRequest(website.id, file);
      onUpdated(updated);
      triggerHaptic('success');
      setBanner({
        type: 'success',
        text: 'Website files updated and published successfully.',
      });
    } catch (err) {
      triggerHaptic('error');
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to upload website files.',
      });
    } finally {
      setBusyMessage(null);
      if (htmlInputRef.current) htmlInputRef.current.value = '';
    }
  };

  const handleDownloadSource = async () => {
    setBusyMessage('Preparing index.html download...');
    try {
      await downloadAuthenticatedFile(
        `/api/websites/${website.id}/download-source?file=index.html`,
        `${website.slug}-index.html`
      );
      triggerHaptic('success');
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to download HTML source.',
      });
    } finally {
      setBusyMessage(null);
    }
  };

  const handlePublishToPages = async () => {
    setBusyMessage('Deploying to Cloudflare Pages (*.pages.dev)...');
    setBanner(null);
    try {
      const updated = await publishWebsiteToPagesRequest(website.id);
      onUpdated(updated);
      triggerHaptic('success');
      setBanner({
        type: 'success',
        text: `Published live to ${updated.hosting_url}`,
      });
    } catch (err) {
      triggerHaptic('error');
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to deploy to Cloudflare Pages.',
      });
    } finally {
      setBusyMessage(null);
    }
  };

  const handleDownloadBackup = async () => {
    setBusyMessage('Creating website ZIP backup...');
    try {
      await downloadAuthenticatedFile(
        `/api/websites/${website.id}/backup`,
        `${website.slug}-backup.zip`
      );
      triggerHaptic('success');
      setBanner({ type: 'success', text: 'Website backup ZIP downloaded.' });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to create website backup.',
      });
    } finally {
      setBusyMessage(null);
    }
  };

  const handleSaveDialog = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDialog(true);
    setDialogError(null);

    try {
      let updated: WebsiteDetail;
      if (activeDialog === 'edit_info') {
        updated = await updateWebsiteInfoRequest(website.id, {
          displayName: draftName,
          description: draftDesc,
          slug: draftSlug,
        });
      } else if (activeDialog === 'edit_name') {
        updated = await updateWebsiteInfoRequest(website.id, { displayName: draftName });
      } else if (activeDialog === 'edit_slug') {
        updated = await updateWebsiteInfoRequest(website.id, { slug: draftSlug });
      } else if (activeDialog === 'edit_description') {
        updated = await updateWebsiteInfoRequest(website.id, { description: draftDesc });
      } else if (activeDialog === 'visibility') {
        updated = await updateWebsiteSettingsRequest(website.id, { visibility: draftVisibility });
      } else if (activeDialog === 'hosting_settings') {
        updated = await updateWebsiteSettingsRequest(website.id, {
          clean_urls: draftCleanUrls ? 'true' : 'false',
          custom_404: draftCustom404 ? 'true' : 'false',
          cache_max_age: draftCacheMaxAge,
        });
      } else if (activeDialog === 'custom_domain') {
        updated = await updateWebsiteSettingsRequest(website.id, {
          custom_domain: draftCustomDomain,
        });
      } else {
        return;
      }

      onUpdated(updated);
      triggerHaptic('success');
      setActiveDialog(null);
      setBanner({ type: 'success', text: 'Website updated successfully.' });
    } catch (err) {
      triggerHaptic('error');
      setDialogError(err instanceof Error ? err.message : 'Failed to update website.');
    } finally {
      setSavingDialog(false);
    }
  };

  const handleConfirmDelete = async () => {
    setSavingDialog(true);
    setDialogError(null);
    try {
      await onDeleteConfirm(website);
      triggerHaptic('success');
    } catch (err) {
      triggerHaptic('error');
      setDialogError(err instanceof Error ? err.message : 'Failed to delete website.');
      setSavingDialog(false);
    }
  };

  const lastUpdatedText = new Date(`${website.updated_at}Z`).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const visibilityLabel =
    (website.settings.visibility || 'public').charAt(0).toUpperCase() +
    (website.settings.visibility || 'public').slice(1);

  return (
    <div className="flex flex-col min-h-full pb-10">
      {/* Hidden file inputs for icon & HTML/ZIP upload */}
      <input
        ref={iconInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,.ico,image/png,image/jpeg,image/webp,image/x-icon"
        className="hidden"
        onChange={(e) => void handleIconFileSelected(e.target.files?.[0])}
      />
      <input
        ref={htmlInputRef}
        type="file"
        accept=".html,.htm,.zip,text/html,application/zip"
        className="hidden"
        onChange={(e) => void handleBundleFileSelected(e.target.files?.[0])}
      />

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 px-4 h-14 bg-[#17212b]/95 backdrop-blur-md border-b border-[#212d3b]">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to My hosting"
            className="min-w-[44px] min-h-[44px] -ml-2 lg:hidden flex items-center justify-center rounded-full text-[#8b9bab] hover:text-white hover:bg-[#212d3b] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-[17px] font-semibold text-white truncate">
            {website.display_name}
          </h1>
        </div>

        <button
          type="button"
          onClick={() => openExternalUrl(website.preview_url || website.hosting_url)}
          className="h-9 px-3 rounded-lg bg-[#212d3b] hover:bg-[#273545] text-[#2ea6ff] text-[13px] font-medium flex items-center gap-1.5 shrink-0 cursor-pointer"
        >
          <span>Open</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </button>
      </header>

      <div className="max-w-2xl w-full mx-auto px-4 pt-5 space-y-5">
        {/* Feedback Banner */}
        {(busyMessage || banner) && (
          <div
            className={`flex items-center justify-between gap-2.5 px-4 py-3 rounded-xl text-[13px] ${
              busyMessage
                ? 'bg-[#212d3b] text-[#cfd8e3] border border-[#2b3947]'
                : banner?.type === 'error'
                  ? 'bg-[#ef5350]/12 text-[#ff8a80] border border-[#ef5350]/35'
                  : 'bg-[#4caf50]/12 text-[#81c784] border border-[#4caf50]/35'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {busyMessage ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#2ea6ff] shrink-0" />
              ) : banner?.type === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span className="truncate">{busyMessage || banner?.text}</span>
            </div>
            {!busyMessage && banner && (
              <button
                type="button"
                onClick={() => setBanner(null)}
                aria-label="Dismiss message"
                className="text-current opacity-75 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {/* SECTION 1: WEBSITE PROFILE */}
        <section className="rounded-2xl bg-[#212d3b] border border-[#2b3947]/70 p-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => iconInputRef.current?.click()}
              title="Change website icon"
              className="relative group shrink-0 cursor-pointer"
            >
              <SiteAvatar src={website.icon_url} name={website.display_name} size="lg" />
            </button>
            <div className="flex-1 min-w-0">
              <h2 className="text-[19px] font-semibold text-white truncate">
                {website.display_name}
              </h2>
              <div className="text-[13px] font-mono text-[#2ea6ff] truncate mt-0.5">
                /s/{website.slug}
              </div>
              {website.description && (
                <p className="mt-1.5 text-[13px] text-[#8b9bab] line-clamp-2">
                  {website.description}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* SECTION 2: HOSTING LINK (BotFather API Token style replacement) */}
        <section>
          <div className="px-1 mb-2 flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-[#2ea6ff]">Hosting Link</h3>
            <span className="text-[12px] text-[#8b9bab] tabular-nums">
              {website.files.length} {website.files.length === 1 ? 'file' : 'files'} · Updated{' '}
              {lastUpdatedText}
            </span>
          </div>

          <div className="rounded-2xl bg-[#212d3b] border border-[#2b3947]/70 overflow-hidden">
            <div className="p-4">
              <div className="p-3 rounded-xl bg-[#17212b] border border-[#2b3947] font-mono text-[13px] text-[#cfd8e3] break-all select-all">
                {website.hosting_url}
              </div>

              <div className="mt-3 flex items-center justify-between text-[13px]">
                <span className="text-[#8b9bab]">
                  Status:{' '}
                  <strong
                    className={
                      website.status === 'published'
                        ? 'text-[#4caf50] font-medium'
                        : 'text-[#ffb74d] font-medium'
                    }
                  >
                    {website.status === 'published' ? 'Published (Live)' : 'Paused'}
                  </strong>
                </span>
                <span className="text-[#8b9bab] tabular-nums">
                  Visibility: <strong className="text-white font-medium">{visibilityLabel}</strong>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 border-t border-[#17212b] divide-x divide-[#17212b]">
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                className="h-12 flex items-center justify-center gap-1.5 text-[14px] font-medium text-[#2ea6ff] hover:bg-[#273545] transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4 text-[#4caf50]" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>

              <button
                type="button"
                onClick={() => openExternalUrl(website.preview_url || website.hosting_url)}
                className="h-12 flex items-center justify-center gap-1.5 text-[14px] font-medium text-[#2ea6ff] hover:bg-[#273545] transition-colors cursor-pointer"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Open</span>
              </button>

              <button
                type="button"
                onClick={() => void handleToggleStatus()}
                className="h-12 flex items-center justify-center gap-1.5 text-[14px] font-medium text-[#cfd8e3] hover:bg-[#273545] transition-colors cursor-pointer"
              >
                {website.status === 'published' ? (
                  <>
                    <PauseCircle className="w-4 h-4 text-[#ffb74d]" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <PlayCircle className="w-4 h-4 text-[#4caf50]" />
                    <span>Republish</span>
                  </>
                )}
              </button>
            </div>

            {website.hosting_provider !== 'cloudflare_pages' && (
              <div className="px-4 py-3 bg-[#1a2430] border-t border-[#17212b] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                <div className="min-w-0">
                  <div className="text-[12px] text-[#8b9bab]">
                    Cloudflare Pages target:{' '}
                    <span className="font-mono text-[#cfd8e3] break-all">
                      {website.target_pages_url}
                    </span>
                  </div>
                  {!cloudflarePagesConfigured && (
                    <div className="text-[11px] text-[#788898] mt-0.5">
                      Set CF_ACCOUNT_ID and CF_API_TOKEN in server environment to publish live to
                      *.pages.dev.
                    </div>
                  )}
                </div>
                {cloudflarePagesConfigured && (
                  <button
                    type="button"
                    onClick={() => void handlePublishToPages()}
                    className="h-9 px-3.5 rounded-lg bg-[#2ea6ff] hover:bg-[#3cb0ff] text-white text-[13px] font-medium shrink-0 cursor-pointer"
                  >
                    Deploy to *.pages.dev
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        {/* SECTION 3: HTML MANAGEMENT */}
        <section>
          <h3 className="px-1 mb-2 text-[13px] font-semibold text-[#2ea6ff]">HTML Management</h3>
          <div className="rounded-2xl bg-[#212d3b] border border-[#2b3947]/70 overflow-hidden divide-y divide-[#17212b]">
            <ActionRow
              icon={<Code2 className="w-5 h-5 text-[#2ea6ff]" />}
              label="View HTML Source"
              detail="Inspect stored index.html and static assets"
              onClick={() => setEditorOpen(true)}
            />
            <ActionRow
              icon={<Edit3 className="w-5 h-5 text-[#2ea6ff]" />}
              label="Edit HTML"
              detail="Syntax-highlighted editor with search & replace"
              onClick={() => setEditorOpen(true)}
            />
            <ActionRow
              icon={<Save className="w-5 h-5 text-[#2ea6ff]" />}
              label="Save HTML"
              detail="Open editor to edit and publish changes live"
              onClick={() => setEditorOpen(true)}
            />
            <ActionRow
              icon={<FileUp className="w-5 h-5 text-[#2ea6ff]" />}
              label="Upload New HTML"
              detail="Upload an HTML file or ZIP bundle"
              onClick={() => htmlInputRef.current?.click()}
            />
            <ActionRow
              icon={<RefreshCw className="w-5 h-5 text-[#2ea6ff]" />}
              label="Replace Existing HTML"
              detail="Deploy a fresh build while keeping version history"
              onClick={() => htmlInputRef.current?.click()}
            />
            <ActionRow
              icon={<ExternalLink className="w-5 h-5 text-[#2ea6ff]" />}
              label="Preview HTML"
              detail="Open the actual published website"
              onClick={() => openExternalUrl(website.preview_url || website.hosting_url)}
            />
            <ActionRow
              icon={<History className="w-5 h-5 text-[#2ea6ff]" />}
              label="Restore Previous Version"
              detail={`${website.versions.length} saved ${website.versions.length === 1 ? 'version' : 'versions'}`}
              onClick={() => setVersionsOpen(true)}
            />
            <ActionRow
              icon={<Download className="w-5 h-5 text-[#2ea6ff]" />}
              label="Download HTML Source"
              detail="Download index.html"
              onClick={() => void handleDownloadSource()}
            />
          </div>
        </section>

        {/* SECTION 4: SETTINGS (All 10 BotFather-style items) */}
        <section>
          <h3 className="px-1 mb-2 text-[13px] font-semibold text-[#2ea6ff]">Settings</h3>
          <div className="rounded-2xl bg-[#212d3b] border border-[#2b3947]/70 overflow-hidden divide-y divide-[#17212b]">
            <ActionRow
              icon={<Settings className="w-5 h-5 text-[#8b9bab]" />}
              label="Edit Website Information"
              detail="Name, URL slug, and description"
              onClick={() => openDialog('edit_info')}
            />
            <ActionRow
              icon={<ImageIcon className="w-5 h-5 text-[#8b9bab]" />}
              label="Change Website Icon"
              detail="PNG, JPG, WEBP, or ICO (also used as favicon)"
              onClick={() => iconInputRef.current?.click()}
            />
            <ActionRow
              icon={<Type className="w-5 h-5 text-[#8b9bab]" />}
              label="Change Website Display Name"
              detail={website.display_name}
              onClick={() => openDialog('edit_name')}
            />
            <ActionRow
              icon={<Link2 className="w-5 h-5 text-[#8b9bab]" />}
              label="Change Website URL"
              detail={`/s/${website.slug}`}
              onClick={() => openDialog('edit_slug')}
            />
            <ActionRow
              icon={<FileText className="w-5 h-5 text-[#8b9bab]" />}
              label="Website Description"
              detail={website.description || 'Not set'}
              onClick={() => openDialog('edit_description')}
            />
            <ActionRow
              icon={<Eye className="w-5 h-5 text-[#8b9bab]" />}
              label="Website Visibility"
              detail={visibilityLabel}
              onClick={() => openDialog('visibility')}
            />
            <ActionRow
              icon={<Sliders className="w-5 h-5 text-[#8b9bab]" />}
              label="Hosting Settings"
              detail={`Clean URLs ${website.settings.clean_urls !== 'false' ? 'On' : 'Off'} · Cache ${website.settings.cache_max_age || '60'}s`}
              onClick={() => openDialog('hosting_settings')}
            />
            <ActionRow
              icon={<Globe className="w-5 h-5 text-[#8b9bab]" />}
              label="Custom Domain Settings"
              detail={website.settings.custom_domain || 'Not configured'}
              onClick={() => openDialog('custom_domain')}
            />
            <ActionRow
              icon={<Archive className="w-5 h-5 text-[#8b9bab]" />}
              label="Website Backup"
              detail="Download full ZIP archive"
              onClick={() => void handleDownloadBackup()}
            />
            <ActionRow
              icon={<Trash2 className="w-5 h-5 text-[#ef5350]" />}
              label="Delete Website"
              detail="Permanently remove website and hosted files"
              danger
              onClick={() => openDialog('delete_confirm')}
            />
          </div>
        </section>
      </div>

      {/* CodeMirror HTML Editor Modal */}
      {editorOpen && (
        <HtmlCodeEditor
          website={website}
          onClose={() => setEditorOpen(false)}
          onSaved={(updated) => onUpdated(updated)}
        />
      )}

      {/* Version History Modal */}
      {versionsOpen && (
        <VersionHistoryModal
          website={website}
          onClose={() => setVersionsOpen(false)}
          onRestored={(updated) => {
            onUpdated(updated);
            setBanner({ type: 'success', text: 'Previous version restored and published live.' });
          }}
        />
      )}

      {/* Settings & Delete Modals */}
      {activeDialog && activeDialog !== 'delete_confirm' && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSaveDialog(e)}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[#212d3b] border border-[#2b3947] p-5 pb-safe shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[17px] font-semibold text-white">
                {activeDialog === 'edit_info' && 'Edit Website Information'}
                {activeDialog === 'edit_name' && 'Change Website Display Name'}
                {activeDialog === 'edit_slug' && 'Change Website URL'}
                {activeDialog === 'edit_description' && 'Website Description'}
                {activeDialog === 'visibility' && 'Website Visibility'}
                {activeDialog === 'hosting_settings' && 'Hosting Settings'}
                {activeDialog === 'custom_domain' && 'Custom Domain Settings'}
              </h3>
              <button
                type="button"
                onClick={() => setActiveDialog(null)}
                aria-label="Close modal"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[#8b9bab] hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {dialogError && (
              <div className="p-3 rounded-xl bg-[#ef5350]/12 border border-[#ef5350]/35 text-[#ff8a80] text-[13px]">
                {dialogError}
              </div>
            )}

            {(activeDialog === 'edit_info' || activeDialog === 'edit_name') && (
              <div>
                <label className="block text-[13px] text-[#2ea6ff] mb-1.5">
                  Website Display Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={64}
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#17212b] border border-[#2b3947] focus:border-[#2ea6ff] text-white text-[15px] focus:outline-none"
                />
              </div>
            )}

            {(activeDialog === 'edit_info' || activeDialog === 'edit_slug') && (
              <div>
                <label className="block text-[13px] text-[#2ea6ff] mb-1.5">
                  Website URL Name
                </label>
                <div className="flex items-center rounded-xl bg-[#17212b] border border-[#2b3947] focus-within:border-[#2ea6ff] px-3">
                  <span className="text-[13px] font-mono text-[#788898]">/s/</span>
                  <input
                    type="text"
                    required
                    maxLength={48}
                    value={draftSlug}
                    onChange={(e) =>
                      setDraftSlug(
                        e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-{2,}/g, '-')
                      )
                    }
                    className="flex-1 h-11 pl-1 bg-transparent font-mono text-white text-[15px] focus:outline-none"
                  />
                </div>
              </div>
            )}

            {(activeDialog === 'edit_info' || activeDialog === 'edit_description') && (
              <div>
                <label className="block text-[13px] text-[#2ea6ff] mb-1.5">
                  Website Description
                </label>
                <textarea
                  rows={3}
                  maxLength={300}
                  value={draftDesc}
                  onChange={(e) => setDraftDesc(e.target.value)}
                  className="w-full p-3.5 rounded-xl bg-[#17212b] border border-[#2b3947] focus:border-[#2ea6ff] text-white text-[14px] focus:outline-none resize-none"
                />
              </div>
            )}

            {activeDialog === 'visibility' && (
              <div className="space-y-2">
                {[
                  {
                    value: 'public',
                    title: 'Public',
                    desc: 'Anyone with the hosting URL can access the website.',
                  },
                  {
                    value: 'unlisted',
                    title: 'Unlisted',
                    desc: 'Accessible via direct link, excluded from public directories.',
                  },
                  {
                    value: 'private',
                    title: 'Private',
                    desc: 'Only you can preview the website from Site Father.',
                  },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setDraftVisibility(opt.value)}
                    className={`w-full text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                      draftVisibility === opt.value
                        ? 'bg-[#2ea6ff]/15 border-[#2ea6ff]'
                        : 'bg-[#17212b] border-[#2b3947] hover:border-[#3c5064]'
                    }`}
                  >
                    <div className="text-[14px] font-medium text-white">{opt.title}</div>
                    <div className="text-[12px] text-[#8b9bab] mt-0.5">{opt.desc}</div>
                  </button>
                ))}
              </div>
            )}

            {activeDialog === 'hosting_settings' && (
              <div className="space-y-3.5">
                <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#17212b] border border-[#2b3947] cursor-pointer">
                  <div>
                    <div className="text-[14px] font-medium text-white">Clean URLs</div>
                    <div className="text-[12px] text-[#8b9bab]">
                      Serve /about as /about.html automatically
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={draftCleanUrls}
                    onChange={(e) => setDraftCleanUrls(e.target.checked)}
                    className="w-5 h-5 accent-[#2ea6ff]"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#17212b] border border-[#2b3947] cursor-pointer">
                  <div>
                    <div className="text-[14px] font-medium text-white">Custom 404 Page</div>
                    <div className="text-[12px] text-[#8b9bab]">
                      Serve uploaded 404.html when a route is missing
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={draftCustom404}
                    onChange={(e) => setDraftCustom404(e.target.checked)}
                    className="w-5 h-5 accent-[#2ea6ff]"
                  />
                </label>

                <div>
                  <label className="block text-[13px] text-[#2ea6ff] mb-1.5">
                    Cache-Control Max-Age (seconds)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={31536000}
                    value={draftCacheMaxAge}
                    onChange={(e) => setDraftCacheMaxAge(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#17212b] border border-[#2b3947] text-white font-mono text-[14px] focus:border-[#2ea6ff] focus:outline-none"
                  />
                </div>
              </div>
            )}

            {activeDialog === 'custom_domain' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-[13px] text-[#2ea6ff] mb-1.5">
                    Custom Domain
                  </label>
                  <input
                    type="text"
                    placeholder="portfolio.example.com"
                    value={draftCustomDomain}
                    onChange={(e) => setDraftCustomDomain(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#17212b] border border-[#2b3947] text-white font-mono text-[14px] focus:border-[#2ea6ff] focus:outline-none"
                  />
                </div>
                <div className="p-3 rounded-xl bg-[#17212b] border border-[#2b3947] text-[12px] text-[#8b9bab] space-y-1">
                  <div className="font-medium text-[#cfd8e3]">DNS Configuration</div>
                  <div>
                    Point a <span className="font-mono text-white">CNAME</span> record for your
                    domain to your Site Father hosting origin and enable HTTPS proxy in Cloudflare.
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setActiveDialog(null)}
                className="px-4 h-10 rounded-xl text-[14px] font-medium text-[#8b9bab] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingDialog}
                className="px-5 h-10 rounded-xl bg-[#2ea6ff] hover:bg-[#3cb0ff] disabled:opacity-60 text-white text-[14px] font-semibold flex items-center gap-2 cursor-pointer"
              >
                {savingDialog && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Save</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      {activeDialog === 'delete_confirm' && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#212d3b] border border-[#2b3947] p-5 shadow-2xl">
            <h3 className="text-[17px] font-semibold text-white">Delete Website?</h3>
            <p className="mt-2 text-[14px] text-[#8b9bab] leading-relaxed">
              This will permanently delete{' '}
              <strong className="text-white">{website.display_name}</strong> and take{' '}
              <span className="font-mono text-[#cfd8e3]">/s/{website.slug}</span> offline. This
              action cannot be undone.
            </p>
            {dialogError && (
              <div className="mt-3 p-2.5 rounded-lg bg-[#ef5350]/15 text-[#ff8a80] text-[13px]">
                {dialogError}
              </div>
            )}
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={savingDialog}
                onClick={() => setActiveDialog(null)}
                className="px-4 h-10 rounded-xl text-[14px] font-medium text-[#cfd8e3] hover:bg-[#2b3947] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingDialog}
                onClick={() => void handleConfirmDelete()}
                className="px-4 h-10 rounded-xl bg-[#ef5350] hover:bg-[#e53935] disabled:opacity-60 text-white text-[14px] font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {savingDialog && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Delete Website</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface ActionRowProps {
  icon: React.ReactNode;
  label: string;
  detail?: string;
  danger?: boolean;
  onClick: () => void;
}

function ActionRow({ icon, label, detail, danger = false, onClick }: ActionRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center gap-3.5 px-4 py-3 min-h-[56px] text-left hover:bg-[#273545] active:bg-[#2b3b4c] transition-colors cursor-pointer"
    >
      <div className="shrink-0">{icon}</div>
      <div className="flex-1 min-w-0">
        <div className={`text-[15px] font-medium truncate ${danger ? 'text-[#ef5350]' : 'text-white'}`}>
          {label}
        </div>
        {detail && <div className="text-[12px] text-[#8b9bab] truncate mt-0.5">{detail}</div>}
      </div>
      <ChevronRight className="w-5 h-5 text-[#66788a] shrink-0" />
    </button>
  );
}
