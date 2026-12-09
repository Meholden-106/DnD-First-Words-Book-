import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CloudOff,
  Copy,
  Database,
  HardDrive,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { ConfirmModal } from '../components/StudioModals';
import { useStudio } from '../context/StudioContext';
import {
  cleanupUnusedGitHubImages,
  scanUnusedGitHubImages,
  UnusedGitHubImagesScanResult,
} from '../lib/githubApi';
import { formatBytes } from '../lib/imageUtils';
import { getStorageEstimate } from '../lib/storageDb';
import { ProjectStatus } from '../types/book';

const GITHUB_ENV_TEMPLATE = `DND="your_github_personal_access_token"`;

export function SettingsView() {
  const {
    state,
    saveState,
    githubConfigured,
    githubRepo,
    githubStatusDetail,
    retryGitHubSave,
    updateProject,
    updatePage,
    resetAllToDefaults,
  } = useStudio();
  const [storageInfo, setStorageInfo] = useState<{ usage: number; quota: number } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'project' | 'pages' | 'storage'>('project');
  const [scanningUnused, setScanningUnused] = useState(false);
  const [deletingUnused, setDeletingUnused] = useState(false);
  const [unusedScan, setUnusedScan] = useState<UnusedGitHubImagesScanResult | null>(null);
  const [cleanupNotice, setCleanupNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [confirmCleanupOpen, setConfirmCleanupOpen] = useState(false);

  useEffect(() => {
    getStorageEstimate().then(setStorageInfo);
  }, [state]);

  const sortedPages = useMemo(() => {
    if (!state) return [];
    return [...state.pages].sort((a, b) => a.pageNumber - b.pageNumber);
  }, [state]);

  if (!state) return null;

  const copySnippet = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleScanUnusedImages = async () => {
    setScanningUnused(true);
    setCleanupNotice(null);
    setUnusedScan(null);
    try {
      if (saveState === 'saving') {
        await retryGitHubSave();
      }
      const result = await scanUnusedGitHubImages();
      setUnusedScan(result);
    } catch (err) {
      setCleanupNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to scan unused GitHub images.',
      });
    } finally {
      setScanningUnused(false);
    }
  };

  const handleConfirmDeleteUnused = async () => {
    if (!unusedScan || unusedScan.unusedFiles.length === 0) {
      setConfirmCleanupOpen(false);
      return;
    }
    setDeletingUnused(true);
    setCleanupNotice(null);
    try {
      const result = await cleanupUnusedGitHubImages(
        unusedScan.unusedFiles.map((item) => item.path)
      );
      setConfirmCleanupOpen(false);
      setUnusedScan(null);
      if (result.failed.length > 0) {
        setCleanupNotice({
          type: 'error',
          text: `Deleted ${result.deletedCount} unused file(s), but ${result.failed.length} could not be removed (${result.failed[0].path}: ${result.failed[0].error}).`,
        });
      } else {
        setCleanupNotice({
          type: 'success',
          text: `Deleted ${result.deletedCount} unused image file${result.deletedCount === 1 ? '' : 's'} from GitHub.`,
        });
      }
    } catch (err) {
      setConfirmCleanupOpen(false);
      setCleanupNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to delete unused GitHub images.',
      });
    } finally {
      setDeletingUnused(false);
    }
  };

  const unusedTotalBytes = useMemo(
    () => (unusedScan ? unusedScan.unusedFiles.reduce((sum, item) => sum + item.size, 0) : 0),
    [unusedScan]
  );

  return (
    <div className="space-y-6">
      {/* Header & Section Tabs */}
      <section className="bg-white border border-[#E6E0D4] rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="font-editorial text-2xl font-semibold text-[#1B3B2B]">
              Studio Settings
            </h1>
            <p className="text-xs text-[#616763] mt-1">
              Manage book metadata, edit page themes, inspect local cache usage, or verify GitHub repository storage.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#EFEAE0] rounded-lg self-start">
            {(
              [
                { id: 'project', label: 'Project Details' },
                { id: 'pages', label: `Page Themes (${state.pages.length})` },
                { id: 'storage', label: 'GitHub & Local Cache' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-white text-[#1B3B2B] shadow-xs'
                    : 'text-[#616763] hover:text-[#1F2421]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {activeTab === 'project' && (
        <section className="bg-white border border-[#E6E0D4] rounded-xl p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 max-w-3xl">
            <div>
              <label className="block text-xs font-medium text-[#4F5551] mb-1.5">
                Book Title
              </label>
              <input
                type="text"
                value={state.project.title}
                onChange={(e) => updateProject({ title: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#4F5551] mb-1.5">
                Production Status
              </label>
              <select
                value={state.project.status}
                onChange={(e) => updateProject({ status: e.target.value as ProjectStatus })}
                className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
              >
                <option value="planning">Planning</option>
                <option value="in_production">In Production</option>
                <option value="review">Editorial Review</option>
                <option value="ready_for_layout">Ready for Layout</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-[#4F5551] mb-1.5">
                Project Subtitle / Description
              </label>
              <input
                type="text"
                value={state.project.subtitle}
                onChange={(e) => updateProject({ subtitle: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
              />
            </div>
          </div>

          <div className="pt-5 border-t border-[#ECE6DA] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[#1F2421]">Reset Studio to Default 28 Pages</p>
              <p className="text-xs text-[#616763] mt-0.5">
                Restores the original 28-page Fantasy First Words catalog and clears all locally stored artwork files.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setConfirmResetOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#9B2C2C] bg-[#FDF2F2] border border-[#F3C6C6] hover:bg-[#FBE4E4] rounded-lg whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Workspace
            </button>
          </div>
        </section>
      )}

      {activeTab === 'pages' && (
        <section className="bg-white border border-[#E6E0D4] rounded-xl p-6 space-y-4">
          <div>
            <h2 className="font-editorial text-lg font-semibold text-[#1F2421]">
              Edit Page Titles, Themes &amp; Descriptions
            </h2>
            <p className="text-xs text-[#616763] mt-0.5">
              Changes autosave immediately and update export folder names.
            </p>
          </div>

          <div className="divide-y divide-[#EFEAE0]">
            {sortedPages.map((page) => (
              <div
                key={page.id}
                className="py-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-start"
              >
                <div className="lg:col-span-1 pt-2 font-mono text-xs font-semibold text-[#A67C2E] tabular-nums">
                  P{String(page.pageNumber).padStart(2, '0')}
                </div>
                <div className="lg:col-span-3">
                  <label className="sr-only">Page Title</label>
                  <input
                    type="text"
                    value={page.title}
                    onChange={(e) => updatePage(page.id, { title: e.target.value })}
                    placeholder="Page title"
                    className="w-full px-2.5 py-1.5 text-xs font-medium bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div className="lg:col-span-3">
                  <label className="sr-only">Theme</label>
                  <input
                    type="text"
                    value={page.theme}
                    onChange={(e) => updatePage(page.id, { theme: e.target.value })}
                    placeholder="Theme"
                    className="w-full px-2.5 py-1.5 text-xs bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div className="lg:col-span-5">
                  <label className="sr-only">Description</label>
                  <input
                    type="text"
                    value={page.description}
                    onChange={(e) => updatePage(page.id, { description: e.target.value })}
                    placeholder="Spread description"
                    className="w-full px-2.5 py-1.5 text-xs bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {activeTab === 'storage' && (
        <div className="space-y-6">
          {/* Current Storage Status Banner */}
          <section className="bg-white border border-[#E6E0D4] rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div
                  className={`p-2.5 bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg shrink-0 ${
                    githubConfigured ? 'text-[#1B3B2B]' : 'text-[#9A6B16]'
                  }`}
                >
                  {githubConfigured ? (
                    <CheckCircle2 className="w-5 h-5" />
                  ) : (
                    <CloudOff className="w-5 h-5" />
                  )}
                </div>
                <div className="space-y-1">
                  <h2 className="font-editorial text-lg font-semibold text-[#1F2421]">
                    {githubConfigured
                      ? `Connected to GitHub (${githubRepo})`
                      : githubStatusDetail?.configured
                        ? `GitHub Repository Access Issue (${githubRepo})`
                        : 'GitHub Secret (DND) Not Configured on Server'}
                  </h2>
                  <p className="text-xs text-[#4F5551] leading-relaxed max-w-3xl">
                    {githubConfigured
                      ? 'Original artwork stays untouched in local IndexedDB cache for full-quality previews and ZIP exports. GitHub copies are resized (max 2000px long side, JPEG or transparent WebP, compressed under 1.8MB, up to 6MB server limit) and committed to images/<pageId>/<assetName>-<timestamp>.<ext> on branch main.'
                      : githubStatusDetail?.error ||
                        'Add DND as a server-side secret with Contents read/write permissions for Meholden-106/DnD-First-Words-Book-. Until resolved, original images and edits are safely saved locally in browser IndexedDB.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => retryGitHubSave()}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#1B3B2B] hover:bg-[#142D20] rounded-lg whitespace-nowrap shrink-0"
              >
                Sync Now
              </button>
            </div>

            {storageInfo && (
              <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-[#ECE6DA] text-xs text-[#4F5551]">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <HardDrive className="w-3.5 h-3.5 text-[#1B3B2B]" />
                  IndexedDB Local Cache Used:
                </span>
                <span className="font-mono tabular-nums font-semibold text-[#1B3B2B]">
                  {formatBytes(storageInfo.usage)}
                </span>
                <span className="text-[#8A8578]">/ {formatBytes(storageInfo.quota)} available</span>
              </div>
            )}
          </section>

          {/* Unused GitHub Images Cleanup */}
          <section className="bg-white border border-[#E6E0D4] rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="font-editorial text-lg font-semibold text-[#1F2421]">
                  Repository Image Cleanup
                </h2>
                <p className="text-xs text-[#4F5551] max-w-2xl leading-relaxed">
                  Scan <code className="font-mono">images/</code> in your repository for orphaned or duplicate files not referenced by any asset in{' '}
                  <code className="font-mono">studio-state.json</code>. Files are listed for review and deleted only after you confirm.
                </p>
              </div>
              <button
                type="button"
                disabled={!githubConfigured || scanningUnused || deletingUnused}
                onClick={handleScanUnusedImages}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1B3B2B] bg-[#FAF8F4] border border-[#DFD8CA] hover:bg-[#EFEAE0] disabled:opacity-50 disabled:cursor-not-allowed rounded-lg whitespace-nowrap shrink-0"
              >
                {scanningUnused ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                {scanningUnused ? 'Scanning images/...' : 'Clean up unused GitHub images'}
              </button>
            </div>

            {cleanupNotice && (
              <div
                className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                  cleanupNotice.type === 'success'
                    ? 'bg-[#EEF6F0] border-[#C8DFCE] text-[#1B3B2B]'
                    : 'bg-[#FDF2F2] border-[#F3C6C6] text-[#9B2C2C]'
                }`}
              >
                {cleanupNotice.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{cleanupNotice.text}</span>
              </div>
            )}

            {unusedScan && unusedScan.unusedFiles.length === 0 && (
              <div className="p-3.5 bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg text-xs text-[#3F4541]">
                No unused files found. All{' '}
                <span className="font-semibold text-[#1B3B2B]">
                  {unusedScan.totalImagesInRepo}
                </span>{' '}
                file{unusedScan.totalImagesInRepo === 1 ? '' : 's'} in{' '}
                <code className="font-mono">images/</code> are referenced by{' '}
                <code className="font-mono">studio-state.json</code>.
              </div>
            )}

            {unusedScan && unusedScan.unusedFiles.length > 0 && (
              <div className="border border-[#DFD8CA] rounded-lg overflow-hidden">
                <div className="px-4 py-3 bg-[#FAF8F4] border-b border-[#E6E0D4] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="text-xs text-[#1F2421]">
                    Found{' '}
                    <span className="font-semibold text-[#9B2C2C]">
                      {unusedScan.unusedFiles.length} unused file
                      {unusedScan.unusedFiles.length === 1 ? '' : 's'}
                    </span>{' '}
                    ({formatBytes(unusedTotalBytes)}) out of {unusedScan.totalImagesInRepo} in{' '}
                    <code className="font-mono">images/</code>.
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={deletingUnused}
                      onClick={() => setUnusedScan(null)}
                      className="px-3 py-1.5 text-xs font-medium text-[#4F5551] bg-white border border-[#DFD8CA] hover:bg-[#EFEAE0] rounded-lg"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={deletingUnused}
                      onClick={() => setConfirmCleanupOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#9B2C2C] hover:bg-[#7D2222] disabled:opacity-50 rounded-lg"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete {unusedScan.unusedFiles.length} Unused File
                      {unusedScan.unusedFiles.length === 1 ? '' : 's'}
                    </button>
                  </div>
                </div>
                <ul className="max-h-64 overflow-y-auto divide-y divide-[#EFEAE0] bg-white">
                  {unusedScan.unusedFiles.map((item) => (
                    <li
                      key={item.path}
                      className="px-4 py-2 flex items-center justify-between gap-4 text-xs"
                    >
                      <span className="font-mono text-[#1F2421] truncate">{item.path}</span>
                      <span className="font-mono text-[#616763] tabular-nums shrink-0">
                        {formatBytes(item.size)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* GitHub Setup Reference */}
          <section className="bg-white border border-[#E6E0D4] rounded-xl p-6 space-y-5">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#A67C2E]" />
              <h2 className="font-editorial text-lg font-semibold text-[#1F2421]">
                Server Environment Configuration
              </h2>
            </div>

            <ol className="list-decimal list-inside space-y-2 text-xs text-[#3F4541] leading-relaxed">
              <li>
                Create a GitHub Personal Access Token (fine-grained or classic). Under{' '}
                <strong>Repository access</strong>, select{' '}
                <code className="font-mono">Meholden-106/DnD-First-Words-Book-</code> and grant{' '}
                <strong>Contents: Read &amp; Write</strong> permission.
              </li>
              <li>
                Add <code className="font-mono">DND</code> (or <code className="font-mono">GITHUB_TOKEN</code>) in the server environment or AI Studio Secrets panel. It is read exclusively by the Express server and is never exposed to the browser.
              </li>
              <li>
                All uploads commit to <code className="font-mono">images/&lt;pageId&gt;/</code> and book plans/notes/approvals commit to <code className="font-mono">studio-state.json</code> on branch <code className="font-mono">main</code>.
              </li>
            </ol>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#1F2421] inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#1B3B2B]" />
                  Server Secret Variable (never prefix with VITE_)
                </p>
                <button
                  type="button"
                  onClick={() => copySnippet('env', GITHUB_ENV_TEMPLATE)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1B3B2B] hover:underline"
                >
                  {copiedKey === 'env' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedKey === 'env' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="p-3.5 bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg text-[11px] font-mono text-[#1F2421] overflow-x-auto">
                {GITHUB_ENV_TEMPLATE}
              </pre>
            </div>
          </section>
        </div>
      )}

      <ConfirmModal
        open={confirmResetOpen}
        title="Reset Studio Workspace"
        message="This will restore all 28 default pages and illustration checklists, and permanently delete all uploaded images and unassigned files stored in this browser. Export a ZIP first if you want to keep your artwork."
        confirmLabel="Reset Everything"
        destructive
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={async () => {
          await resetAllToDefaults();
          setConfirmResetOpen(false);
        }}
      />

      <ConfirmModal
        open={confirmCleanupOpen}
        title="Delete Unused GitHub Images"
        message={
          unusedScan
            ? `Permanently delete ${unusedScan.unusedFiles.length} unused file${unusedScan.unusedFiles.length === 1 ? '' : 's'} (${formatBytes(unusedTotalBytes)}) from images/ in ${githubRepo}? None of these paths are referenced by studio-state.json.`
            : ''
        }
        confirmLabel={
          deletingUnused
            ? 'Deleting...'
            : `Delete ${unusedScan?.unusedFiles.length ?? 0} File${unusedScan?.unusedFiles.length === 1 ? '' : 's'}`
        }
        destructive
        onCancel={() => {
          if (!deletingUnused) setConfirmCleanupOpen(false);
        }}
        onConfirm={handleConfirmDeleteUnused}
      />
    </div>
  );
}
