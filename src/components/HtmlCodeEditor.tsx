import { useEffect, useRef, useState } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView, lineNumbers, highlightActiveLine, keymap } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { html } from '@codemirror/lang-html';
import { searchKeymap, openSearchPanel } from '@codemirror/search';
import { oneDark } from '@codemirror/theme-one-dark';
import {
  ArrowLeft,
  Download,
  ExternalLink,
  Loader2,
  Save,
  Search,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import {
  downloadAuthenticatedFile,
  getWebsiteSourceRequest,
  saveWebsiteSourceRequest,
} from '../lib/api.ts';
import { openExternalUrl, triggerHaptic } from '../lib/telegram.ts';
import type { WebsiteDetail } from '../types.ts';

interface HtmlCodeEditorProps {
  website: WebsiteDetail;
  onClose: () => void;
  onSaved: (updated: WebsiteDetail) => void;
}

export function HtmlCodeEditor({ website, onClose, onSaved }: HtmlCodeEditorProps) {
  const editorHostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);

  const [currentFile, setCurrentFile] = useState('index.html');
  const [editableFiles, setEditableFiles] = useState<string[]>(['index.html']);
  const [content, setContent] = useState('');
  const [savedContent, setSavedContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  const isDirty = content !== savedContent;

  const loadFile = async (filePath: string) => {
    setLoading(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await getWebsiteSourceRequest(website.id, filePath);
      setCurrentFile(res.filePath);
      setEditableFiles(res.editableFiles.length > 0 ? res.editableFiles : ['index.html']);
      setContent(res.content);
      setSavedContent(res.content);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load HTML source.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadFile('index.html');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [website.id]);

  // Mount / re-mount CodeMirror whenever a file finishes loading
  useEffect(() => {
    if (loading || !editorHostRef.current) return;

    if (viewRef.current) {
      viewRef.current.destroy();
      viewRef.current = null;
    }

    const startState = EditorState.create({
      doc: savedContent,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        history(),
        html(),
        oneDark,
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        EditorView.theme({
          '&': {
            height: '100%',
            fontSize: '13px',
            backgroundColor: '#131c26',
          },
          '.cm-scroller': {
            fontFamily: '"JetBrains Mono", ui-monospace, monospace',
            overflow: 'auto',
          },
          '.cm-gutters': {
            backgroundColor: '#17212b',
            color: '#5f7285',
            borderRight: '1px solid #2b3947',
          },
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            setContent(update.state.doc.toString());
            setStatusMessage(null);
          }
        }),
      ],
    });

    const view = new EditorView({
      state: startState,
      parent: editorHostRef.current,
    });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [loading, currentFile, savedContent]);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setStatusMessage(null);
    try {
      const latestText = viewRef.current ? viewRef.current.state.doc.toString() : content;
      const updated = await saveWebsiteSourceRequest(website.id, currentFile, latestText);
      setContent(latestText);
      setSavedContent(latestText);
      setStatusMessage('Saved & published live.');
      triggerHaptic('success');
      onSaved(updated);
    } catch (err) {
      triggerHaptic('error');
      setError(err instanceof Error ? err.message : 'Failed to save HTML.');
    } finally {
      setSaving(false);
    }
  };

  const handleBack = () => {
    if (isDirty) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose();
  };

  const handleFindReplace = () => {
    if (viewRef.current) {
      openSearchPanel(viewRef.current);
      viewRef.current.focus();
    }
  };

  const handleDownload = async () => {
    try {
      await downloadAuthenticatedFile(
        `/api/websites/${website.id}/download-source?file=${encodeURIComponent(currentFile)}`,
        `${website.slug}-${currentFile}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#17212b]">
      {/* Top Toolbar */}
      <header className="flex items-center justify-between gap-2 px-3 h-14 bg-[#1d2834] border-b border-[#2b3947] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={handleBack}
            aria-label="Close HTML editor"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[#8b9bab] hover:text-white hover:bg-[#273545] cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="text-[15px] font-semibold text-white truncate">
              {website.display_name}
            </div>
            <div className="text-[12px] text-[#8b9bab] font-mono truncate">
              {currentFile}
              {isDirty ? ' · Unsaved changes' : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleFindReplace}
            title="Find & Replace"
            className="h-9 px-2.5 rounded-lg bg-[#232e3c] hover:bg-[#2b3947] text-[#cfd8e3] text-[13px] flex items-center gap-1.5 cursor-pointer"
          >
            <Search className="w-4 h-4" />
            <span className="hidden sm:inline">Find</span>
          </button>

          <button
            type="button"
            onClick={() => void handleDownload()}
            title="Download source file"
            className="h-9 px-2.5 rounded-lg bg-[#232e3c] hover:bg-[#2b3947] text-[#cfd8e3] text-[13px] flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span className="hidden sm:inline">Download</span>
          </button>

          <button
            type="button"
            onClick={() => openExternalUrl(website.preview_url || website.hosting_url)}
            title="Preview live published site"
            className="h-9 px-2.5 rounded-lg bg-[#232e3c] hover:bg-[#2b3947] text-[#cfd8e3] text-[13px] flex items-center gap-1.5 cursor-pointer"
          >
            <ExternalLink className="w-4 h-4" />
            <span className="hidden sm:inline">Preview</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving || loading}
            className="h-9 px-3.5 rounded-lg bg-[#2ea6ff] hover:bg-[#3cb0ff] disabled:opacity-60 text-white text-[13px] font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>Save</span>
          </button>
        </div>
      </header>

      {/* File Selector Bar (when multiple editable files exist from a ZIP) */}
      {editableFiles.length > 1 && (
        <div className="flex items-center gap-1.5 px-3 py-2 bg-[#17212b] border-b border-[#2b3947] overflow-x-auto shrink-0">
          {editableFiles.map((file) => (
            <button
              key={file}
              type="button"
              onClick={() => {
                if (file === currentFile) return;
                if (isDirty && !window.confirm('Discard unsaved edits before switching files?')) {
                  return;
                }
                void loadFile(file);
              }}
              className={`px-3 py-1.5 rounded-lg text-[12px] font-mono whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                file === currentFile
                  ? 'bg-[#2ea6ff] text-white font-medium'
                  : 'bg-[#212d3b] text-[#8b9bab] hover:text-white'
              }`}
            >
              {file}
            </button>
          ))}
        </div>
      )}

      {/* Status / Error Bar */}
      {(error || statusMessage) && (
        <div
          className={`px-4 py-2 text-[13px] flex items-center gap-2 shrink-0 ${
            error
              ? 'bg-[#ef5350]/15 text-[#ff8a80] border-b border-[#ef5350]/30'
              : 'bg-[#4caf50]/15 text-[#81c784] border-b border-[#4caf50]/30'
          }`}
        >
          {error ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{error || statusMessage}</span>
        </div>
      )}

      {/* CodeMirror Surface */}
      <div className="flex-1 min-h-0 relative">
        {loading ? (
          <div className="flex items-center justify-center h-full text-[#8b9bab] gap-2 text-[14px]">
            <Loader2 className="w-5 h-5 animate-spin text-[#2ea6ff]" />
            <span>Loading source file...</span>
          </div>
        ) : (
          <div ref={editorHostRef} className="w-full h-full" />
        )}
      </div>

      {/* Unsaved Changes Confirmation Dialog */}
      {confirmDiscardOpen && (
        <div className="fixed inset-0 z-60 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#212d3b] border border-[#2b3947] p-5 shadow-2xl">
            <h3 className="text-[17px] font-semibold text-white">Unsaved changes</h3>
            <p className="mt-2 text-[14px] text-[#8b9bab]">
              You have unsaved edits in <span className="font-mono text-white">{currentFile}</span>.
              Discard changes and exit the editor?
            </p>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDiscardOpen(false)}
                className="px-4 py-2 rounded-xl text-[14px] font-medium text-[#cfd8e3] hover:bg-[#2b3947] cursor-pointer"
              >
                Keep editing
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-[14px] font-medium bg-[#ef5350] text-white hover:bg-[#e53935] cursor-pointer"
              >
                Discard
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
