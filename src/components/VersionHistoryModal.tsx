import { useState } from 'react';
import { Download, History, Loader2, RotateCcw, X } from 'lucide-react';
import { downloadAuthenticatedFile, restoreWebsiteVersionRequest } from '../lib/api.ts';
import { triggerHaptic } from '../lib/telegram.ts';
import type { WebsiteDetail } from '../types.ts';

interface VersionHistoryModalProps {
  website: WebsiteDetail;
  onClose: () => void;
  onRestored: (updated: WebsiteDetail) => void;
}

export function VersionHistoryModal({ website, onClose, onRestored }: VersionHistoryModalProps) {
  const [restoringVer, setRestoringVer] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRestore = async (versionNumber: number) => {
    setRestoringVer(versionNumber);
    setError(null);
    try {
      const updated = await restoreWebsiteVersionRequest(website.id, versionNumber);
      triggerHaptic('success');
      onRestored(updated);
      onClose();
    } catch (err) {
      triggerHaptic('error');
      setError(err instanceof Error ? err.message : 'Failed to restore version.');
    } finally {
      setRestoringVer(null);
    }
  };

  const handleDownload = async (versionNumber: number) => {
    try {
      await downloadAuthenticatedFile(
        `/api/websites/${website.id}/versions/${versionNumber}/download`,
        `${website.slug}-v${versionNumber}.zip`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download version archive.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Version history"
    >
      <div className="w-full sm:max-w-lg max-h-[85vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[#212d3b] border border-[#2b3947] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#2b3947]">
          <div className="flex items-center gap-2.5">
            <History className="w-5 h-5 text-[#2ea6ff]" />
            <h3 className="text-[17px] font-semibold text-white">Version History</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close version history"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-[#8b9bab] hover:text-white hover:bg-[#2b3947] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="px-5 py-2.5 bg-[#ef5350]/15 text-[#ff8a80] text-[13px] border-b border-[#ef5350]/30">
            {error}
          </div>
        )}

        <div className="flex-1 overflow-y-auto divide-y divide-[#17212b]">
          {website.versions.length === 0 ? (
            <div className="p-6 text-center text-[14px] text-[#8b9bab]">
              No previous versions recorded yet.
            </div>
          ) : (
            website.versions.map((ver, idx) => (
              <div key={ver.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                <div className="min-w-0">
                  <div className="text-[14px] font-medium text-white tabular-nums">
                    Version {ver.version_number}
                    {idx === 0 && (
                      <span className="ml-2 text-[12px] font-normal text-[#4caf50]">Latest</span>
                    )}
                  </div>
                  <div className="text-[12px] text-[#8b9bab] font-mono tabular-nums">
                    {new Date(`${ver.created_at}Z`).toLocaleString()}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleDownload(ver.version_number)}
                    title="Download version ZIP"
                    className="h-9 px-3 rounded-lg bg-[#17212b] hover:bg-[#2b3947] text-[#cfd8e3] text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>ZIP</span>
                  </button>
                  <button
                    type="button"
                    disabled={restoringVer !== null}
                    onClick={() => void handleRestore(ver.version_number)}
                    className="h-9 px-3 rounded-lg bg-[#2ea6ff] hover:bg-[#3cb0ff] disabled:opacity-60 text-white text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    {restoringVer === ver.version_number ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="w-3.5 h-3.5" />
                    )}
                    <span>Restore</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
