import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FolderArchive,
  ImagePlus,
  Images,
  Link2,
  Maximize2,
  Plus,
  RefreshCw,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { LightboxItem } from '../components/LightboxModal';
import { ASSET_STATUS_LABELS, StatusLabel } from '../components/StatusLabel';
import { StoredImage } from '../components/StoredImage';
import { ConfirmModal } from '../components/StudioModals';
import { useStudio } from '../context/StudioContext';
import { buildExportManifest, downloadExportZip } from '../lib/exportEngine';
import {
  formatBytes,
  formatExportFilename,
  isValidImageFile,
  slugifyPageFolder,
  triggerBlobDownload,
} from '../lib/imageUtils';
import { getImageFile } from '../lib/storageDb';
import { AssetStatus, BookPage, ImageOption, IllustrationAsset } from '../types/book';

const CREATE_NEW_TARGET = '__create_new__';

interface PageDetailViewProps {
  pageId: string;
  onBack: () => void;
  onSelectPage: (pageId: string) => void;
  onOpenLightbox: (item: LightboxItem) => void;
}

interface QueuedBatchFile {
  id: string;
  file: File;
  previewUrl: string;
  targetAssetId: string;
  newItemName: string;
  crossRefPageIds: string[];
  alsoAddOnCrossRefPages: boolean;
  showCrossRefs: boolean;
  replaceMode: 'add_option' | 'archive' | 'discard';
  status: 'queued' | 'uploading' | 'done' | 'error';
  error?: string;
}

function cleanFileStem(fileName: string): string {
  const raw = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  if (!raw) return '';
  return raw.replace(/\b\w/g, (c) => c.toUpperCase());
}

function guessAssetMatch(fileName: string, assets: IllustrationAsset[]): string {
  const stem = fileName.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!stem) return '';
  const exact = assets.find((a) => a.name.toLowerCase() === stem);
  if (exact) return exact.id;
  const partial = assets.find((a) => {
    const clean = a.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    return stem.includes(clean) || clean.includes(stem);
  });
  return partial?.id ?? '';
}

export function PageDetailView({
  pageId,
  onBack,
  onSelectPage,
  onOpenLightbox,
}: PageDetailViewProps) {
  const {
    state,
    addAsset,
    renameAsset,
    deleteAsset,
    updateAsset,
    toggleAssetCompleted,
    uploadFileToAsset,
    uploadMultipleFilesToAsset,
    createAssetWithFileOnPage,
    selectAssetOption,
    deleteAssetOption,
    deleteAssetImage,
    updatePage,
  } = useStudio();

  const [statusFilter, setStatusFilter] = useState<'all' | AssetStatus>('all');
  const [newItemName, setNewItemName] = useState('');
  const [editingPageHeader, setEditingPageHeader] = useState(false);
  const [pageTitleDraft, setPageTitleDraft] = useState('');
  const [pageThemeDraft, setPageThemeDraft] = useState('');
  const [pageDescDraft, setPageDescDraft] = useState('');
  const [exportingPage, setExportingPage] = useState(false);

  const [batchFiles, setBatchFiles] = useState<QueuedBatchFile[]>([]);
  const [batchDropActive, setBatchDropActive] = useState(false);
  const batchInputRef = useRef<HTMLInputElement | null>(null);

  const [assetToDelete, setAssetToDelete] = useState<IllustrationAsset | null>(null);

  const sortedPages = useMemo(() => {
    if (!state) return [];
    return [...state.pages].sort((a, b) => a.pageNumber - b.pageNumber);
  }, [state]);

  const pageIndex = sortedPages.findIndex((p) => p.id === pageId);
  const page = pageIndex >= 0 ? sortedPages[pageIndex] : undefined;
  const prevPage = pageIndex > 0 ? sortedPages[pageIndex - 1] : undefined;
  const nextPage = pageIndex >= 0 && pageIndex < sortedPages.length - 1 ? sortedPages[pageIndex + 1] : undefined;

  const pageAssets = useMemo(() => {
    if (!state || !page) return [];
    return state.assets
      .filter((a) => a.pageId === page.id)
      .sort((a, b) => a.order - b.order);
  }, [state, page]);

  const filteredAssets = useMemo(() => {
    if (statusFilter === 'all') return pageAssets;
    return pageAssets.filter((a) => a.status === statusFilter);
  }, [pageAssets, statusFilter]);

  const incomingCrossRefs = useMemo(() => {
    if (!state || !page) return [];
    const pageMap = new Map(state.pages.map((p) => [p.id, p]));
    return state.assets
      .filter(
        (a) =>
          a.pageId !== page.id &&
          Array.isArray(a.crossReferencePageIds) &&
          a.crossReferencePageIds.includes(page.id)
      )
      .map((asset) => ({
        asset,
        originPage: pageMap.get(asset.pageId),
      }))
      .filter((entry): entry is { asset: IllustrationAsset; originPage: BookPage } =>
        Boolean(entry.originPage)
      );
  }, [state, page]);

  if (!state || !page) {
    return (
      <div className="bg-white border border-[#E6E0D4] rounded-xl p-10 text-center space-y-3">
        <p className="text-sm font-medium text-[#1F2421]">Page not found</p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2 text-xs font-semibold text-white bg-[#1B3B2B] rounded-lg"
        >
          Back to Book Pages
        </button>
      </div>
    );
  }

  const uploadedCount = pageAssets.filter((a) => Boolean(a.image)).length;
  const approvedCount = pageAssets.filter((a) => a.status === 'approved').length;
  const completionPct = pageAssets.length > 0 ? Math.round((approvedCount / pageAssets.length) * 100) : 0;

  const handleStartEditHeader = () => {
    setPageTitleDraft(page.title);
    setPageThemeDraft(page.theme);
    setPageDescDraft(page.description);
    setEditingPageHeader(true);
  };

  const handleSaveHeader = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pageTitleDraft.trim()) return;
    updatePage(page.id, {
      title: pageTitleDraft.trim(),
      theme: pageThemeDraft.trim() || page.theme,
      description: pageDescDraft.trim(),
    });
    setEditingPageHeader(false);
  };

  const handleAddAsset = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemName.trim()) return;
    addAsset(page.id, newItemName.trim());
    setNewItemName('');
  };

  const handleExportPageZip = async () => {
    if (uploadedCount === 0) return;
    setExportingPage(true);
    try {
      const manifest = buildExportManifest(state.project.title, state.pages, state.assets, {
        type: 'page',
        pageId: page.id,
      });
      await downloadExportZip(
        state.project.title,
        manifest,
        slugifyPageFolder(page.pageNumber, page.title)
      );
    } finally {
      setExportingPage(false);
    }
  };

  const queueBatchFiles = (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    const queued: QueuedBatchFile[] = incoming.map((file) => {
      const valid = isValidImageFile(file);
      const matched = valid ? guessAssetMatch(file.name, pageAssets) : '';
      return {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: valid ? URL.createObjectURL(file) : '',
        targetAssetId: matched,
        newItemName: cleanFileStem(file.name),
        crossRefPageIds: [],
        alsoAddOnCrossRefPages: false,
        showCrossRefs: false,
        replaceMode: 'add_option',
        status: valid ? 'queued' : 'error',
        error: valid ? undefined : 'Unsupported format (use PNG, JPG, JPEG, or WEBP)',
      };
    });
    setBatchFiles((prev) => [...prev, ...queued]);
  };

  const handleRemoveBatchFile = (id: string) => {
    setBatchFiles((prev) => {
      const item = prev.find((f) => f.id === id);
      if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
      return prev.filter((f) => f.id !== id);
    });
  };

  const handleProcessBatch = async () => {
    for (const item of batchFiles) {
      if (item.status === 'done' || item.status === 'error') continue;
      if (!item.targetAssetId) continue;
      if (item.targetAssetId === CREATE_NEW_TARGET && !item.newItemName.trim()) continue;

      setBatchFiles((prev) =>
        prev.map((f) => (f.id === item.id ? { ...f, status: 'uploading', error: undefined } : f))
      );

      try {
        const res =
          item.targetAssetId === CREATE_NEW_TARGET
            ? await createAssetWithFileOnPage({
                pageId: page.id,
                name: item.newItemName.trim(),
                file: item.file,
                crossReferencePageIds: item.crossRefPageIds,
                alsoAddOnCrossRefPages: item.alsoAddOnCrossRefPages,
              })
            : await uploadFileToAsset(item.targetAssetId, item.file, {
                replaceMode: item.replaceMode,
                skipDuplicateCheck: true,
              });

        if (res.status === 'uploaded') {
          setBatchFiles((prev) =>
            prev.map((f) => (f.id === item.id ? { ...f, status: 'done' } : f))
          );
        } else {
          setBatchFiles((prev) =>
            prev.map((f) =>
              f.id === item.id
                ? { ...f, status: 'error', error: res.error || 'Upload failed' }
                : f
            )
          );
        }
      } catch (err) {
        setBatchFiles((prev) =>
          prev.map((f) =>
            f.id === item.id
              ? {
                  ...f,
                  status: 'error',
                  error: err instanceof Error ? err.message : 'Upload failed',
                }
              : f
          )
        );
      }
    }
  };

  const clearCompletedBatch = () => {
    setBatchFiles((prev) => {
      prev.forEach((f) => {
        if (f.status === 'done' && f.previewUrl) URL.revokeObjectURL(f.previewUrl);
      });
      return prev.filter((f) => f.status !== 'done');
    });
  };

  const readyBatchCount = batchFiles.filter(
    (f) =>
      f.status === 'queued' &&
      Boolean(f.targetAssetId) &&
      (f.targetAssetId !== CREATE_NEW_TARGET || Boolean(f.newItemName.trim()))
  ).length;

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Page Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4F5551] hover:text-[#1B3B2B] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to All Book Pages
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!prevPage}
            onClick={() => prevPage && onSelectPage(prevPage.id)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-[#DFD8CA] rounded-lg text-[#3F4541] hover:border-[#B58938] disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {prevPage ? `Page ${String(prevPage.pageNumber).padStart(2, '0')}` : 'Previous'}
          </button>
          <button
            type="button"
            disabled={!nextPage}
            onClick={() => nextPage && onSelectPage(nextPage.id)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-[#DFD8CA] rounded-lg text-[#3F4541] hover:border-[#B58938] disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            {nextPage ? `Page ${String(nextPage.pageNumber).padStart(2, '0')}` : 'Next'}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Page Header & Page Notes */}
      <section className="bg-white border border-[#E6E0D4] rounded-xl p-6 space-y-5">
        {editingPageHeader ? (
          <form onSubmit={handleSaveHeader} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#4F5551] mb-1">
                  Page Title
                </label>
                <input
                  type="text"
                  value={pageTitleDraft}
                  onChange={(e) => setPageTitleDraft(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#4F5551] mb-1">
                  Theme Category
                </label>
                <input
                  type="text"
                  value={pageThemeDraft}
                  onChange={(e) => setPageThemeDraft(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4F5551] mb-1">
                Spread Description
              </label>
              <input
                type="text"
                value={pageDescDraft}
                onChange={(e) => setPageDescDraft(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-[#1B3B2B] rounded-lg hover:bg-[#142D20]"
              >
                Save Page Details
              </button>
              <button
                type="button"
                onClick={() => setEditingPageHeader(false)}
                className="px-4 py-2 text-xs font-medium text-[#4F5551] hover:bg-[#F3EFE6] rounded-lg"
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#616763]">
                <span className="font-mono font-semibold text-[#A67C2E] tabular-nums">
                  Page {String(page.pageNumber).padStart(2, '0')}
                </span>
                <span aria-hidden="true">·</span>
                <span>{page.theme}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {uploadedCount}/{pageAssets.length} uploaded
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-[#1B3B2B] font-medium">
                  {approvedCount}/{pageAssets.length} approved ({completionPct}%)
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <h1 className="font-editorial text-2xl font-semibold text-[#1B3B2B]">
                  {page.title}
                </h1>
                <button
                  type="button"
                  onClick={handleStartEditHeader}
                  aria-label="Edit page title and theme"
                  className="p-1.5 text-[#616763] hover:text-[#1B3B2B] hover:bg-[#F3EFE6] rounded-lg transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              </div>
              {page.description && (
                <p className="text-sm text-[#4F5551] max-w-2xl">{page.description}</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => batchInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1F2421] bg-[#FAF8F4] border border-[#DFD8CA] hover:border-[#B58938] rounded-lg transition-colors whitespace-nowrap"
              >
                <UploadCloud className="w-3.5 h-3.5 text-[#A67C2E]" />
                Bulk Upload Images
              </button>
              <button
                type="button"
                disabled={uploadedCount === 0 || exportingPage}
                onClick={handleExportPageZip}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1B3B2B] hover:bg-[#142D20] disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap"
              >
                <FolderArchive className="w-3.5 h-3.5" />
                {exportingPage ? 'Packaging...' : `Export Page ZIP (${uploadedCount})`}
              </button>
            </div>
          </div>
        )}

        {/* Progress bar & Page Notes */}
        <div className="pt-4 border-t border-[#ECE6DA] grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 space-y-2">
            <div className="flex items-center justify-between text-xs text-[#616763]">
              <span>Spread Completion</span>
              <span className="font-mono tabular-nums text-[#1B3B2B] font-semibold">
                {completionPct}%
              </span>
            </div>
            <div className="h-2 w-full bg-[#EFEAE0] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#1B3B2B] transition-all duration-200"
                style={{ width: `${completionPct}%` }}
              />
            </div>
          </div>

          <div className="lg:col-span-7">
            <label className="block text-xs font-medium text-[#4F5551] mb-1">
              Page Production Notes
            </label>
            <textarea
              rows={2}
              value={page.notes}
              onChange={(e) => updatePage(page.id, { notes: e.target.value })}
              placeholder="Layout ideas, palette notes, character continuity, or spread composition reminders..."
              className="w-full px-3 py-2 text-xs bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B] resize-y"
            />
          </div>
        </div>
      </section>

      {/* Bulk Multi-File Upload & Assignment Area */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setBatchDropActive(true);
        }}
        onDragLeave={() => setBatchDropActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setBatchDropActive(false);
          if (e.dataTransfer.files.length > 0) {
            queueBatchFiles(e.dataTransfer.files);
          }
        }}
        className={`border border-dashed rounded-xl p-4 transition-colors ${
          batchDropActive
            ? 'border-[#1B3B2B] bg-[#1B3B2B]/5'
            : 'border-[#D5CCB9] bg-[#FAF8F4]'
        }`}
      >
        <input
          ref={batchInputRef}
          type="file"
          multiple
          accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              queueBatchFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />

        {batchFiles.length === 0 ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <UploadCloud className="w-5 h-5 text-[#A67C2E] shrink-0" />
              <div>
                <p className="text-xs font-semibold text-[#1F2421]">
                  Drag &amp; drop multiple finished illustrations here to batch-assign them to checklist items
                </p>
                <p className="text-xs text-[#616763]">
                  Originals stay untouched in local cache; GitHub copies resize up to 2000px and compress under 1.8MB.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => batchInputRef.current?.click()}
              className="px-3 py-1.5 text-xs font-medium text-[#1B3B2B] bg-white border border-[#DFD8CA] hover:border-[#B58938] rounded-lg whitespace-nowrap shrink-0"
            >
              Browse Files
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#1B3B2B]">
                Batch Upload Queue ({batchFiles.length} {batchFiles.length === 1 ? 'file' : 'files'})
              </p>
              <div className="flex items-center gap-2">
                {batchFiles.some((f) => f.status === 'done') && (
                  <button
                    type="button"
                    onClick={clearCompletedBatch}
                    className="px-2.5 py-1 text-xs text-[#616763] hover:text-[#1F2421]"
                  >
                    Clear Completed
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => batchInputRef.current?.click()}
                  className="px-2.5 py-1 text-xs font-medium bg-white border border-[#DFD8CA] rounded-lg hover:border-[#B58938]"
                >
                  Add More
                </button>
                <button
                  type="button"
                  disabled={readyBatchCount === 0}
                  onClick={handleProcessBatch}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-[#1B3B2B] hover:bg-[#142D20] disabled:opacity-40 rounded-lg"
                >
                  Upload &amp; Assign ({readyBatchCount})
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {batchFiles.map((item) => (
                <div
                  key={item.id}
                  className="bg-white border border-[#E6E0D4] rounded-lg p-2.5 flex items-center gap-3"
                >
                  {item.previewUrl ? (
                    <img
                      src={item.previewUrl}
                      alt={item.file.name}
                      className="w-12 h-12 rounded-md object-cover bg-[#F3EFE6] shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-md bg-[#FDF2F2] flex items-center justify-center shrink-0 text-[#9B2C2C] text-xs font-mono">
                      ERR
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-[#1F2421] truncate">
                        {item.file.name}
                      </p>
                      <span className="text-[11px] font-mono text-[#616763] shrink-0">
                        {formatBytes(item.file.size)}
                      </span>
                    </div>

                    {item.status === 'error' ? (
                      <p className="text-[11px] text-[#9B2C2C]">{item.error}</p>
                    ) : item.status === 'done' ? (
                      <p className="text-[11px] text-[#1B3B2B] font-medium inline-flex items-center gap-1">
                        <Check className="w-3 h-3" /> Assigned &amp; saved
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        <select
                          value={item.targetAssetId}
                          onChange={(e) =>
                            setBatchFiles((prev) =>
                              prev.map((f) =>
                                f.id === item.id ? { ...f, targetAssetId: e.target.value } : f
                              )
                            )
                          }
                          className="w-full px-2 py-1 text-xs bg-[#FAF8F4] border border-[#DFD8CA] rounded-md focus:outline-none focus:border-[#1B3B2B]"
                        >
                          <option value="">Select checklist illustration...</option>
                          <option value={CREATE_NEW_TARGET}>
                            + Create new illustration on this page...
                          </option>
                          {pageAssets.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}{' '}
                              {a.options.length > 0
                                ? `(${a.options.length} ${a.options.length === 1 ? 'image' : 'options'})`
                                : ''}
                            </option>
                          ))}
                        </select>

                        {item.targetAssetId === CREATE_NEW_TARGET && (
                          <div className="space-y-1.5 p-2 bg-[#FAF8F4] border border-[#DFD8CA] rounded-md">
                            <input
                              type="text"
                              value={item.newItemName}
                              onChange={(e) =>
                                setBatchFiles((prev) =>
                                  prev.map((f) =>
                                    f.id === item.id ? { ...f, newItemName: e.target.value } : f
                                  )
                                )
                              }
                              placeholder="New illustration name (e.g., Kobold)"
                              className="w-full px-2 py-1 text-xs bg-white border border-[#DFD8CA] rounded-md focus:outline-none focus:border-[#1B3B2B]"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setBatchFiles((prev) =>
                                  prev.map((f) =>
                                    f.id === item.id ? { ...f, showCrossRefs: !f.showCrossRefs } : f
                                  )
                                )
                              }
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4F5551] hover:text-[#1B3B2B]"
                            >
                              <Link2 className="w-3 h-3 text-[#A67C2E]" />
                              {item.crossRefPageIds.length > 0
                                ? `Cross-referenced (${item.crossRefPageIds.length})`
                                : 'Cross-reference other pages (optional)'}
                            </button>
                            {item.showCrossRefs && (
                              <div className="space-y-1.5 pt-1 border-t border-[#E6E0D4]">
                                <div className="max-h-28 overflow-y-auto space-y-0.5">
                                  {sortedPages
                                    .filter((p) => p.id !== page.id)
                                    .map((p) => {
                                      const checked = item.crossRefPageIds.includes(p.id);
                                      return (
                                        <label
                                          key={p.id}
                                          className="flex items-center gap-1.5 text-[11px] text-[#1F2421] cursor-pointer"
                                        >
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() =>
                                              setBatchFiles((prev) =>
                                                prev.map((f) => {
                                                  if (f.id !== item.id) return f;
                                                  const next = checked
                                                    ? f.crossRefPageIds.filter((id) => id !== p.id)
                                                    : [...f.crossRefPageIds, p.id];
                                                  return { ...f, crossRefPageIds: next };
                                                })
                                              )
                                            }
                                            className="w-3 h-3 rounded-sm accent-[#1B3B2B]"
                                          />
                                          <span className="font-mono text-[#A67C2E]">
                                            P{String(p.pageNumber).padStart(2, '0')}
                                          </span>
                                          <span className="truncate">{p.title}</span>
                                        </label>
                                      );
                                    })}
                                </div>
                                {item.crossRefPageIds.length > 0 && (
                                  <label className="flex items-center gap-1.5 text-[11px] text-[#4F5551] cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={item.alsoAddOnCrossRefPages}
                                      onChange={(e) =>
                                        setBatchFiles((prev) =>
                                          prev.map((f) =>
                                            f.id === item.id
                                              ? { ...f, alsoAddOnCrossRefPages: e.target.checked }
                                              : f
                                          )
                                        )
                                      }
                                      className="w-3 h-3 rounded-sm accent-[#1B3B2B]"
                                    />
                                    <span>Also add checklist item to checked pages</span>
                                  </label>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {item.targetAssetId &&
                          item.targetAssetId !== CREATE_NEW_TARGET &&
                          pageAssets.find((a) => a.id === item.targetAssetId)?.image && (
                            <select
                              value={item.replaceMode}
                              onChange={(e) =>
                                setBatchFiles((prev) =>
                                  prev.map((f) =>
                                    f.id === item.id
                                      ? {
                                          ...f,
                                          replaceMode: e.target.value as
                                            | 'add_option'
                                            | 'archive'
                                            | 'discard',
                                        }
                                      : f
                                  )
                                )
                              }
                              className="w-full px-2 py-1 text-[11px] text-[#4F5551] bg-white border border-[#E6E0D4] rounded-md focus:outline-none focus:border-[#1B3B2B]"
                            >
                              <option value="add_option">Add as additional option</option>
                              <option value="archive">Set as primary (keep existing as option)</option>
                              <option value="discard">Replace primary &amp; discard existing</option>
                            </select>
                          )}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRemoveBatchFile(item.id)}
                    aria-label="Remove from queue"
                    className="p-1 text-[#616763] hover:text-[#9B2C2C]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Checklist Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EFEAE0] rounded-lg">
          {(
            [
              { id: 'all', label: `All (${pageAssets.length})` },
              {
                id: 'not_started',
                label: `Not started (${pageAssets.filter((a) => a.status === 'not_started').length})`,
              },
              {
                id: 'in_progress',
                label: `In progress (${pageAssets.filter((a) => a.status === 'in_progress').length})`,
              },
              {
                id: 'uploaded',
                label: `Uploaded (${pageAssets.filter((a) => a.status === 'uploaded').length})`,
              },
              {
                id: 'approved',
                label: `Approved (${pageAssets.filter((a) => a.status === 'approved').length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-white text-[#1B3B2B] shadow-xs'
                  : 'text-[#616763] hover:text-[#1F2421]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleAddAsset} className="flex items-center gap-2">
          <input
            type="text"
            value={newItemName}
            onChange={(e) => setNewItemName(e.target.value)}
            placeholder="New illustration name..."
            className="px-3 py-1.5 text-xs bg-white border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B] w-48 sm:w-56"
          />
          <button
            type="submit"
            disabled={!newItemName.trim()}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#1B3B2B] hover:bg-[#142D20] disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Item
          </button>
        </form>
      </div>

      {/* Illustration Checklist Cards */}
      {filteredAssets.length === 0 ? (
        <div className="bg-white border border-[#E6E0D4] rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-medium text-[#1F2421]">
            No illustrations match this filter
          </p>
          <p className="text-xs text-[#616763]">
            Switch to All or add a new illustration item above.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {filteredAssets.map((asset) => (
            <IllustrationCard
              key={asset.id}
              asset={asset}
              pageNumber={page.pageNumber}
              pageTitle={page.title}
              allPages={sortedPages}
              onToggleComplete={() => toggleAssetCompleted(asset.id)}
              onStatusChange={(status) => updateAsset(asset.id, { status })}
              onRename={(name) => renameAsset(asset.id, name)}
              onNotesChange={(notes) => updateAsset(asset.id, { notes })}
              onPromptChange={(prompt) => updateAsset(asset.id, { prompt })}
              onCrossRefsChange={(crossReferencePageIds) =>
                updateAsset(asset.id, { crossReferencePageIds })
              }
              onNavigatePage={onSelectPage}
              onUploadSingleFile={(file, onProgress, mode) =>
                uploadFileToAsset(asset.id, file, {
                  replaceMode: mode,
                  onProgress,
                })
              }
              onUploadMultipleFiles={(files, onProgress) =>
                uploadMultipleFilesToAsset(asset.id, files, onProgress)
              }
              onSelectOption={(optionId) => selectAssetOption(asset.id, optionId)}
              onDeleteOption={(optionId) => deleteAssetOption(asset.id, optionId)}
              onDeleteImage={() => deleteAssetImage(asset.id)}
              onDeleteItem={() => setAssetToDelete(asset)}
              onOpenLightbox={onOpenLightbox}
            />
          ))}
        </div>
      )}

      {/* Incoming Cross-References from Other Pages */}
      {incomingCrossRefs.length > 0 && (
        <section className="bg-white border border-[#E6E0D4] rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Link2 className="w-4 h-4 text-[#A67C2E]" />
              <h2 className="font-editorial text-base font-semibold text-[#1B3B2B]">
                Cross-Referenced Here from Other Pages
              </h2>
            </div>
            <span className="text-xs font-mono text-[#616763] tabular-nums">
              {incomingCrossRefs.length} {incomingCrossRefs.length === 1 ? 'item' : 'items'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {incomingCrossRefs.map(({ asset, originPage }) => (
              <div
                key={asset.id}
                className="flex items-center gap-3 p-2.5 bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg"
              >
                <div className="w-12 h-12 rounded-md overflow-hidden bg-[#F3EFE6] border border-[#E6E0D4] shrink-0">
                  {asset.image ? (
                    <StoredImage
                      fileId={asset.image.fileId}
                      alt={asset.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-[#8A8578] text-[10px]">
                      No art
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[#1F2421] truncate">{asset.name}</p>
                  <p className="text-[11px] text-[#616763] truncate">
                    From Page {String(originPage.pageNumber).padStart(2, '0')} · {originPage.title}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectPage(originPage.id)}
                  title={`Open Page ${originPage.pageNumber}`}
                  className="p-1.5 text-[#1B3B2B] hover:bg-white border border-transparent hover:border-[#DFD8CA] rounded-md shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <ConfirmModal
        open={Boolean(assetToDelete)}
        title="Delete Illustration Item"
        message={
          assetToDelete
            ? `Remove "${assetToDelete.name}" from Page ${String(page.pageNumber).padStart(2, '0')}? Any unshared image files for this item will also be permanently deleted.`
            : ''
        }
        confirmLabel="Delete Item"
        destructive
        onCancel={() => setAssetToDelete(null)}
        onConfirm={async () => {
          if (assetToDelete) {
            await deleteAsset(assetToDelete.id);
            setAssetToDelete(null);
          }
        }}
      />
    </div>
  );
}

interface IllustrationCardProps {
  asset: IllustrationAsset;
  pageNumber: number;
  pageTitle: string;
  allPages: BookPage[];
  onToggleComplete: () => void;
  onStatusChange: (status: AssetStatus) => void;
  onRename: (name: string) => void;
  onNotesChange: (notes: string) => void;
  onPromptChange: (prompt: string) => void;
  onCrossRefsChange: (pageIds: string[]) => void;
  onNavigatePage: (pageId: string) => void;
  onUploadSingleFile: (
    file: File,
    onProgress: (pct: number) => void,
    mode?: 'add_option' | 'archive' | 'discard'
  ) => Promise<{ status: string; error?: string }>;
  onUploadMultipleFiles: (
    files: File[],
    onProgress: (pct: number) => void
  ) => Promise<{ added: number; errors: string[] }>;
  onSelectOption: (optionId: string) => void;
  onDeleteOption: (optionId: string) => Promise<void>;
  onDeleteImage: () => Promise<void>;
  onDeleteItem: () => void;
  onOpenLightbox: (item: LightboxItem) => void;
}

function IllustrationCard({
  asset,
  pageNumber,
  pageTitle,
  allPages,
  onToggleComplete,
  onStatusChange,
  onRename,
  onNotesChange,
  onPromptChange,
  onCrossRefsChange,
  onNavigatePage,
  onUploadSingleFile,
  onUploadMultipleFiles,
  onSelectOption,
  onDeleteOption,
  onDeleteImage,
  onDeleteItem,
  onOpenLightbox,
}: IllustrationCardProps) {
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(asset.name);
  const [dragOver, setDragOver] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [lastFailedFiles, setLastFailedFiles] = useState<File[]>([]);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const addOptionInputRef = useRef<HTMLInputElement | null>(null);

  const options: ImageOption[] = asset.options ?? [];

  const handleFilesSelected = async (
    fileList: File[],
    intent: 'auto' | 'add_option' | 'replace' = 'auto'
  ) => {
    if (fileList.length === 0) return;
    setUploadError(null);
    setLastFailedFiles([]);
    setUploadProgress(5);

    try {
      if (fileList.length === 1) {
        const mode = intent === 'add_option' ? 'add_option' : undefined;
        const res = await onUploadSingleFile(
          fileList[0],
          (pct) => setUploadProgress(pct),
          mode
        );
        if (res.status === 'error') {
          setUploadError(res.error || 'Upload failed.');
          setLastFailedFiles(fileList);
        }
      } else {
        const res = await onUploadMultipleFiles(fileList, (pct) => setUploadProgress(pct));
        if (res.errors.length > 0) {
          setUploadError(res.errors.join(' '));
        }
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
      setLastFailedFiles(fileList);
    } finally {
      setUploadProgress(null);
    }
  };

  const handleDownloadOption = async (opt: ImageOption, optIndex: number, isPrimary: boolean) => {
    const blob = await getImageFile(opt.fileId, opt.githubPath);
    if (!blob) {
      setUploadError('Original image file could not be read from storage.');
      return;
    }
    const baseExport = formatExportFilename(
      pageNumber,
      asset.name,
      opt.fileName,
      opt.mimeType
    );
    let downloadName = baseExport;
    if (!isPrimary) {
      const dot = baseExport.lastIndexOf('.');
      const stem = dot >= 0 ? baseExport.slice(0, dot) : baseExport;
      const ext = dot >= 0 ? baseExport.slice(dot) : '';
      downloadName = `${stem}_option${optIndex + 1}${ext}`;
    }
    triggerBlobDownload(blob, downloadName);
  };

  const handleDownloadPrimary = async () => {
    if (!asset.image) return;
    const primaryOpt =
      options.find((o) => o.optionId === asset.selectedOptionId) ??
      options.find((o) => o.fileId === asset.image!.fileId) ?? {
        ...asset.image,
        optionId: asset.image.fileId,
        addedAt: asset.image.uploadedAt,
      };
    await handleDownloadOption(primaryOpt, 0, true);
  };

  const handleSaveName = () => {
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== asset.name) {
      onRename(trimmed);
    } else {
      setNameDraft(asset.name);
    }
    setEditingName(false);
  };

  const handleCopyPrompt = async () => {
    if (!asset.prompt.trim()) return;
    try {
      await navigator.clipboard.writeText(asset.prompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1500);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  return (
    <div className="bg-white border border-[#E6E0D4] rounded-xl p-4 sm:p-5 flex flex-col gap-4">
      {/* Card Header: Checkbox, Name, Status, Delete */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <input
            type="checkbox"
            checked={asset.completed}
            onChange={onToggleComplete}
            aria-label={`Mark ${asset.name} completed`}
            className="mt-1 w-4 h-4 rounded-sm accent-[#1B3B2B] cursor-pointer shrink-0"
          />

          <div className="min-w-0 flex-1">
            {editingName ? (
              <input
                type="text"
                autoFocus
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={handleSaveName}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveName();
                  if (e.key === 'Escape') {
                    setNameDraft(asset.name);
                    setEditingName(false);
                  }
                }}
                className="w-full px-2 py-0.5 text-sm font-semibold text-[#1F2421] bg-[#FAF8F4] border border-[#1B3B2B] rounded-md focus:outline-none"
              />
            ) : (
              <div className="flex items-center gap-1.5 group">
                <h3
                  onClick={() => {
                    setNameDraft(asset.name);
                    setEditingName(true);
                  }}
                  title="Click to rename"
                  className={`text-base font-semibold leading-snug cursor-text truncate ${
                    asset.completed ? 'text-[#1B3B2B]' : 'text-[#1F2421]'
                  }`}
                >
                  {asset.name}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(asset.name);
                    setEditingName(true);
                  }}
                  aria-label={`Rename ${asset.name}`}
                  className="opacity-0 group-hover:opacity-100 p-1 text-[#8A8578] hover:text-[#1B3B2B] transition-opacity"
                >
                  <Edit3 className="w-3 h-3" />
                </button>
              </div>
            )}

            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#616763]">
              <StatusLabel status={asset.status} />
              {options.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[#4F5551] font-mono text-[11px] tabular-nums">
                    <Images className="w-3 h-3 text-[#A67C2E]" />
                    {options.length} {options.length === 1 ? 'option' : 'options'}
                  </span>
                </>
              )}
              {asset.image && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[11px]">
                    {asset.image.width > 0 ? `${asset.image.width}×${asset.image.height}` : ''}{' '}
                    {formatBytes(asset.image.fileSize)}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <select
            value={asset.status}
            onChange={(e) => onStatusChange(e.target.value as AssetStatus)}
            aria-label={`Status for ${asset.name}`}
            className="px-2.5 py-1 text-xs font-medium bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg text-[#1F2421] focus:outline-none focus:border-[#1B3B2B] cursor-pointer"
          >
            {Object.entries(ASSET_STATUS_LABELS).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onDeleteItem}
            aria-label={`Delete ${asset.name}`}
            title="Remove checklist item"
            className="p-1.5 text-[#8A8578] hover:text-[#9B2C2C] hover:bg-[#FDF2F2] rounded-lg transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Hidden File Inputs */}
      <input
        ref={replaceInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0) {
            handleFilesSelected(files, 'replace');
            e.target.value = '';
          }
        }}
      />
      <input
        ref={addOptionInputRef}
        type="file"
        multiple
        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0) {
            handleFilesSelected(files, 'add_option');
            e.target.value = '';
          }
        }}
      />

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
        {/* Left: Primary Preview or Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const files = e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
            if (files.length > 0) {
              handleFilesSelected(files, asset.image ? 'add_option' : 'auto');
            }
          }}
          className="sm:col-span-5"
        >
          {asset.image ? (
            <div className="space-y-2">
              <div
                onClick={() =>
                  asset.image &&
                  onOpenLightbox({
                    title: asset.name,
                    subtitle: `Page ${String(pageNumber).padStart(2, '0')} · ${pageTitle} · Primary Selection`,
                    image: asset.image,
                    exportName: formatExportFilename(
                      pageNumber,
                      asset.name,
                      asset.image.fileName,
                      asset.image.mimeType
                    ),
                  })
                }
                className={`group relative aspect-square rounded-lg overflow-hidden bg-[#F3EFE6] border cursor-pointer ${
                  dragOver ? 'border-[#1B3B2B] ring-2 ring-[#1B3B2B]/25' : 'border-[#E6E0D4]'
                }`}
              >
                <StoredImage
                  fileId={asset.image.fileId}
                  alt={asset.name}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-[#141715]/0 group-hover:bg-[#141715]/30 transition-colors flex items-center justify-center">
                  <span className="opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[#141715]/80 rounded-md">
                    <Maximize2 className="w-3 h-3" /> Preview
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => addOptionInputRef.current?.click()}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium text-[#1B3B2B] bg-[#FAF8F4] border border-[#DFD8CA] hover:border-[#1B3B2B] rounded-lg transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  Add Option
                </button>
                <button
                  type="button"
                  onClick={() => replaceInputRef.current?.click()}
                  title="Replace primary artwork"
                  aria-label={`Replace ${asset.name}`}
                  className="p-1.5 text-[#3F4541] bg-[#FAF8F4] border border-[#DFD8CA] hover:border-[#B58938] rounded-lg transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPrimary}
                  title="Download primary original image"
                  aria-label={`Download ${asset.name}`}
                  className="p-1.5 text-[#1B3B2B] bg-[#FAF8F4] border border-[#DFD8CA] hover:border-[#1B3B2B] rounded-lg transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onDeleteImage}
                  title="Remove primary image"
                  aria-label={`Remove image for ${asset.name}`}
                  className="p-1.5 text-[#9B2C2C] bg-[#FAF8F4] border border-[#DFD8CA] hover:border-[#9B2C2C] rounded-lg transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => addOptionInputRef.current?.click()}
              className={`w-full aspect-square rounded-lg border border-dashed flex flex-col items-center justify-center gap-2 p-4 text-center transition-colors ${
                dragOver
                  ? 'border-[#1B3B2B] bg-[#1B3B2B]/5 text-[#1B3B2B]'
                  : 'border-[#D5CCB9] bg-[#FAF8F4] text-[#616763] hover:border-[#B58938] hover:text-[#1F2421]'
              }`}
            >
              <ImagePlus className="w-6 h-6 text-[#A67C2E]" />
              <div className="space-y-0.5">
                <p className="text-xs font-semibold">Drop 1 or more images</p>
                <p className="text-[11px] text-[#8A8578]">PNG, JPG, WEBP</p>
              </div>
            </button>
          )}

          {uploadProgress !== null && (
            <div className="mt-2 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[#4F5551]">
                <span>Saving original...</span>
                <span className="font-mono tabular-nums">{uploadProgress}%</span>
              </div>
              <div className="h-1.5 bg-[#EFEAE0] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#1B3B2B] transition-all duration-150"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {uploadError && (
            <div className="mt-2 p-2.5 bg-[#FDF2F2] border border-[#F3C6C6] rounded-lg space-y-1.5">
              <p className="text-[11px] text-[#9B2C2C] leading-snug">{uploadError}</p>
              {lastFailedFiles.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleFilesSelected(lastFailedFiles, 'add_option')}
                  className="text-[11px] font-semibold text-[#9B2C2C] underline"
                >
                  Retry upload
                </button>
              )}
            </div>
          )}
        </div>

        {/* Right: Notes & AI Image Prompt */}
        <div className="sm:col-span-7 space-y-3">
          <div>
            <label className="block text-[11px] font-medium text-[#616763] mb-1">
              Notes
            </label>
            <textarea
              rows={2}
              value={asset.notes}
              onChange={(e) => onNotesChange(e.target.value)}
              placeholder="Art direction, scale, pose, or revision notes..."
              className="w-full px-2.5 py-1.5 text-xs bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#1B3B2B] resize-y"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-medium text-[#616763]">
                AI Generation Prompt
              </label>
              {asset.prompt.trim() && (
                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1B3B2B] hover:underline"
                >
                  {copiedPrompt ? (
                    <>
                      <Check className="w-3 h-3" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" /> Copy
                    </>
                  )}
                </button>
              )}
            </div>
            <textarea
              rows={3}
              value={asset.prompt}
              onChange={(e) => onPromptChange(e.target.value)}
              placeholder="Store the prompt used to generate or brief this illustration..."
              className="w-full px-2.5 py-1.5 text-xs bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#1B3B2B] resize-y"
            />
          </div>

          {/* Optional Cross-Reference Pages */}
          <div className="pt-1 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#616763]">
                <Link2 className="w-3 h-3 text-[#A67C2E]" />
                Cross-references
              </span>
              <select
                value=""
                onChange={(e) => {
                  const targetPid = e.target.value;
                  if (!targetPid) return;
                  const existing = asset.crossReferencePageIds ?? [];
                  if (!existing.includes(targetPid)) {
                    onCrossRefsChange([...existing, targetPid]);
                  }
                }}
                aria-label={`Add cross-reference page for ${asset.name}`}
                className="px-2 py-0.5 text-[11px] text-[#3F4541] bg-[#FAF8F4] border border-[#E6E0D4] rounded-md focus:outline-none focus:border-[#1B3B2B]"
              >
                <option value="">+ Link page...</option>
                {allPages
                  .filter(
                    (p) =>
                      p.id !== asset.pageId &&
                      !(asset.crossReferencePageIds ?? []).includes(p.id)
                  )
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      P{String(p.pageNumber).padStart(2, '0')} · {p.title}
                    </option>
                  ))}
              </select>
            </div>

            {(asset.crossReferencePageIds ?? []).length > 0 && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#4F5551]">
                {(asset.crossReferencePageIds ?? []).map((refPid, idx) => {
                  const refPage = allPages.find((p) => p.id === refPid);
                  if (!refPage) return null;
                  return (
                    <React.Fragment key={refPid}>
                      {idx > 0 && (
                        <span aria-hidden="true" className="text-[#C7BFA9]">
                          ·
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onNavigatePage(refPage.id)}
                          className="text-[#1B3B2B] hover:underline font-medium"
                        >
                          P{String(refPage.pageNumber).padStart(2, '0')} {refPage.title}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onCrossRefsChange(
                              (asset.crossReferencePageIds ?? []).filter((id) => id !== refPid)
                            )
                          }
                          aria-label={`Remove link to Page ${refPage.pageNumber}`}
                          className="text-[#8A8578] hover:text-[#9B2C2C]"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    </React.Fragment>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Multi-Option Gallery Strip */}
      {options.length > 0 && (
        <div className="pt-3 border-t border-[#F0ECE2] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#4F5551]">
              Uploaded Options ({options.length})
            </span>
            <span className="text-[11px] text-[#616763]">
              Click any option to make it the primary book selection
            </span>
          </div>

          <div className="flex flex-wrap items-start gap-2.5">
            {options.map((opt, idx) => {
              const isPrimary =
                opt.optionId === asset.selectedOptionId ||
                (!asset.selectedOptionId && opt.fileId === asset.image?.fileId);

              return (
                <div
                  key={opt.optionId}
                  className={`w-22 rounded-lg border p-1.5 flex flex-col gap-1.5 transition-colors ${
                    isPrimary
                      ? 'border-[#1B3B2B] bg-[#F3EFE6]'
                      : 'border-[#E6E0D4] bg-[#FAF8F4] hover:border-[#B58938]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectOption(opt.optionId)}
                    title={isPrimary ? 'Currently selected primary image' : 'Set as primary selection'}
                    className="relative aspect-square w-full rounded-sm overflow-hidden bg-white cursor-pointer"
                  >
                    <StoredImage
                      fileId={opt.fileId}
                      alt={`${asset.name} option ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </button>

                  <div className="flex items-center justify-between gap-1 px-0.5">
                    <span
                      className={`text-[10px] font-mono truncate ${
                        isPrimary ? 'font-semibold text-[#1B3B2B]' : 'text-[#616763]'
                      }`}
                    >
                      {isPrimary ? 'Primary' : `Opt ${idx + 1}`}
                    </span>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenLightbox({
                            title: `${asset.name} (Option ${idx + 1})`,
                            subtitle: `Page ${String(pageNumber).padStart(2, '0')} · ${pageTitle}${isPrimary ? ' · Primary' : ''}`,
                            image: opt,
                            exportName: opt.fileName,
                          })
                        }
                        title="Preview full size"
                        aria-label={`Preview ${asset.name} option ${idx + 1}`}
                        className="p-0.5 text-[#616763] hover:text-[#1B3B2B]"
                      >
                        <Maximize2 className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadOption(opt, idx, isPrimary)}
                        title="Download this option"
                        aria-label={`Download ${asset.name} option ${idx + 1}`}
                        className="p-0.5 text-[#616763] hover:text-[#1B3B2B]"
                      >
                        <Download className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteOption(opt.optionId)}
                        title="Delete this option"
                        aria-label={`Delete ${asset.name} option ${idx + 1}`}
                        className="p-0.5 text-[#616763] hover:text-[#9B2C2C]"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => addOptionInputRef.current?.click()}
              title="Add another option"
              className="w-22 h-[106px] rounded-lg border border-dashed border-[#D5CCB9] bg-[#FAF8F4] hover:border-[#B58938] text-[#616763] hover:text-[#1B3B2B] flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors"
            >
              <Plus className="w-4 h-4 text-[#A67C2E]" />
              <span>Add</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
