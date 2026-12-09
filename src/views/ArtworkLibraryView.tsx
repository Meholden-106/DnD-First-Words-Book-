import {
  Check,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Maximize2,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { LightboxItem } from '../components/LightboxModal';
import { StatusLabel } from '../components/StatusLabel';
import { StoredImage } from '../components/StoredImage';
import { ConfirmModal } from '../components/StudioModals';
import { useStudio } from '../context/StudioContext';
import { formatBytes, formatExportFilename, triggerBlobDownload } from '../lib/imageUtils';
import { getImageFile } from '../lib/storageDb';
import { AssetStatus, BookPage, ImageOption, IllustrationAsset } from '../types/book';

interface ArtworkLibraryViewProps {
  onOpenPage: (pageId: string) => void;
  onOpenLightbox: (item: LightboxItem) => void;
  onNavigateUnassigned: () => void;
}

interface LibraryEntry {
  key: string;
  asset: IllustrationAsset;
  page: BookPage;
  option: ImageOption;
  optionIndex: number;
  totalOptions: number;
  isPrimary: boolean;
}

export function ArtworkLibraryView({
  onOpenPage,
  onOpenLightbox,
  onNavigateUnassigned,
}: ArtworkLibraryViewProps) {
  const { state, uploadFileToAsset, selectAssetOption, deleteAssetOption } = useStudio();
  const [searchQuery, setSearchQuery] = useState('');
  const [pageFilter, setPageFilter] = useState<string>('all');
  const [themeFilter, setThemeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'uploaded' | 'approved'>('all');
  const [viewMode, setViewMode] = useState<'primary' | 'all_options'>('primary');
  const [addOptionTargetId, setAddOptionTargetId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    assetId: string;
    optionId: string;
    label: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const pageMap = useMemo(() => {
    if (!state) return new Map<string, BookPage>();
    return new Map(state.pages.map((p) => [p.id, p]));
  }, [state]);

  const sortedPages = useMemo(() => {
    if (!state) return [];
    return [...state.pages].sort((a, b) => a.pageNumber - b.pageNumber);
  }, [state]);

  const uniqueThemes = useMemo(() => {
    const set = new Set<string>();
    sortedPages.forEach((p) => set.add(p.theme));
    return Array.from(set).sort();
  }, [sortedPages]);

  const libraryEntries = useMemo<LibraryEntry[]>(() => {
    if (!state) return [];
    const q = searchQuery.trim().toLowerCase();
    const entries: LibraryEntry[] = [];

    const sortedAssets = [...state.assets].sort((a, b) => {
      const pageA = pageMap.get(a.pageId)?.pageNumber ?? 0;
      const pageB = pageMap.get(b.pageId)?.pageNumber ?? 0;
      if (pageA !== pageB) return pageA - pageB;
      return a.order - b.order;
    });

    for (const asset of sortedAssets) {
      const page = pageMap.get(asset.pageId);
      if (!page) continue;
      const options = asset.options ?? [];
      if (options.length === 0) continue;

      const crossRefPages = (asset.crossReferencePageIds ?? [])
        .map((pid) => pageMap.get(pid))
        .filter((p): p is BookPage => Boolean(p));

      if (
        pageFilter !== 'all' &&
        page.id !== pageFilter &&
        !crossRefPages.some((p) => p.id === pageFilter)
      ) {
        continue;
      }
      if (
        themeFilter !== 'all' &&
        page.theme !== themeFilter &&
        !crossRefPages.some((p) => p.theme === themeFilter)
      ) {
        continue;
      }
      if (statusFilter !== 'all' && asset.status !== (statusFilter as AssetStatus)) continue;

      const crossRefSearchText = crossRefPages
        .map((p) => `${p.title} ${p.theme}`)
        .join(' ');

      if (viewMode === 'primary') {
        const primaryOpt =
          options.find((o) => o.optionId === asset.selectedOptionId) ??
          options.find((o) => o.fileId === asset.image?.fileId) ??
          options[0];
        if (!primaryOpt) continue;

        if (q) {
          const hay =
            `${asset.name} ${primaryOpt.fileName} ${page.title} ${page.theme} ${crossRefSearchText}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }

        const primaryIndex = Math.max(
          0,
          options.findIndex((o) => o.optionId === primaryOpt.optionId)
        );
        entries.push({
          key: `${asset.id}-${primaryOpt.optionId}`,
          asset,
          page,
          option: primaryOpt,
          optionIndex: primaryIndex,
          totalOptions: options.length,
          isPrimary: true,
        });
      } else {
        options.forEach((opt, idx) => {
          const isPrimary =
            opt.optionId === asset.selectedOptionId ||
            (!asset.selectedOptionId && opt.fileId === asset.image?.fileId);
          if (q) {
            const hay =
              `${asset.name} ${opt.fileName} ${page.title} ${page.theme} ${crossRefSearchText}`.toLowerCase();
            if (!hay.includes(q)) return;
          }
          entries.push({
            key: `${asset.id}-${opt.optionId}`,
            asset,
            page,
            option: opt,
            optionIndex: idx,
            totalOptions: options.length,
            isPrimary,
          });
        });
      }
    }

    return entries;
  }, [state, pageMap, pageFilter, themeFilter, statusFilter, searchQuery, viewMode]);

  if (!state) return null;

  const totalRequirementsWithArt = state.assets.filter((a) => Boolean(a.image)).length;
  const totalOptionFiles = state.assets.reduce((sum, a) => sum + (a.options?.length ?? 0), 0);

  const handleDownload = async (
    fileId: string,
    pageNumber: number,
    assetName: string,
    originalFileName: string,
    mimeType: string,
    optionIndex: number,
    isPrimary: boolean
  ) => {
    const blob = await getImageFile(fileId);
    if (!blob) return;
    const baseName = formatExportFilename(pageNumber, assetName, originalFileName, mimeType);
    let downloadName = baseName;
    if (!isPrimary) {
      const dot = baseName.lastIndexOf('.');
      const stem = dot >= 0 ? baseName.slice(0, dot) : baseName;
      const ext = dot >= 0 ? baseName.slice(dot) : '';
      downloadName = `${stem}_option${optionIndex + 1}${ext}`;
    }
    triggerBlobDownload(blob, downloadName);
  };

  return (
    <div className="space-y-6">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={async (e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0 && addOptionTargetId) {
            setUploadError(null);
            for (const file of files) {
              const res = await uploadFileToAsset(addOptionTargetId, file, {
                replaceMode: 'add_option',
              });
              if (res.status === 'error' && res.error) {
                setUploadError(res.error);
              }
            }
          }
          setAddOptionTargetId(null);
          e.target.value = '';
        }}
      />

      {uploadError && (
        <div className="px-4 py-2.5 bg-[#FDF2F2] border border-[#F3C6C6] rounded-xl flex items-center justify-between gap-3 text-xs text-[#9B2C2C]">
          <span>{uploadError}</span>
          <button
            type="button"
            onClick={() => setUploadError(null)}
            className="font-semibold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Header */}
      <section className="bg-white border border-[#E6E0D4] rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="font-editorial text-2xl font-semibold text-[#1B3B2B]">
              Artwork Library
            </h1>
            <p className="text-xs text-[#616763] mt-1">
              {totalOptionFiles} total uploaded files across {totalRequirementsWithArt} illustration requirements.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 self-start md:self-auto">
            <div className="flex items-center gap-1 p-1 bg-[#EFEAE0] rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('primary')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'primary'
                    ? 'bg-white text-[#1B3B2B] shadow-xs'
                    : 'text-[#616763] hover:text-[#1F2421]'
                }`}
              >
                Primary Selections
              </button>
              <button
                type="button"
                onClick={() => setViewMode('all_options')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'all_options'
                    ? 'bg-white text-[#1B3B2B] shadow-xs'
                    : 'text-[#616763] hover:text-[#1F2421]'
                }`}
              >
                All Options ({totalOptionFiles})
              </button>
            </div>

            <button
              type="button"
              onClick={onNavigateUnassigned}
              className="px-3.5 py-2 text-xs font-medium text-[#1F2421] bg-[#FAF8F4] border border-[#DFD8CA] hover:border-[#B58938] rounded-lg whitespace-nowrap"
            >
              Unassigned Uploads ({state.unassigned.length})
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-[#ECE6DA]">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#616763] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search artwork or filename..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
            />
          </div>

          <select
            value={pageFilter}
            onChange={(e) => setPageFilter(e.target.value)}
            aria-label="Filter by page"
            className="px-3 py-2 text-xs bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
          >
            <option value="all">All Pages ({sortedPages.length})</option>
            {sortedPages.map((p) => (
              <option key={p.id} value={p.id}>
                Page {String(p.pageNumber).padStart(2, '0')} · {p.title}
              </option>
            ))}
          </select>

          <select
            value={themeFilter}
            onChange={(e) => setThemeFilter(e.target.value)}
            aria-label="Filter by theme"
            className="px-3 py-2 text-xs bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
          >
            <option value="all">All Themes</option>
            {uniqueThemes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-[#EFEAE0] rounded-lg">
            {(['all', 'uploaded', 'approved'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`flex-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === status
                    ? 'bg-white text-[#1B3B2B] shadow-xs'
                    : 'text-[#616763] hover:text-[#1F2421]'
                }`}
              >
                {status === 'all' ? 'All' : status === 'uploaded' ? 'Uploaded' : 'Approved'}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Grid */}
      {libraryEntries.length === 0 ? (
        <div className="bg-white border border-[#E6E0D4] rounded-xl p-12 text-center space-y-2.5">
          <ImageIcon className="w-8 h-8 text-[#8A8578] mx-auto" />
          <p className="text-sm font-semibold text-[#1F2421]">
            {totalOptionFiles === 0
              ? 'No artwork uploaded yet'
              : 'No uploaded artwork matches your filters'}
          </p>
          <p className="text-xs text-[#616763] max-w-md mx-auto">
            {totalOptionFiles === 0
              ? 'Open any book page to upload illustrations directly to its checklist, or stage files in Unassigned Uploads.'
              : 'Try adjusting your search query or page filter.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {libraryEntries.map(({ key, asset, page, option, optionIndex, totalOptions, isPrimary }) => {
            const exportName = formatExportFilename(
              page.pageNumber,
              asset.name,
              option.fileName,
              option.mimeType
            );
            return (
              <article
                key={key}
                className="bg-white border border-[#E6E0D4] rounded-xl overflow-hidden flex flex-col"
              >
                <div
                  onClick={() =>
                    onOpenLightbox({
                      title:
                        totalOptions > 1
                          ? `${asset.name} (${isPrimary ? 'Primary' : `Option ${optionIndex + 1}`})`
                          : asset.name,
                      subtitle: `Page ${String(page.pageNumber).padStart(2, '0')} · ${page.title} (${page.theme})`,
                      image: option,
                      exportName,
                      onNavigateToPage: () => onOpenPage(page.id),
                    })
                  }
                  className="group relative aspect-square bg-[#F3EFE6] border-b border-[#ECE6DA] cursor-pointer overflow-hidden"
                >
                  <StoredImage
                    fileId={option.fileId}
                    alt={asset.name}
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                  />
                  <div className="absolute inset-0 bg-[#141715]/0 group-hover:bg-[#141715]/30 transition-colors flex items-center justify-center">
                    <span className="opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[#141715]/80 rounded-md">
                      <Maximize2 className="w-3 h-3" /> Full Size
                    </span>
                  </div>
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs text-[#616763]">
                      <span className="font-mono font-medium text-[#A67C2E] tabular-nums">
                        Page {String(page.pageNumber).padStart(2, '0')}
                      </span>
                      <StatusLabel status={asset.status} />
                    </div>
                    <h3 className="font-semibold text-sm text-[#1F2421] truncate">
                      {asset.name}
                    </h3>
                    <p className="text-xs text-[#616763] truncate">
                      {page.title}
                      {totalOptions > 1 && (
                        <>
                          {' '}
                          · {isPrimary ? `Primary (${totalOptions} options)` : `Option ${optionIndex + 1} of ${totalOptions}`}
                        </>
                      )}
                    </p>
                    {(asset.crossReferencePageIds ?? []).length > 0 && (
                      <p className="text-[11px] text-[#4F5551] truncate">
                        Cross-ref:{' '}
                        {(asset.crossReferencePageIds ?? [])
                          .map((pid) => {
                            const refP = pageMap.get(pid);
                            return refP ? `P${String(refP.pageNumber).padStart(2, '0')}` : null;
                          })
                          .filter(Boolean)
                          .join(', ')}
                      </p>
                    )}
                    <p className="text-[11px] font-mono text-[#8A8578] tabular-nums">
                      {formatBytes(option.fileSize)} · Uploaded{' '}
                      {new Date(option.uploadedAt).toLocaleDateString()}
                    </p>
                  </div>

                  <div className="pt-2.5 border-t border-[#F0ECE2] flex items-center gap-1.5">
                    {!isPrimary ? (
                      <button
                        type="button"
                        onClick={() => selectAssetOption(asset.id, option.optionId)}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#1B3B2B] hover:bg-[#142D20] rounded-lg transition-colors whitespace-nowrap"
                      >
                        <Check className="w-3 h-3" />
                        Set Primary
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenPage(page.id)}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1F2421] bg-[#FAF8F4] border border-[#DFD8CA] hover:border-[#B58938] rounded-lg transition-colors whitespace-nowrap"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Open Page
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setAddOptionTargetId(asset.id);
                        fileInputRef.current?.click();
                      }}
                      title="Add another option"
                      aria-label={`Add option for ${asset.name}`}
                      className="p-1.5 text-[#3F4541] bg-[#FAF8F4] border border-[#DFD8CA] hover:border-[#B58938] rounded-lg"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleDownload(
                          option.fileId,
                          page.pageNumber,
                          asset.name,
                          option.fileName,
                          option.mimeType,
                          optionIndex,
                          isPrimary
                        )
                      }
                      title="Download original"
                      aria-label={`Download ${asset.name}`}
                      className="p-1.5 text-[#1B3B2B] bg-[#FAF8F4] border border-[#DFD8CA] hover:border-[#1B3B2B] rounded-lg"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteTarget({
                          assetId: asset.id,
                          optionId: option.optionId,
                          label: `${asset.name} (${option.fileName})`,
                        })
                      }
                      title="Delete this image option"
                      aria-label={`Delete image for ${asset.name}`}
                      className="p-1.5 text-[#9B2C2C] bg-[#FAF8F4] border border-[#DFD8CA] hover:border-[#9B2C2C] rounded-lg"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Remove Image Option"
        message={
          deleteTarget
            ? `Delete "${deleteTarget.label}"? If other options exist for this illustration, the next option will become primary; the checklist item itself will remain on its page.`
            : ''
        }
        confirmLabel="Delete Image"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (deleteTarget) {
            await deleteAssetOption(deleteTarget.assetId, deleteTarget.optionId);
            setDeleteTarget(null);
          }
        }}
      />
    </div>
  );
}
