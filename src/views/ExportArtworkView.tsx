import {
  CheckCircle2,
  Download,
  FileImage,
  Folder,
  FolderArchive,
  PackageCheck,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { useStudio } from '../context/StudioContext';
import {
  buildExportManifest,
  downloadExportZip,
  ExportScope,
} from '../lib/exportEngine';
import {
  formatBytes,
  formatExportFilename,
  slugifyPageFolder,
  triggerBlobDownload,
} from '../lib/imageUtils';
import { getImageFile } from '../lib/storageDb';

type ExportMode = 'all' | 'approved' | 'page' | 'theme' | 'single';

export function ExportArtworkView() {
  const { state } = useStudio();
  const [mode, setMode] = useState<ExportMode>('all');
  const [selectedPageId, setSelectedPageId] = useState<string>('page-01');
  const [selectedTheme, setSelectedTheme] = useState<string>('');
  const [selectedSingleAssetId, setSelectedSingleAssetId] = useState<string>('');
  const [includeAllOptions, setIncludeAllOptions] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<{ processed: number; total: number } | null>(null);
  const [resultMsg, setResultMsg] = useState<string | null>(null);

  const sortedPages = useMemo(() => {
    if (!state) return [];
    return [...state.pages].sort((a, b) => a.pageNumber - b.pageNumber);
  }, [state]);

  const uniqueThemes = useMemo(() => {
    const set = new Set<string>();
    sortedPages.forEach((p) => set.add(p.theme));
    return Array.from(set).sort();
  }, [sortedPages]);

  const uploadedAssets = useMemo(() => {
    if (!state) return [];
    const pageMap = new Map(state.pages.map((p) => [p.id, p]));
    return state.assets
      .filter((a) => Boolean(a.image))
      .map((a) => ({ asset: a, page: pageMap.get(a.pageId)! }))
      .filter((entry) => Boolean(entry.page))
      .sort((a, b) => {
        if (a.page.pageNumber !== b.page.pageNumber) {
          return a.page.pageNumber - b.page.pageNumber;
        }
        return a.asset.order - b.asset.order;
      });
  }, [state]);

  const effectivePageId = useMemo(() => {
    if (sortedPages.some((p) => p.id === selectedPageId)) return selectedPageId;
    return sortedPages[0]?.id ?? '';
  }, [sortedPages, selectedPageId]);

  const effectiveTheme = useMemo(() => {
    if (uniqueThemes.includes(selectedTheme)) return selectedTheme;
    return uniqueThemes[0] ?? '';
  }, [uniqueThemes, selectedTheme]);

  const effectiveSingleId = useMemo(() => {
    if (uploadedAssets.some((u) => u.asset.id === selectedSingleAssetId)) {
      return selectedSingleAssetId;
    }
    return uploadedAssets[0]?.asset.id ?? '';
  }, [uploadedAssets, selectedSingleAssetId]);

  const manifest = useMemo(() => {
    if (!state || mode === 'single') return [];
    let scope: ExportScope;
    if (mode === 'approved') scope = { type: 'approved' };
    else if (mode === 'page') scope = { type: 'page', pageId: effectivePageId };
    else if (mode === 'theme') scope = { type: 'theme', theme: effectiveTheme };
    else scope = { type: 'all' };

    return buildExportManifest(
      state.project.title,
      state.pages,
      state.assets,
      scope,
      includeAllOptions
    );
  }, [state, mode, effectivePageId, effectiveTheme, includeAllOptions]);

  const groupedFolders = useMemo(() => {
    const map = new Map<string, typeof manifest>();
    for (const item of manifest) {
      const existing = map.get(item.folderPath) ?? [];
      existing.push(item);
      map.set(item.folderPath, existing);
    }
    return Array.from(map.entries());
  }, [manifest]);

  if (!state) return null;

  const totalBytes = manifest.reduce((sum, item) => sum + item.fileSize, 0);

  const handleDownloadSingle = async () => {
    const match = uploadedAssets.find((u) => u.asset.id === effectiveSingleId);
    if (!match || !match.asset.image) return;
    const blob = await getImageFile(match.asset.image.fileId, match.asset.image.githubPath);
    if (!blob) return;
    const filename = formatExportFilename(
      match.page.pageNumber,
      match.asset.name,
      match.asset.image.fileName,
      match.asset.image.mimeType
    );
    triggerBlobDownload(blob, filename);
    setResultMsg(`Downloaded ${filename} (${formatBytes(match.asset.image.fileSize)}).`);
  };

  const handleDownloadZip = async () => {
    if (manifest.length === 0) return;
    setExporting(true);
    setResultMsg(null);
    setProgress({ processed: 0, total: manifest.length });

    try {
      let zipSuffix = 'All-Artwork';
      if (mode === 'approved') zipSuffix = 'Approved-Artwork';
      else if (mode === 'page') {
        const page = sortedPages.find((p) => p.id === effectivePageId);
        zipSuffix = page ? slugifyPageFolder(page.pageNumber, page.title) : 'Page';
      } else if (mode === 'theme') {
        zipSuffix = effectiveTheme.replace(/[^a-zA-Z0-9]+/g, '-');
      }

      const res = await downloadExportZip(
        state.project.title,
        manifest,
        zipSuffix,
        (processed, total) => setProgress({ processed, total })
      );

      if (res.missingFiles.length > 0) {
        setResultMsg(
          `Exported ${res.exportedCount} original files (${res.missingFiles.length} missing from local storage).`
        );
      } else {
        setResultMsg(
          `Exported ${res.exportedCount} full-resolution artwork files in organised page folders.`
        );
      }
    } finally {
      setExporting(false);
      setProgress(null);
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-[#E6E0D4] rounded-xl p-6 space-y-6">
        <div>
          <h1 className="font-editorial text-2xl font-semibold text-[#1B3B2B]">
            Export Artwork for Layout
          </h1>
          <p className="text-xs text-[#616763] mt-1 max-w-2xl">
            Package full-resolution original illustrations into organised page folders ready for InDesign or Affinity Publisher.
          </p>
        </div>

        {/* Export Mode Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {(
            [
              { id: 'all', title: 'Entire Book', desc: 'All uploaded artwork across 28 pages' },
              { id: 'approved', title: 'Approved Only', desc: 'Final sign-off illustrations only' },
              { id: 'page', title: 'Single Page', desc: 'All artwork from one spread' },
              { id: 'theme', title: 'By Theme', desc: 'Pages sharing a theme category' },
              { id: 'single', title: 'Individual File', desc: 'Download one original image' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setMode(opt.id);
                setResultMsg(null);
              }}
              className={`text-left p-3.5 rounded-xl border transition-colors ${
                mode === opt.id
                  ? 'bg-[#1B3B2B] text-white border-[#1B3B2B]'
                  : 'bg-[#FAF8F4] text-[#1F2421] border-[#E6E0D4] hover:border-[#B58938]'
              }`}
            >
              <p className="text-xs font-semibold">{opt.title}</p>
              <p
                className={`text-[11px] mt-1 leading-snug ${
                  mode === opt.id ? 'text-[#DCE5DF]' : 'text-[#616763]'
                }`}
              >
                {opt.desc}
              </p>
            </button>
          ))}
        </div>

        {/* Conditional Scope Selector */}
        {mode === 'page' && (
          <div className="max-w-md">
            <label className="block text-xs font-medium text-[#4F5551] mb-1.5">
              Select Book Page
            </label>
            <select
              value={effectivePageId}
              onChange={(e) => setSelectedPageId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
            >
              {sortedPages.map((p) => (
                <option key={p.id} value={p.id}>
                  Page {String(p.pageNumber).padStart(2, '0')} – {p.title}
                </option>
              ))}
            </select>
          </div>
        )}

        {mode === 'theme' && (
          <div className="max-w-md">
            <label className="block text-xs font-medium text-[#4F5551] mb-1.5">
              Select Theme Category
            </label>
            <select
              value={effectiveTheme}
              onChange={(e) => setSelectedTheme(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
            >
              {uniqueThemes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        )}

        {mode === 'single' && (
          <div className="space-y-4">
            <div className="max-w-lg">
              <label className="block text-xs font-medium text-[#4F5551] mb-1.5">
                Select Uploaded Illustration
              </label>
              <select
                value={effectiveSingleId}
                onChange={(e) => setSelectedSingleAssetId(e.target.value)}
                disabled={uploadedAssets.length === 0}
                className="w-full px-3 py-2 text-xs bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
              >
                {uploadedAssets.length === 0 ? (
                  <option value="">No illustrations uploaded yet</option>
                ) : (
                  uploadedAssets.map(({ asset, page }) => (
                    <option key={asset.id} value={asset.id}>
                      P{String(page.pageNumber).padStart(2, '0')} · {asset.name} ({asset.image?.fileName})
                    </option>
                  ))
                )}
              </select>
            </div>

            <button
              type="button"
              disabled={!effectiveSingleId}
              onClick={handleDownloadSingle}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#1B3B2B] hover:bg-[#142D20] disabled:opacity-40 rounded-lg transition-colors"
            >
              <Download className="w-4 h-4" />
              Download Original Illustration
            </button>
          </div>
        )}

        {/* Export Summary & Action for ZIP Modes */}
        {mode !== 'single' && (
          <div className="pt-4 border-t border-[#ECE6DA] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#FAF8F4] border border-[#E6E0D4] rounded-xl p-4">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#1F2421]">Export Summary</p>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#4F5551] font-mono tabular-nums">
                  <span>{manifest.length} original files</span>
                  <span aria-hidden="true">·</span>
                  <span>{groupedFolders.length} folders</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(totalBytes)} total</span>
                </div>
                <label className="inline-flex items-center gap-2 pt-1 text-xs text-[#3F4541] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeAllOptions}
                    onChange={(e) => setIncludeAllOptions(e.target.checked)}
                    className="w-3.5 h-3.5 rounded-sm accent-[#1B3B2B]"
                  />
                  <span>Include alternate options inside _options/ subfolders</span>
                </label>
              </div>

              <button
                type="button"
                disabled={manifest.length === 0 || exporting}
                onClick={handleDownloadZip}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#1B3B2B] hover:bg-[#142D20] disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <FolderArchive className="w-4 h-4" />
                {exporting
                  ? 'Creating ZIP Archive...'
                  : `Download ZIP (${manifest.length} ${manifest.length === 1 ? 'file' : 'files'})`}
              </button>
            </div>

            {progress && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[#4F5551]">
                  <span>Packaging original artwork files...</span>
                  <span className="font-mono tabular-nums">
                    {progress.processed} / {progress.total}
                  </span>
                </div>
                <div className="h-2 bg-[#EFEAE0] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#1B3B2B] transition-all duration-150"
                    style={{
                      width: `${progress.total > 0 ? Math.round((progress.processed / progress.total) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {resultMsg && (
          <div className="flex items-center gap-2 px-4 py-3 bg-[#EDF5F0] border border-[#C6DEC9] rounded-lg text-xs text-[#1B3B2B] font-medium">
            <PackageCheck className="w-4 h-4 shrink-0" />
            <span>{resultMsg}</span>
          </div>
        )}
      </section>

      {/* Folder Structure Preview */}
      {mode !== 'single' && (
        <section className="bg-white border border-[#E6E0D4] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-editorial text-lg font-semibold text-[#1F2421]">
              ZIP Folder &amp; Filename Manifest
            </h2>
            <span className="text-xs text-[#616763] font-mono tabular-nums">
              {manifest.length} files queued
            </span>
          </div>

          {groupedFolders.length === 0 ? (
            <div className="py-10 text-center space-y-1.5">
              <p className="text-sm font-medium text-[#1F2421]">No files in this export selection</p>
              <p className="text-xs text-[#616763]">
                Upload artwork to your pages (or mark items Approved for Approved-only exports) to include them here.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[460px] overflow-y-auto pr-1">
              {groupedFolders.map(([folderPath, items]) => (
                <div
                  key={folderPath}
                  className="bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Folder className="w-4 h-4 text-[#A67C2E] shrink-0" />
                      <span className="font-mono text-xs font-semibold text-[#1B3B2B] truncate">
                        {folderPath}/
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-[#616763] shrink-0">
                      {items.length}
                    </span>
                  </div>
                  <ul className="space-y-1 pl-6">
                    {items.map((item) => (
                      <li
                        key={`${item.asset.id}-${item.fileId}`}
                        className="flex items-center justify-between gap-2 text-xs text-[#3F4541]"
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0 font-mono text-[11px] truncate">
                          <FileImage className="w-3 h-3 text-[#616763] shrink-0" />
                          <span className="truncate">{item.exportFilename}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#616763] shrink-0 tabular-nums">
                          {item.asset.status === 'approved' && (
                            <CheckCircle2 className="w-3 h-3 text-[#1B3B2B]" />
                          )}
                          {formatBytes(item.fileSize)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
