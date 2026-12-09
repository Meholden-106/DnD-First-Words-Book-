import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  BookPlus,
  CheckCircle2,
  Clock,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Plus,
  Search,
  Sparkles,
  Upload,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { StoredImage } from '../components/StoredImage';
import { useStudio } from '../context/StudioContext';
import { BookPage, ProjectStatus } from '../types/book';

const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  planning: 'Planning',
  in_production: 'In Production',
  review: 'Editorial Review',
  ready_for_layout: 'Ready for Layout',
};

interface DashboardViewProps {
  mode: 'dashboard' | 'pages';
  onOpenPage: (pageId: string) => void;
  onNavigateExport: () => void;
}

export function DashboardView({ mode, onOpenPage, onNavigateExport }: DashboardViewProps) {
  const { state, addPage, reorderPages, updateProject } = useStudio();
  const [searchQuery, setSearchQuery] = useState('');
  const [pageFilter, setPageFilter] = useState<'all' | 'incomplete' | 'complete'>('all');
  const [reorderMode, setReorderMode] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [showNewPageForm, setShowNewPageForm] = useState(false);
  const [newPageTitle, setNewPageTitle] = useState('');
  const [newPageTheme, setNewPageTheme] = useState('');
  const [newPageDesc, setNewPageDesc] = useState('');

  const sortedPages = useMemo(() => {
    if (!state) return [];
    return [...state.pages].sort((a, b) => a.pageNumber - b.pageNumber);
  }, [state]);

  const metrics = useMemo(() => {
    if (!state) {
      return {
        totalRequired: 0,
        uploadedCount: 0,
        approvedCount: 0,
        remainingCount: 0,
        completionPct: 0,
        uploadedPct: 0,
      };
    }
    const totalRequired = state.assets.length;
    const uploadedCount = state.assets.filter((a) => Boolean(a.image)).length;
    const approvedCount = state.assets.filter((a) => a.status === 'approved').length;
    const remainingCount = state.assets.filter((a) => !a.image).length;
    const completionPct = totalRequired > 0 ? Math.round((approvedCount / totalRequired) * 100) : 0;
    const uploadedPct = totalRequired > 0 ? Math.round((uploadedCount / totalRequired) * 100) : 0;

    return {
      totalRequired,
      uploadedCount,
      approvedCount,
      remainingCount,
      completionPct,
      uploadedPct,
    };
  }, [state]);

  const pageStatsMap = useMemo(() => {
    const map = new Map<
      string,
      {
        total: number;
        uploaded: number;
        approved: number;
        pct: number;
        previewFileIds: string[];
        statusLabel: string;
        statusTone: 'empty' | 'progress' | 'uploaded' | 'complete';
      }
    >();
    if (!state) return map;

    for (const page of state.pages) {
      const assets = state.assets
        .filter((a) => a.pageId === page.id)
        .sort((a, b) => a.order - b.order);
      const total = assets.length;
      const uploadedAssets = assets.filter((a) => Boolean(a.image));
      const uploaded = uploadedAssets.length;
      const approved = assets.filter((a) => a.status === 'approved').length;
      const pct = total > 0 ? Math.round((approved / total) * 100) : 0;

      let statusLabel = 'Not started';
      let statusTone: 'empty' | 'progress' | 'uploaded' | 'complete' = 'empty';
      if (total > 0 && approved === total) {
        statusLabel = 'Approved';
        statusTone = 'complete';
      } else if (total > 0 && uploaded === total) {
        statusLabel = 'Ready for approval';
        statusTone = 'uploaded';
      } else if (uploaded > 0 || assets.some((a) => a.status === 'in_progress')) {
        statusLabel = 'In progress';
        statusTone = 'progress';
      }

      map.set(page.id, {
        total,
        uploaded,
        approved,
        pct,
        previewFileIds: uploadedAssets.slice(0, 4).map((a) => a.image!.fileId),
        statusLabel,
        statusTone,
      });
    }
    return map;
  }, [state]);

  const filteredPages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedPages.filter((page) => {
      const stats = pageStatsMap.get(page.id);
      if (pageFilter === 'complete' && stats?.statusTone !== 'complete') return false;
      if (pageFilter === 'incomplete' && stats?.statusTone === 'complete') return false;

      if (!q) return true;
      const pageNumStr = `page ${String(page.pageNumber).padStart(2, '0')}`;
      if (
        page.title.toLowerCase().includes(q) ||
        page.theme.toLowerCase().includes(q) ||
        pageNumStr.includes(q) ||
        String(page.pageNumber) === q
      ) {
        return true;
      }
      const hasMatchingAsset = state?.assets.some(
        (a) => a.pageId === page.id && a.name.toLowerCase().includes(q)
      );
      return Boolean(hasMatchingAsset);
    });
  }, [sortedPages, pageStatsMap, pageFilter, searchQuery, state?.assets]);

  if (!state) return null;

  const handleDropOnPage = (targetIndex: number) => {
    if (dragIndex !== null && dragIndex !== targetIndex) {
      reorderPages(dragIndex, targetIndex);
    }
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const handleCreatePage = (openAfter: boolean) => {
    if (!newPageTitle.trim()) return;
    const created = addPage(newPageTitle, newPageTheme, newPageDesc);
    if (created) {
      setNewPageTitle('');
      setNewPageTheme('');
      setNewPageDesc('');
      setShowNewPageForm(false);
      if (openAfter) {
        onOpenPage(created.id);
      }
    }
  };

  return (
    <div className="space-y-8">
      {/* Project Header */}
      <section className="bg-white border border-[#E6E0D4] rounded-xl p-6 md:p-7">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#616763]">
              <span>{state.pages.length}-page book</span>
              <span aria-hidden="true">·</span>
              <span>{metrics.totalRequired} planned illustrations</span>
              <span aria-hidden="true">·</span>
              <span>
                Last updated{' '}
                {new Date(state.project.updatedAt).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </span>
            </div>
            <h1 className="font-editorial text-2xl md:text-3xl font-semibold text-[#1B3B2B] tracking-tight text-balance">
              {state.project.title}
            </h1>
            <p className="text-sm text-[#4F5551] max-w-2xl leading-relaxed">
              {state.project.subtitle}. Organise every spread, track illustration checklists, archive revisions, and export print-ready folders.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <label className="flex items-center gap-2 text-xs text-[#616763] bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg px-3 py-2">
              <span className="font-medium text-[#3F4541]">Status</span>
              <select
                value={state.project.status}
                onChange={(e) => updateProject({ status: e.target.value as ProjectStatus })}
                className="bg-transparent text-xs font-semibold text-[#1B3B2B] focus:outline-none cursor-pointer"
              >
                {Object.entries(PROJECT_STATUS_LABELS).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={onNavigateExport}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1B3B2B] hover:bg-[#142D20] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Layers className="w-3.5 h-3.5" />
              Export Artwork
            </button>
          </div>
        </div>

        {/* Progress Overview */}
        {mode === 'dashboard' && (
          <div className="mt-7 pt-6 border-t border-[#ECE6DA] space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
              <div className="bg-[#FAF8F4] border border-[#ECE6DA] rounded-lg p-4">
                <p className="text-xs text-[#616763]">Illustrations required</p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-[#1F2421] tabular-nums">
                  {metrics.totalRequired}
                </p>
              </div>
              <div className="bg-[#FAF8F4] border border-[#ECE6DA] rounded-lg p-4">
                <p className="text-xs text-[#616763]">Images uploaded</p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-[#245C45] tabular-nums">
                  {metrics.uploadedCount}
                </p>
              </div>
              <div className="bg-[#FAF8F4] border border-[#ECE6DA] rounded-lg p-4">
                <p className="text-xs text-[#616763]">Images approved</p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-[#1B3B2B] tabular-nums">
                  {metrics.approvedCount}
                </p>
              </div>
              <div className="bg-[#FAF8F4] border border-[#ECE6DA] rounded-lg p-4">
                <p className="text-xs text-[#616763]">Still to create</p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-[#9A6B16] tabular-nums">
                  {metrics.remainingCount}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-1 bg-[#F3EFE6] border border-[#DFD8CA] rounded-lg p-4">
                <p className="text-xs text-[#4F5551]">Overall completion</p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-[#1B3B2B] tabular-nums">
                  {metrics.completionPct}%
                </p>
              </div>
            </div>

            {/* Visual Progress Bar */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[#3F4541]">
                  Artwork Approval Progress
                </span>
                <div className="flex items-center gap-4 text-[#616763] font-mono tabular-nums">
                  <span>{metrics.uploadedPct}% uploaded</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#1B3B2B] font-medium">
                    {metrics.approvedCount} / {metrics.totalRequired} approved ({metrics.completionPct}%)
                  </span>
                </div>
              </div>
              <div className="h-3 w-full bg-[#EFEAE0] rounded-full overflow-hidden relative">
                <div
                  className="h-full bg-[#B58938]/40 transition-all duration-300"
                  style={{ width: `${metrics.uploadedPct}%` }}
                />
                <div
                  className="h-full bg-[#1B3B2B] transition-all duration-300 absolute top-0 left-0"
                  style={{ width: `${metrics.completionPct}%` }}
                />
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Page Overview Controls */}
      <section className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-editorial text-xl font-semibold text-[#1F2421]">
              {mode === 'dashboard'
                ? 'Book Spreads & Pages'
                : `All ${state.pages.length} Book Pages`}
            </h2>
            <p className="text-xs text-[#616763] mt-0.5">
              {reorderMode
                ? 'Drag pages or use the arrow buttons to reorder the sequence of the book.'
                : 'Select any page to manage its illustration checklist, upload artwork, and record prompts.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#616763] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search pages or items..."
                className="pl-8 pr-3 py-1.5 text-xs bg-white border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B] w-52"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#EFEAE0] rounded-lg">
              {(['all', 'incomplete', 'complete'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setPageFilter(tab)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    pageFilter === tab
                      ? 'bg-white text-[#1B3B2B] shadow-xs'
                      : 'text-[#616763] hover:text-[#1F2421]'
                  }`}
                >
                  {tab === 'all' ? 'All' : tab === 'incomplete' ? 'In Progress' : 'Approved'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setReorderMode((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                reorderMode
                  ? 'bg-[#1B3B2B] text-white border-[#1B3B2B]'
                  : 'bg-white text-[#3F4541] border-[#DFD8CA] hover:border-[#B58938]'
              }`}
            >
              <GripVertical className="w-3.5 h-3.5" />
              {reorderMode ? 'Done Reordering' : 'Reorder Pages'}
            </button>

            <button
              type="button"
              onClick={() => setShowNewPageForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1B3B2B] bg-white border border-[#DFD8CA] hover:border-[#1B3B2B] rounded-lg transition-colors whitespace-nowrap"
            >
              <BookPlus className="w-3.5 h-3.5 text-[#A67C2E]" />
              New Page
            </button>
          </div>
        </div>

        {showNewPageForm && (
          <div className="bg-white border border-[#DFD8CA] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-editorial text-base font-semibold text-[#1B3B2B]">
                Add Page {String(state.pages.length + 1).padStart(2, '0')}
              </h3>
              <button
                type="button"
                onClick={() => setShowNewPageForm(false)}
                className="text-xs text-[#616763] hover:text-[#1F2421]"
              >
                Cancel
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#4F5551] mb-1">
                  Page Title
                </label>
                <input
                  type="text"
                  value={newPageTitle}
                  onChange={(e) => setNewPageTitle(e.target.value)}
                  placeholder="e.g., Kobolds & Underground"
                  className="w-full px-3 py-2 text-xs bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#4F5551] mb-1">
                  Theme Category
                </label>
                <input
                  type="text"
                  value={newPageTheme}
                  onChange={(e) => setNewPageTheme(e.target.value)}
                  placeholder="e.g., Creatures & Encounters"
                  className="w-full px-3 py-2 text-xs bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#4F5551] mb-1">
                  Description (optional)
                </label>
                <input
                  type="text"
                  value={newPageDesc}
                  onChange={(e) => setNewPageDesc(e.target.value)}
                  placeholder="Brief spread overview..."
                  className="w-full px-3 py-2 text-xs bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!newPageTitle.trim()}
                onClick={() => handleCreatePage(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1B3B2B] hover:bg-[#142D20] disabled:opacity-40 rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                Create &amp; Open Page
              </button>
              <button
                type="button"
                disabled={!newPageTitle.trim()}
                onClick={() => handleCreatePage(false)}
                className="px-3.5 py-2 text-xs font-medium text-[#1F2421] bg-[#FAF8F4] border border-[#DFD8CA] hover:border-[#B58938] disabled:opacity-40 rounded-lg"
              >
                Create Only
              </button>
            </div>
          </div>
        )}

        {/* 28-Page Grid */}
        {filteredPages.length === 0 ? (
          <div className="bg-white border border-[#E6E0D4] rounded-xl p-10 text-center space-y-2">
            <BookOpen className="w-7 h-7 text-[#8A8578] mx-auto" />
            <p className="text-sm font-medium text-[#1F2421]">No matching pages found</p>
            <p className="text-xs text-[#616763]">
              Try clearing your search filter to see all {state.pages.length} pages.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredPages.map((page) => {
              const stats = pageStatsMap.get(page.id)!;
              const actualIndex = sortedPages.findIndex((p) => p.id === page.id);
              const isDropTarget = reorderMode && dragOverIndex === actualIndex;

              return (
                <PageCard
                  key={page.id}
                  page={page}
                  stats={stats}
                  reorderMode={reorderMode}
                  canMoveUp={actualIndex > 0}
                  canMoveDown={actualIndex < sortedPages.length - 1}
                  isDropTarget={isDropTarget}
                  onOpen={() => {
                    if (!reorderMode) onOpenPage(page.id);
                  }}
                  onMoveUp={() => reorderPages(actualIndex, actualIndex - 1)}
                  onMoveDown={() => reorderPages(actualIndex, actualIndex + 1)}
                  onDragStart={() => setDragIndex(actualIndex)}
                  onDragOver={(e) => {
                    if (!reorderMode) return;
                    e.preventDefault();
                    setDragOverIndex(actualIndex);
                  }}
                  onDrop={() => handleDropOnPage(actualIndex)}
                  onDragEnd={() => {
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                />
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

interface PageCardProps {
  page: BookPage;
  stats: {
    total: number;
    uploaded: number;
    approved: number;
    pct: number;
    previewFileIds: string[];
    statusLabel: string;
    statusTone: 'empty' | 'progress' | 'uploaded' | 'complete';
  };
  reorderMode: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  isDropTarget: boolean;
  onOpen: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: () => void;
  onDragEnd: () => void;
}

function PageCard({
  page,
  stats,
  reorderMode,
  canMoveUp,
  canMoveDown,
  isDropTarget,
  onOpen,
  onMoveUp,
  onMoveDown,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: PageCardProps) {
  const statusIcon =
    stats.statusTone === 'complete' ? (
      <CheckCircle2 className="w-3.5 h-3.5 text-[#1B3B2B] shrink-0" />
    ) : stats.statusTone === 'uploaded' ? (
      <Upload className="w-3.5 h-3.5 text-[#245C45] shrink-0" />
    ) : stats.statusTone === 'progress' ? (
      <Clock className="w-3.5 h-3.5 text-[#9A6B16] shrink-0" />
    ) : (
      <Sparkles className="w-3.5 h-3.5 text-[#8A8578] shrink-0" />
    );

  return (
    <div
      draggable={reorderMode}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      role={reorderMode ? undefined : 'button'}
      tabIndex={reorderMode ? undefined : 0}
      onKeyDown={(e) => {
        if (!reorderMode && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onOpen();
        }
      }}
      className={`group bg-white border rounded-xl overflow-hidden flex flex-col transition-all duration-150 ${
        reorderMode
          ? isDropTarget
            ? 'border-[#1B3B2B] ring-2 ring-[#1B3B2B]/20 cursor-grab'
            : 'border-[#DFD8CA] cursor-grab'
          : 'border-[#E6E0D4] hover:border-[#B58938] hover:shadow-sm cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1B3B2B]'
      }`}
    >
      {/* Thumbnail Preview Area */}
      <div className="h-36 bg-[#F3EFE6] border-b border-[#ECE6DA] relative overflow-hidden">
        {stats.previewFileIds.length === 0 ? (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-[#8A8578] px-4 text-center">
            <ImageIcon className="w-5 h-5 opacity-70" />
            <span className="text-xs">No artwork uploaded yet</span>
          </div>
        ) : stats.previewFileIds.length === 1 ? (
          <StoredImage
            fileId={stats.previewFileIds[0]}
            alt={page.title}
            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
          />
        ) : (
          <div className="w-full h-full grid grid-cols-2 gap-0.5 bg-[#E6E0D4]">
            {stats.previewFileIds.map((fileId, idx) => (
              <div key={fileId} className="w-full h-full overflow-hidden bg-[#FAF8F4]">
                <StoredImage
                  fileId={fileId}
                  alt={`${page.title} preview ${idx + 1}`}
                  className="w-full h-full object-cover"
                />
              </div>
            ))}
            {Array.from({ length: Math.max(0, 4 - stats.previewFileIds.length) }).map((_, i) => (
              <div key={`empty-${i}`} className="w-full h-full bg-[#FAF8F4]/70" />
            ))}
          </div>
        )}

        {reorderMode && (
          <div className="absolute top-2 right-2 flex items-center gap-1 bg-white/95 border border-[#DFD8CA] rounded-lg p-1 shadow-xs">
            <button
              type="button"
              disabled={!canMoveUp}
              onClick={(e) => {
                e.stopPropagation();
                onMoveUp();
              }}
              aria-label={`Move Page ${page.pageNumber} earlier`}
              className="p-1 text-[#3F4541] hover:text-[#1B3B2B] disabled:opacity-30"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canMoveDown}
              onClick={(e) => {
                e.stopPropagation();
                onMoveDown();
              }}
              aria-label={`Move Page ${page.pageNumber} later`}
              className="p-1 text-[#3F4541] hover:text-[#1B3B2B] disabled:opacity-30"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Card Body */}
      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
        <div>
          <div className="flex items-center justify-between gap-2 text-xs text-[#616763]">
            <span className="font-mono font-medium text-[#A67C2E] tabular-nums">
              Page {String(page.pageNumber).padStart(2, '0')}
            </span>
            <span className="inline-flex items-center gap-1 text-[#4F5551]">
              {statusIcon}
              <span>{stats.statusLabel}</span>
            </span>
          </div>

          <h3 className="mt-1.5 font-editorial text-base font-semibold text-[#1F2421] group-hover:text-[#1B3B2B] transition-colors leading-snug">
            {page.title}
          </h3>
          <p className="text-xs text-[#616763] mt-0.5 truncate">{page.theme}</p>
        </div>

        <div className="pt-2.5 border-t border-[#F0ECE2] space-y-2">
          <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#4F5551]">
            <span>
              {stats.uploaded}/{stats.total} uploaded
            </span>
            <span className="font-semibold text-[#1B3B2B]">{stats.pct}%</span>
          </div>
          <div className="h-1.5 w-full bg-[#EFEAE0] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#1B3B2B] transition-all duration-200"
              style={{ width: `${stats.pct}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
