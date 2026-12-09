import {
  AlertCircle,
  BookOpen,
  Check,
  Compass,
  FolderArchive,
  HardDrive,
  Image as ImageIcon,
  Inbox,
  LayoutDashboard,
  Loader2,
  Menu,
  Search,
  Settings,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { LightboxItem, LightboxModal } from './components/LightboxModal';
import { StatusLabel } from './components/StatusLabel';
import { DuplicateWarningModal, ReplaceVersionModal } from './components/StudioModals';
import { StudioProvider, useStudio } from './context/StudioContext';
import { StudioView } from './types/book';
import { ArtworkLibraryView } from './views/ArtworkLibraryView';
import { DashboardView } from './views/DashboardView';
import { ExportArtworkView } from './views/ExportArtworkView';
import { PageDetailView } from './views/PageDetailView';
import { SettingsView } from './views/SettingsView';
import { UnassignedUploadsView } from './views/UnassignedUploadsView';

function StudioShell() {
  const {
    state,
    loading,
    saveState,
    githubConfigured,
    githubRepo,
    lastError,
    clearError,
    retryGitHubSave,
    pendingPrompt,
    resolvePendingPrompt,
  } = useStudio();

  const [view, setView] = useState<StudioView>('dashboard');
  const [selectedPageId, setSelectedPageId] = useState<string>('page-01');
  const [lightboxItem, setLightboxItem] = useState<LightboxItem | null>(null);
  const [globalQuery, setGlobalQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const searchResults = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q || !state) return [];
    const pageMap = new Map(state.pages.map((p) => [p.id, p]));
    return state.assets
      .filter((asset) => {
        const page = pageMap.get(asset.pageId);
        const crossRefText = (asset.crossReferencePageIds ?? [])
          .map((pid) => {
            const ref = pageMap.get(pid);
            return ref ? `${ref.title} ${ref.theme}` : '';
          })
          .join(' ');
        const hay = `${asset.name} ${asset.notes} ${page?.title ?? ''} ${page?.theme ?? ''} ${crossRefText}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 12)
      .map((asset) => ({
        asset,
        page: pageMap.get(asset.pageId)!,
      }))
      .filter((entry) => Boolean(entry.page));
  }, [globalQuery, state]);

  const openPage = (pageId: string) => {
    setSelectedPageId(pageId);
    setView('page-detail');
    setGlobalQuery('');
    setMobileMenuOpen(false);
  };

  const navigateView = (next: StudioView) => {
    setView(next);
    setMobileMenuOpen(false);
  };

  if (loading || !state) {
    return (
      <div className="min-h-screen bg-[#FAF8F4] flex flex-col items-center justify-center gap-3 text-[#1B3B2B]">
        <Loader2 className="w-6 h-6 animate-spin" />
        <p className="text-sm font-medium">Opening Fantasy First Words Studio...</p>
      </div>
    );
  }

  const uploadedTotal = state.assets.filter((a) => Boolean(a.image)).length;
  const approvedTotal = state.assets.filter((a) => a.status === 'approved').length;

  const navItems: {
    id: StudioView;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
  }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'pages', label: 'Book Pages', icon: BookOpen, count: state.pages.length },
    { id: 'library', label: 'Artwork Library', icon: ImageIcon, count: uploadedTotal },
    {
      id: 'unassigned',
      label: 'Unassigned Uploads',
      icon: Inbox,
      count: state.unassigned.length,
    },
    { id: 'export', label: 'Export Artwork', icon: FolderArchive },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const activeNavId: StudioView = view === 'page-detail' ? 'pages' : view;

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#F5F1E8] border-r border-[#E2DACB]">
      {/* Studio Brand */}
      <div className="px-5 py-5 border-b border-[#E2DACB]">
        <button
          type="button"
          onClick={() => navigateView('dashboard')}
          className="text-left group w-full"
        >
          <div className="flex items-center gap-2 text-[#A67C2E]">
            <Compass className="w-4 h-4 shrink-0" />
            <span className="text-[11px] font-mono font-medium tracking-wide">
              {state.pages.length}-Page Book Studio
            </span>
          </div>
          <p className="mt-1 font-editorial text-lg font-semibold text-[#1B3B2B] leading-tight group-hover:underline truncate">
            {state.project.title}
          </p>
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Studio navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeNavId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateView(item.id)}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#1B3B2B] text-white'
                  : 'text-[#3F4541] hover:bg-[#EAE3D4] hover:text-[#1F2421]'
              }`}
            >
              <span className="inline-flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.count === 'number' && (
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    isActive ? 'text-[#DCE5DF]' : 'text-[#616763]'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Sidebar Footer: Honest Storage Mode + Progress */}
      <div className="p-4 border-t border-[#E2DACB] space-y-3 text-xs">
        <div className="flex items-center justify-between text-[#4F5551] font-mono tabular-nums">
          <span>Approved</span>
          <span className="font-semibold text-[#1B3B2B]">
            {approvedTotal} / {state.assets.length}
          </span>
        </div>

        <button
          type="button"
          onClick={() => navigateView('settings')}
          className="w-full text-left p-2.5 bg-white border border-[#DFD8CA] hover:border-[#B58938] rounded-lg transition-colors space-y-0.5"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#1F2421]">
            <HardDrive className="w-3.5 h-3.5 text-[#A67C2E] shrink-0" />
            <span className="truncate">
              {githubConfigured ? 'GitHub Repo + Cache' : 'Local Cache (Sync Issue)'}
            </span>
          </div>
          <p className="text-[11px] text-[#616763] leading-snug truncate">
            {githubRepo} (main)
          </p>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-[#1F2421] flex">
      {/* Desktop Persistent Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#141715]/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full z-50">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="absolute top-3 right-3 p-1.5 text-[#3F4541] bg-white rounded-lg border border-[#DFD8CA]"
            >
              <X className="w-4 h-4" />
            </button>
            {SidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Studio Bar */}
        <header className="sticky top-0 z-20 bg-[#FAF8F4]/95 backdrop-blur-xs border-b border-[#E6E0D4] px-4 sm:px-8 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 text-[#3F4541] bg-white border border-[#DFD8CA] rounded-lg"
            >
              <Menu className="w-4 h-4" />
            </button>

            {/* Global Search */}
            <div className="relative w-56 sm:w-80">
              <Search className="w-3.5 h-3.5 text-[#616763] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={globalQuery}
                onChange={(e) => setGlobalQuery(e.target.value)}
                placeholder={`Search any illustration across ${state.pages.length} pages...`}
                className="w-full pl-8 pr-7 py-1.5 text-xs bg-white border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
              />
              {globalQuery && (
                <button
                  type="button"
                  onClick={() => setGlobalQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#616763] hover:text-[#1F2421]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {globalQuery.trim().length > 0 && (
                <div className="absolute left-0 right-0 mt-1.5 bg-white border border-[#DFD8CA] rounded-xl shadow-xl overflow-hidden z-30 max-h-80 overflow-y-auto">
                  {searchResults.length === 0 ? (
                    <p className="p-4 text-xs text-[#616763]">
                      No illustrations matching &ldquo;{globalQuery}&rdquo;.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#F0ECE2]">
                      {searchResults.map(({ asset, page }) => (
                        <li key={asset.id}>
                          <button
                            type="button"
                            onClick={() => openPage(page.id)}
                            className="w-full text-left px-3.5 py-2.5 hover:bg-[#FAF8F4] flex items-center justify-between gap-3 transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#1F2421] truncate">
                                {asset.name}
                              </p>
                              <p className="text-[11px] text-[#616763] truncate">
                                Page {String(page.pageNumber).padStart(2, '0')} · {page.title}
                              </p>
                            </div>
                            <StatusLabel status={asset.status} className="shrink-0" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Autosave Indicator & Quick Export */}
          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-1.5 text-xs text-[#616763]">
              {saveState === 'saving' ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#A67C2E]" />
                  <span>Saving...</span>
                </>
              ) : saveState === 'error' ? (
                <button
                  type="button"
                  onClick={() => retryGitHubSave()}
                  className="inline-flex items-center gap-1.5 text-[#9B2C2C] font-medium hover:underline cursor-pointer"
                >
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>Save failed - retry</span>
                </button>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5 text-[#1B3B2B]" />
                  <span>Saved to GitHub</span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => navigateView('export')}
              className="px-3 py-1.5 text-xs font-semibold text-[#1B3B2B] bg-white border border-[#DFD8CA] hover:border-[#B58938] rounded-lg transition-colors whitespace-nowrap"
            >
              Export ZIP
            </button>
          </div>
        </header>

        {lastError && (
          <div className="mx-4 sm:mx-8 mt-4 px-4 py-3 bg-[#FDF2F2] border border-[#F3C6C6] rounded-xl flex items-center justify-between gap-3 text-xs text-[#9B2C2C]">
            <span>{lastError}</span>
            <button
              type="button"
              onClick={clearError}
              className="font-semibold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        <main className="flex-1 px-4 sm:px-8 py-6 max-w-[1440px] w-full mx-auto">
          {view === 'dashboard' && (
            <DashboardView
              mode="dashboard"
              onOpenPage={openPage}
              onNavigateExport={() => navigateView('export')}
            />
          )}

          {view === 'pages' && (
            <DashboardView
              mode="pages"
              onOpenPage={openPage}
              onNavigateExport={() => navigateView('export')}
            />
          )}

          {view === 'page-detail' && (
            <PageDetailView
              key={selectedPageId}
              pageId={selectedPageId}
              onBack={() => navigateView('pages')}
              onSelectPage={openPage}
              onOpenLightbox={setLightboxItem}
            />
          )}

          {view === 'library' && (
            <ArtworkLibraryView
              onOpenPage={openPage}
              onOpenLightbox={setLightboxItem}
              onNavigateUnassigned={() => navigateView('unassigned')}
            />
          )}

          {view === 'unassigned' && (
            <UnassignedUploadsView
              onOpenLightbox={setLightboxItem}
              onOpenPage={openPage}
            />
          )}

          {view === 'export' && <ExportArtworkView />}

          {view === 'settings' && <SettingsView />}
        </main>
      </div>

      {/* Global Modals */}
      <LightboxModal item={lightboxItem} onClose={() => setLightboxItem(null)} />

      <DuplicateWarningModal
        open={pendingPrompt?.type === 'duplicate'}
        fileName={pendingPrompt?.file.name ?? ''}
        targetAssetName={pendingPrompt?.targetAssetName ?? ''}
        matches={pendingPrompt?.duplicateMatches ?? []}
        onProceed={() => resolvePendingPrompt('proceed_duplicate')}
        onCancel={() => resolvePendingPrompt('cancel')}
      />

      <ReplaceVersionModal
        open={pendingPrompt?.type === 'replace'}
        assetName={pendingPrompt?.targetAssetName ?? ''}
        newFileName={pendingPrompt?.file.name ?? ''}
        onAddAsOption={() => resolvePendingPrompt('add_option')}
        onArchiveAndReplace={() => resolvePendingPrompt('archive_replace')}
        onDiscardAndReplace={() => resolvePendingPrompt('discard_replace')}
        onCancel={() => resolvePendingPrompt('cancel')}
      />
    </div>
  );
}

export default function App() {
  return (
    <StudioProvider>
      <StudioShell />
    </StudioProvider>
  );
}
