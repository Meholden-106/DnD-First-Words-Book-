import {
  ArrowRight,
  BookPlus,
  ChevronDown,
  ChevronUp,
  Download,
  Inbox,
  Link2,
  Maximize2,
  Plus,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { LightboxItem } from '../components/LightboxModal';
import { StoredImage } from '../components/StoredImage';
import { ConfirmModal } from '../components/StudioModals';
import { useStudio } from '../context/StudioContext';
import { formatBytes, triggerBlobDownload } from '../lib/imageUtils';
import { getImageFile } from '../lib/storageDb';
import { BookPage, UnassignedUpload } from '../types/book';

interface UnassignedUploadsViewProps {
  onOpenLightbox: (item: LightboxItem) => void;
  onOpenPage: (pageId: string) => void;
}

interface CardDraftState {
  tab: 'existing' | 'new';
  targetAssetId: string;
  replaceMode: 'add_option' | 'archive' | 'discard';
  newName: string;
  primaryPageId: string;
  crossRefPageIds: string[];
  alsoAddOnCrossRefPages: boolean;
  notes: string;
  showCrossRefs: boolean;
  showNewPageForm: boolean;
  newPageTitle: string;
  newPageTheme: string;
  newPageDesc: string;
}

function getDefaultDraft(item: UnassignedUpload, firstPageId: string): CardDraftState {
  return {
    tab: 'existing',
    targetAssetId: '',
    replaceMode: 'add_option',
    newName: item.title,
    primaryPageId: firstPageId,
    crossRefPageIds: [],
    alsoAddOnCrossRefPages: false,
    notes: item.notes || '',
    showCrossRefs: false,
    showNewPageForm: false,
    newPageTitle: '',
    newPageTheme: '',
    newPageDesc: '',
  };
}

export function UnassignedUploadsView({
  onOpenLightbox,
  onOpenPage,
}: UnassignedUploadsViewProps) {
  const {
    state,
    uploadFilesToUnassigned,
    assignUnassignedToAsset,
    createAndAssignFromUnassigned,
    deleteUnassignedUpload,
    addPage,
  } = useStudio();

  const [dragActive, setDragActive] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, CardDraftState>>({});
  const [itemToDelete, setItemToDelete] = useState<UnassignedUpload | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const sortedPages = useMemo(() => {
    if (!state) return [];
    return [...state.pages].sort((a, b) => a.pageNumber - b.pageNumber);
  }, [state]);

  if (!state) return null;

  const firstPageId = sortedPages[0]?.id ?? '';

  const getDraft = (item: UnassignedUpload): CardDraftState => {
    return drafts[item.id] ?? getDefaultDraft(item, firstPageId);
  };

  const patchDraft = (item: UnassignedUpload, patch: Partial<CardDraftState>) => {
    setDrafts((prev) => {
      const base = prev[item.id] ?? getDefaultDraft(item, firstPageId);
      return {
        ...prev,
        [item.id]: { ...base, ...patch },
      };
    });
  };

  const handleFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    const { added, errors } = await uploadFilesToUnassigned(files);
    if (errors.length > 0) {
      setUploadNotice(`Added ${added} image(s). ${errors.join(' ')}`);
    } else {
      setUploadNotice(`Added ${added} original image(s) to Unassigned Uploads.`);
    }
  };

  const handleAssignExisting = async (item: UnassignedUpload) => {
    const draft = getDraft(item);
    if (!draft.targetAssetId) return;
    const targetAsset = state.assets.find((a) => a.id === draft.targetAssetId);
    await assignUnassignedToAsset(
      item.id,
      draft.targetAssetId,
      draft.replaceMode,
      draft.crossRefPageIds
    );
    if (targetAsset) {
      const refNote =
        draft.crossRefPageIds.length > 0
          ? ` (cross-referenced with ${draft.crossRefPageIds.length} additional page${draft.crossRefPageIds.length === 1 ? '' : 's'})`
          : '';
      setUploadNotice(
        draft.replaceMode === 'add_option' && targetAsset.image
          ? `Added "${item.title}" as an option for "${targetAsset.name}"${refNote}.`
          : `Assigned "${item.title}" to "${targetAsset.name}"${refNote}.`
      );
    }
  };

  const handleCreateAndAssign = async (item: UnassignedUpload) => {
    const draft = getDraft(item);
    const trimmedName = draft.newName.trim();
    if (!trimmedName || !draft.primaryPageId) return;

    const primaryPage = state.pages.find((p) => p.id === draft.primaryPageId);
    await createAndAssignFromUnassigned({
      unassignedId: item.id,
      newName: trimmedName,
      primaryPageId: draft.primaryPageId,
      crossReferencePageIds: draft.crossRefPageIds,
      alsoAddOnCrossRefPages: draft.alsoAddOnCrossRefPages,
      notes: draft.notes,
    });

    const refCount = draft.crossRefPageIds.filter((pid) => pid !== draft.primaryPageId).length;
    const refText =
      refCount > 0
        ? ` and cross-referenced with ${refCount} other page${refCount === 1 ? '' : 's'}`
        : '';
    setUploadNotice(
      `Created "${trimmedName}" on Page ${String(primaryPage?.pageNumber ?? 0).padStart(2, '0')} (${primaryPage?.title ?? ''})${refText}.`
    );
  };

  const handleCreatePageForItem = (item: UnassignedUpload) => {
    const draft = getDraft(item);
    if (!draft.newPageTitle.trim()) return;
    const created: BookPage | null = addPage(
      draft.newPageTitle,
      draft.newPageTheme,
      draft.newPageDesc
    );
    if (created) {
      patchDraft(item, {
        primaryPageId: created.id,
        showNewPageForm: false,
        newPageTitle: '',
        newPageTheme: '',
        newPageDesc: '',
      });
      setUploadNotice(
        `Created Page ${String(created.pageNumber).padStart(2, '0')} – "${created.title}" and selected it.`
      );
    }
  };

  const toggleCrossRefPage = (item: UnassignedUpload, pageId: string) => {
    const draft = getDraft(item);
    const exists = draft.crossRefPageIds.includes(pageId);
    const next = exists
      ? draft.crossRefPageIds.filter((id) => id !== pageId)
      : [...draft.crossRefPageIds, pageId];
    patchDraft(item, { crossRefPageIds: next });
  };

  const handleDownload = async (item: UnassignedUpload) => {
    const blob = await getImageFile(item.image.fileId, item.image.githubPath);
    if (!blob) return;
    triggerBlobDownload(blob, item.image.fileName);
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-[#E6E0D4] rounded-xl p-6 space-y-5">
        <div>
          <h1 className="font-editorial text-2xl font-semibold text-[#1B3B2B]">
            Unassigned Uploads
          </h1>
          <p className="text-xs text-[#616763] mt-1">
            Drop artwork here, assign it to an existing checklist item, or create a brand-new illustration name and page with optional cross-references.
          </p>
        </div>

        {/* Dropzone */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            if (e.target.files) {
              handleFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            if (e.dataTransfer.files.length > 0) handleFiles(e.dataTransfer.files);
          }}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={`border border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors ${
            dragActive
              ? 'border-[#1B3B2B] bg-[#1B3B2B]/5'
              : 'border-[#D5CCB9] bg-[#FAF8F4] hover:border-[#B58938]'
          }`}
        >
          <UploadCloud className="w-7 h-7 text-[#A67C2E] mx-auto" />
          <p className="mt-2.5 text-sm font-semibold text-[#1F2421]">
            Drop finished illustrations here or click to browse
          </p>
          <p className="mt-1 text-xs text-[#616763]">
            Supports PNG, JPG, JPEG, and WEBP. Originals stay untouched in local cache; GitHub copies compress under 1.8MB.
          </p>
        </div>

        {uploadNotice && (
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-[#F3EFE6] border border-[#DFD8CA] rounded-lg text-xs text-[#1F2421]">
            <span>{uploadNotice}</span>
            <button
              type="button"
              onClick={() => setUploadNotice(null)}
              className="text-[#616763] hover:text-[#1F2421] font-medium shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}
      </section>

      {state.unassigned.length === 0 ? (
        <div className="bg-white border border-[#E6E0D4] rounded-xl p-12 text-center space-y-2">
          <Inbox className="w-8 h-8 text-[#8A8578] mx-auto" />
          <p className="text-sm font-semibold text-[#1F2421]">No unassigned artwork waiting</p>
          <p className="text-xs text-[#616763]">
            Any images uploaded above will wait here until you assign them to a book page or create a new item for them.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start">
          {state.unassigned.map((item) => {
            const draft = getDraft(item);
            const targetAsset = draft.targetAssetId
              ? state.assets.find((a) => a.id === draft.targetAssetId)
              : undefined;
            const existingTargetPage = targetAsset
              ? state.pages.find((p) => p.id === targetAsset.pageId)
              : undefined;
            const excludedPageId =
              draft.tab === 'existing' ? existingTargetPage?.id : draft.primaryPageId;
            const availableCrossRefPages = sortedPages.filter((p) => p.id !== excludedPageId);
            const selectedCrossRefCount = draft.crossRefPageIds.filter(
              (pid) => pid !== excludedPageId
            ).length;

            return (
              <div
                key={item.id}
                className="bg-white border border-[#E6E0D4] rounded-xl overflow-hidden flex flex-col"
              >
                <div
                  onClick={() =>
                    onOpenLightbox({
                      title: item.title,
                      subtitle: 'Unassigned Upload',
                      image: item.image,
                    })
                  }
                  className="group relative aspect-4/3 bg-[#F3EFE6] border-b border-[#ECE6DA] cursor-pointer overflow-hidden"
                >
                  <StoredImage
                    fileId={item.image.fileId}
                    alt={item.title}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-[#141715]/0 group-hover:bg-[#141715]/30 transition-colors flex items-center justify-center">
                    <span className="opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[#141715]/80 rounded-md">
                      <Maximize2 className="w-3 h-3" /> Preview
                    </span>
                  </div>
                </div>

                <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-[#1F2421] truncate">
                      {item.image.fileName}
                    </h3>
                    <p className="text-[11px] font-mono text-[#616763] tabular-nums mt-0.5">
                      {item.image.width > 0 ? `${item.image.width}×${item.image.height} · ` : ''}
                      {formatBytes(item.image.fileSize)}
                    </p>
                  </div>

                  {/* Mode Switch: Existing Item vs New Name / Page */}
                  <div className="space-y-2.5 pt-2.5 border-t border-[#F0ECE2]">
                    <div className="flex items-center gap-1 p-1 bg-[#EFEAE0] rounded-lg">
                      <button
                        type="button"
                        onClick={() => patchDraft(item, { tab: 'existing' })}
                        className={`flex-1 px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                          draft.tab === 'existing'
                            ? 'bg-white text-[#1B3B2B] shadow-xs'
                            : 'text-[#616763] hover:text-[#1F2421]'
                        }`}
                      >
                        Existing Item
                      </button>
                      <button
                        type="button"
                        onClick={() => patchDraft(item, { tab: 'new' })}
                        className={`flex-1 px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                          draft.tab === 'new'
                            ? 'bg-white text-[#1B3B2B] shadow-xs'
                            : 'text-[#616763] hover:text-[#1F2421]'
                        }`}
                      >
                        + New Name / Page
                      </button>
                    </div>

                    {draft.tab === 'existing' ? (
                      <div className="space-y-2">
                        <select
                          value={draft.targetAssetId}
                          onChange={(e) =>
                            patchDraft(item, { targetAssetId: e.target.value })
                          }
                          aria-label="Choose existing illustration"
                          className="w-full px-2.5 py-1.5 text-xs bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
                        >
                          <option value="">Choose a page &amp; illustration...</option>
                          {sortedPages.map((p) => {
                            const pageAssets = state.assets
                              .filter((a) => a.pageId === p.id)
                              .sort((a, b) => a.order - b.order);
                            return (
                              <optgroup
                                key={p.id}
                                label={`Page ${String(p.pageNumber).padStart(2, '0')} – ${p.title}`}
                              >
                                {pageAssets.map((a) => (
                                  <option key={a.id} value={a.id}>
                                    {a.name}{' '}
                                    {a.options.length > 0
                                      ? `(${a.options.length} ${a.options.length === 1 ? 'image' : 'options'})`
                                      : ''}
                                  </option>
                                ))}
                              </optgroup>
                            );
                          })}
                        </select>

                        {targetAsset?.image && (
                          <select
                            value={draft.replaceMode}
                            onChange={(e) =>
                              patchDraft(item, {
                                replaceMode: e.target.value as 'add_option' | 'archive' | 'discard',
                              })
                            }
                            className="w-full px-2.5 py-1.5 text-[11px] text-[#3F4541] bg-white border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
                          >
                            <option value="add_option">Add as additional option</option>
                            <option value="archive">Set as primary (keep existing as option)</option>
                            <option value="discard">Replace primary &amp; discard existing</option>
                          </select>
                        )}

                        {existingTargetPage && (
                          <button
                            type="button"
                            onClick={() => onOpenPage(existingTargetPage.id)}
                            className="text-[11px] text-[#1B3B2B] hover:underline block"
                          >
                            View Page {String(existingTargetPage.pageNumber).padStart(2, '0')}
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <div>
                          <label className="block text-[11px] font-medium text-[#4F5551] mb-1">
                            Illustration Name
                          </label>
                          <input
                            type="text"
                            value={draft.newName}
                            onChange={(e) => patchDraft(item, { newName: e.target.value })}
                            placeholder="e.g., Kobold"
                            className="w-full px-2.5 py-1.5 text-xs bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
                          />
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[11px] font-medium text-[#4F5551]">
                              Primary Page
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                patchDraft(item, { showNewPageForm: !draft.showNewPageForm })
                              }
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1B3B2B] hover:underline"
                            >
                              <BookPlus className="w-3 h-3 text-[#A67C2E]" />
                              {draft.showNewPageForm ? 'Cancel' : '+ New Page'}
                            </button>
                          </div>

                          <select
                            value={draft.primaryPageId}
                            onChange={(e) => patchDraft(item, { primaryPageId: e.target.value })}
                            aria-label="Primary Page"
                            className="w-full px-2.5 py-1.5 text-xs bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
                          >
                            {sortedPages.map((p) => (
                              <option key={p.id} value={p.id}>
                                Page {String(p.pageNumber).padStart(2, '0')} – {p.title}
                              </option>
                            ))}
                          </select>
                        </div>

                        {draft.showNewPageForm && (
                          <div className="p-2.5 bg-[#F7F4EC] border border-[#DFD8CA] rounded-lg space-y-2">
                            <p className="text-[11px] font-semibold text-[#1B3B2B]">
                              Create New Book Page
                            </p>
                            <input
                              type="text"
                              value={draft.newPageTitle}
                              onChange={(e) => patchDraft(item, { newPageTitle: e.target.value })}
                              placeholder="Page title (e.g., Kobolds & Caverns)"
                              className="w-full px-2 py-1 text-xs bg-white border border-[#DFD8CA] rounded-md focus:outline-none focus:border-[#1B3B2B]"
                            />
                            <input
                              type="text"
                              value={draft.newPageTheme}
                              onChange={(e) => patchDraft(item, { newPageTheme: e.target.value })}
                              placeholder="Theme (optional, e.g., Monsters & Creatures)"
                              className="w-full px-2 py-1 text-xs bg-white border border-[#DFD8CA] rounded-md focus:outline-none focus:border-[#1B3B2B]"
                            />
                            <button
                              type="button"
                              disabled={!draft.newPageTitle.trim()}
                              onClick={() => handleCreatePageForItem(item)}
                              className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#1B3B2B] hover:bg-[#142D20] disabled:opacity-40 rounded-md"
                            >
                              <Plus className="w-3 h-3" />
                              Create Page &amp; Select
                            </button>
                          </div>
                        )}

                        <div>
                          <input
                            type="text"
                            value={draft.notes}
                            onChange={(e) => patchDraft(item, { notes: e.target.value })}
                            placeholder="Optional notes or description..."
                            className="w-full px-2.5 py-1.5 text-xs bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
                          />
                        </div>
                      </div>
                    )}

                    {/* Optional Cross-Reference Pages Section (works for both tabs) */}
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => patchDraft(item, { showCrossRefs: !draft.showCrossRefs })}
                        className="w-full flex items-center justify-between text-[11px] font-medium text-[#4F5551] hover:text-[#1B3B2B] py-1"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Link2 className="w-3 h-3 text-[#A67C2E]" />
                          Cross-reference other pages (optional)
                          {selectedCrossRefCount > 0 && (
                            <span className="font-mono text-[#1B3B2B] font-semibold">
                              · {selectedCrossRefCount}
                            </span>
                          )}
                        </span>
                        {draft.showCrossRefs ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {draft.showCrossRefs && (
                        <div className="mt-1.5 p-2.5 bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg space-y-2">
                          <p className="text-[11px] text-[#616763] leading-snug">
                            Link this artwork to related pages too (not required if it belongs to one page only).
                          </p>
                          <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                            {availableCrossRefPages.map((p) => {
                              const checked = draft.crossRefPageIds.includes(p.id);
                              return (
                                <label
                                  key={p.id}
                                  className="flex items-center gap-2 text-[11px] text-[#1F2421] cursor-pointer py-0.5 hover:text-[#1B3B2B]"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleCrossRefPage(item, p.id)}
                                    className="w-3.5 h-3.5 rounded-sm accent-[#1B3B2B] shrink-0"
                                  />
                                  <span className="font-mono text-[#A67C2E] shrink-0">
                                    P{String(p.pageNumber).padStart(2, '0')}
                                  </span>
                                  <span className="truncate">{p.title}</span>
                                </label>
                              );
                            })}
                          </div>

                          {draft.tab === 'new' && selectedCrossRefCount > 0 && (
                            <label className="flex items-start gap-2 pt-1.5 border-t border-[#E6E0D4] text-[11px] text-[#3F4541] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={draft.alsoAddOnCrossRefPages}
                                onChange={(e) =>
                                  patchDraft(item, { alsoAddOnCrossRefPages: e.target.checked })
                                }
                                className="mt-0.5 w-3.5 h-3.5 rounded-sm accent-[#1B3B2B] shrink-0"
                              />
                              <span>
                                Also add as a full checklist item on those checked pages
                              </span>
                            </label>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 pt-1">
                      {draft.tab === 'existing' ? (
                        <button
                          type="button"
                          disabled={!draft.targetAssetId}
                          onClick={() => handleAssignExisting(item)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1B3B2B] hover:bg-[#142D20] disabled:opacity-40 rounded-lg transition-colors"
                        >
                          Assign Artwork
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!draft.newName.trim() || !draft.primaryPageId}
                          onClick={() => handleCreateAndAssign(item)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1B3B2B] hover:bg-[#142D20] disabled:opacity-40 rounded-lg transition-colors"
                        >
                          Create &amp; Assign
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDownload(item)}
                        aria-label="Download original"
                        className="p-1.5 text-[#1B3B2B] bg-[#FAF8F4] border border-[#DFD8CA] hover:border-[#1B3B2B] rounded-lg"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setItemToDelete(item)}
                        aria-label="Delete unassigned image"
                        className="p-1.5 text-[#9B2C2C] bg-[#FAF8F4] border border-[#DFD8CA] hover:border-[#9B2C2C] rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={Boolean(itemToDelete)}
        title="Delete Unassigned Image"
        message={
          itemToDelete
            ? `Permanently delete "${itemToDelete.image.fileName}" from Unassigned Uploads?`
            : ''
        }
        confirmLabel="Delete Image"
        destructive
        onCancel={() => setItemToDelete(null)}
        onConfirm={async () => {
          if (itemToDelete) {
            await deleteUnassignedUpload(itemToDelete.id);
            setItemToDelete(null);
          }
        }}
      />
    </div>
  );
}
