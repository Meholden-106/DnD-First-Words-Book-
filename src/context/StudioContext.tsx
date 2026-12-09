import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { invalidateCachedImageUrl } from '../hooks/useStoredImageUrl';
import {
  deleteGitHubImage,
  fetchGitHubStudioState,
  getGitHubStatus,
  saveGitHubStudioState,
  uploadImageToGitHub,
} from '../lib/githubApi';
import {
  compressImageForGitHub,
  computeSha256,
  getExtensionFromFile,
  isValidImageFile,
  readImageDimensions,
} from '../lib/imageUtils';
import {
  applyAnimalsMigration,
  deleteImageFile,
  getRegisteredGitHubPath,
  loadStudioState,
  normalizeStudioState,
  prefetchMissingGitHubImages,
  registerGitHubPathsFromState,
  resetStudioDatabase,
  saveImageFile,
  saveStudioState,
} from '../lib/storageDb';
import {
  AssetStatus,
  BookPage,
  BookProject,
  DuplicateMatch,
  ImageMetadata,
  ImageOption,
  IllustrationAsset,
  StudioState,
  UnassignedUpload,
} from '../types/book';

export type SaveIndicatorState = 'loading' | 'saving' | 'saved' | 'error';

export interface PendingUploadPrompt {
  type: 'duplicate' | 'replace';
  file: File;
  targetAssetId: string;
  targetAssetName: string;
  duplicateMatches?: DuplicateMatch[];
  skipDuplicateCheck?: boolean;
  skipCompression?: boolean;
}

interface UploadResult {
  status: 'uploaded' | 'needs_confirmation' | 'error';
  error?: string;
}

function toImageMetadata(option: ImageOption): ImageMetadata {
  return {
    fileId: option.fileId,
    fileName: option.fileName,
    mimeType: option.mimeType,
    fileSize: option.fileSize,
    width: option.width,
    height: option.height,
    sha256: option.sha256,
    uploadedAt: option.uploadedAt,
    githubPath: option.githubPath,
  };
}

export interface CreateAndAssignUnassignedParams {
  unassignedId: string;
  newName: string;
  primaryPageId: string;
  crossReferencePageIds?: string[];
  alsoAddOnCrossRefPages?: boolean;
  notes?: string;
}

export interface CreateAssetWithFileParams {
  pageId: string;
  name: string;
  file: File;
  crossReferencePageIds?: string[];
  alsoAddOnCrossRefPages?: boolean;
  notes?: string;
}

interface StudioContextValue {
  state: StudioState | null;
  loading: boolean;
  saveState: SaveIndicatorState;
  githubConfigured: boolean;
  githubRepo: string;
  lastError: string | null;
  clearError: () => void;
  retryGitHubSave: () => Promise<void>;
  pendingPrompt: PendingUploadPrompt | null;
  resolvePendingPrompt: (
    choice:
      | 'proceed_duplicate'
      | 'add_option'
      | 'archive_replace'
      | 'discard_replace'
      | 'cancel'
  ) => Promise<void>;
  uploadFileToAsset: (
    assetId: string,
    file: File,
    options?: {
      replaceMode?: 'archive' | 'discard' | 'add_option';
      skipDuplicateCheck?: boolean;
      skipCompression?: boolean;
      onProgress?: (pct: number) => void;
    }
  ) => Promise<UploadResult>;
  uploadMultipleFilesToAsset: (
    assetId: string,
    files: File[],
    onProgress?: (pct: number) => void
  ) => Promise<{ added: number; errors: string[] }>;
  createAssetWithFileOnPage: (params: CreateAssetWithFileParams) => Promise<UploadResult>;
  selectAssetOption: (assetId: string, optionId: string) => void;
  deleteAssetOption: (assetId: string, optionId: string) => Promise<void>;
  uploadFilesToUnassigned: (files: File[]) => Promise<{ added: number; errors: string[] }>;
  assignUnassignedToAsset: (
    unassignedId: string,
    targetAssetId: string,
    mode?: 'add_option' | 'archive' | 'discard',
    crossReferencePageIds?: string[]
  ) => Promise<void>;
  createAndAssignFromUnassigned: (params: CreateAndAssignUnassignedParams) => Promise<void>;
  deleteUnassignedUpload: (unassignedId: string) => Promise<void>;
  restoreArchivedVersion: (assetId: string, versionId: string) => Promise<void>;
  deleteArchivedVersion: (assetId: string, versionId: string) => Promise<void>;
  deleteAssetImage: (assetId: string) => Promise<void>;
  addPage: (title: string, theme: string, description?: string) => BookPage | null;
  addAsset: (
    pageId: string,
    name: string,
    crossReferencePageIds?: string[]
  ) => IllustrationAsset | null;
  renameAsset: (assetId: string, name: string) => void;
  deleteAsset: (assetId: string) => Promise<void>;
  updateAsset: (assetId: string, patch: Partial<IllustrationAsset>) => void;
  toggleAssetCompleted: (assetId: string) => void;
  updatePage: (pageId: string, patch: Partial<BookPage>) => void;
  reorderPages: (fromIndex: number, toIndex: number) => void;
  updateProject: (patch: Partial<BookProject>) => void;
  resetAllToDefaults: () => Promise<void>;
  findDuplicatesForHash: (sha256: string, excludeAssetId?: string) => DuplicateMatch[];
}

const StudioContext = createContext<StudioContextValue | null>(null);

function isFileIdReferenced(studioState: StudioState, fileId: string): boolean {
  for (const asset of studioState.assets) {
    if (asset.image?.fileId === fileId) return true;
    if (asset.options?.some((opt) => opt.fileId === fileId)) return true;
    if (asset.versions?.some((ver) => ver.fileId === fileId)) return true;
  }
  if (studioState.unassigned.some((u) => u.image.fileId === fileId)) return true;
  return false;
}

async function safeDeleteUnusedFileIds(
  nextState: StudioState,
  candidateFileIds: string[]
): Promise<void> {
  const uniqueIds = Array.from(new Set(candidateFileIds.filter(Boolean)));
  for (const fileId of uniqueIds) {
    if (!isFileIdReferenced(nextState, fileId)) {
      const githubPath = getRegisteredGitHubPath(fileId);
      invalidateCachedImageUrl(fileId);
      await deleteImageFile(fileId);
      if (githubPath) {
        deleteGitHubImage(githubPath).catch(() => undefined);
      }
    }
  }
}

export function StudioProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<StudioState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<SaveIndicatorState>('loading');
  const [githubConfigured, setGithubConfigured] = useState(true);
  const [githubRepo, setGithubRepo] = useState('Meholden-106/DnD-First-Words-Book-');
  const [lastError, setLastError] = useState<string | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<PendingUploadPrompt | null>(null);

  const stateRef = useRef<StudioState | null>(null);
  const githubShaRef = useRef<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const commitStateToGitHub = useCallback(async (targetState: StudioState) => {
    setSaveState('saving');
    try {
      const res = await saveGitHubStudioState(targetState, githubShaRef.current);
      githubShaRef.current = res.sha;
      setSaveState('saved');
      setGithubConfigured(true);
    } catch (err) {
      setSaveState('error');
      const msg = err instanceof Error ? err.message : 'Failed to save to GitHub.';
      setLastError(msg);
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    async function bootstrap() {
      const localCached = await loadStudioState();
      registerGitHubPathsFromState(localCached);

      try {
        const status = await getGitHubStatus();
        if (!mounted) return;
        setGithubConfigured(status.configured);
        setGithubRepo(status.repo);

        if (!status.configured) {
          setState(localCached);
          stateRef.current = localCached;
          setLoading(false);
          setSaveState('error');
          setLastError('GitHub token secret (DND) is not set on the server. Using local IndexedDB cache.');
          return;
        }

        const remote = await fetchGitHubStudioState();
        if (!mounted) return;

        if (remote.exists && remote.state) {
          const hydrated = normalizeStudioState(applyAnimalsMigration(remote.state));
          registerGitHubPathsFromState(hydrated);
          await saveStudioState(hydrated);
          githubShaRef.current = remote.sha;
          if (!mounted) return;
          setState(hydrated);
          stateRef.current = hydrated;
          setLoading(false);
          setSaveState('saved');
          prefetchMissingGitHubImages(hydrated).catch(() => undefined);
        } else {
          // Initialize studio-state.json on GitHub with local/default catalog
          setState(localCached);
          stateRef.current = localCached;
          setLoading(false);
          await commitStateToGitHub(localCached);
        }
      } catch (err) {
        if (!mounted) return;
        setState(localCached);
        stateRef.current = localCached;
        setLoading(false);
        setSaveState('error');
        setLastError(
          err instanceof Error ? err.message : 'Unable to reach GitHub repository.'
        );
      }
    }

    bootstrap().catch((err) => {
      if (!mounted) return;
      setLastError(err instanceof Error ? err.message : 'Unable to load studio workspace.');
      setLoading(false);
      setSaveState('error');
    });

    return () => {
      mounted = false;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [commitStateToGitHub]);

  const persistState = useCallback(
    (nextState: StudioState, immediate = false) => {
      registerGitHubPathsFromState(nextState);
      setState(nextState);
      stateRef.current = nextState;
      setSaveState('saving');

      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      // Always update local IndexedDB cache immediately
      saveStudioState(nextState).catch(() => undefined);

      const doRemoteSave = () => {
        const latest = stateRef.current ?? nextState;
        commitStateToGitHub(latest).catch(() => undefined);
      };

      if (immediate) {
        doRemoteSave();
      } else {
        saveTimerRef.current = window.setTimeout(doRemoteSave, 650);
      }
    },
    [commitStateToGitHub]
  );

  const retryGitHubSave = useCallback(async () => {
    const current = stateRef.current;
    if (!current) return;
    setLastError(null);
    await commitStateToGitHub(current);
  }, [commitStateToGitHub]);

  const clearError = useCallback(() => setLastError(null), []);

  const findDuplicatesForHash = useCallback(
    (sha256: string, excludeAssetId?: string): DuplicateMatch[] => {
      const current = stateRef.current;
      if (!current) return [];
      const pageMap = new Map(current.pages.map((p) => [p.id, p]));
      const matches: DuplicateMatch[] = [];

      for (const asset of current.assets) {
        if (asset.id === excludeAssetId) continue;
        const hasMatch =
          asset.options?.some((opt) => opt.sha256 === sha256) ||
          (asset.image && asset.image.sha256 === sha256);
        if (hasMatch) {
          const page = pageMap.get(asset.pageId);
          matches.push({
            assetId: asset.id,
            assetName: asset.name,
            pageNumber: page?.pageNumber ?? 0,
            pageTitle: page?.title ?? 'Unknown Page',
          });
        }
      }
      return matches;
    },
    []
  );

  const uploadFileToAsset = useCallback(
    async (
      assetId: string,
      file: File,
      options?: {
        replaceMode?: 'archive' | 'discard' | 'add_option';
        skipDuplicateCheck?: boolean;
        skipCompression?: boolean;
        onProgress?: (pct: number) => void;
      }
    ): Promise<UploadResult> => {
      const current = stateRef.current;
      if (!current) return { status: 'error', error: 'Studio is still loading.' };

      const targetAsset = current.assets.find((a) => a.id === assetId);
      if (!targetAsset) return { status: 'error', error: 'Illustration item not found.' };

      if (!isValidImageFile(file)) {
        return {
          status: 'error',
          error: `"${file.name}" is not a supported image. Please upload PNG, JPG, JPEG, or WEBP.`,
        };
      }

      options?.onProgress?.(15);

      let uploadFile = file;
      let width = 0;
      let height = 0;
      let sha256 = '';
      let ext = 'webp';

      if (options?.skipCompression) {
        const [dims, hash] = await Promise.all([
          readImageDimensions(file),
          computeSha256(file),
        ]);
        uploadFile = file;
        width = dims.width;
        height = dims.height;
        sha256 = hash;
        ext = getExtensionFromFile(file.name, file.type);
      } else {
        const compressed = await compressImageForGitHub(file);
        uploadFile = compressed.file;
        width = compressed.width;
        height = compressed.height;
        sha256 = compressed.sha256;
        ext = compressed.ext;
      }
      options?.onProgress?.(40);

      if (!options?.skipDuplicateCheck) {
        const dupes = findDuplicatesForHash(sha256, assetId);
        if (dupes.length > 0) {
          setPendingPrompt({
            type: 'duplicate',
            file: uploadFile,
            targetAssetId: assetId,
            targetAssetName: targetAsset.name,
            duplicateMatches: dupes,
            skipCompression: true,
          });
          return { status: 'needs_confirmation' };
        }
      }

      if (targetAsset.image && !options?.replaceMode) {
        setPendingPrompt({
          type: 'replace',
          file: uploadFile,
          targetAssetId: assetId,
          targetAssetName: targetAsset.name,
          skipDuplicateCheck: true,
          skipCompression: true,
        });
        return { status: 'needs_confirmation' };
      }

      options?.onProgress?.(60);

      let githubUpload;
      try {
        githubUpload = await uploadImageToGitHub({
          file: uploadFile,
          pageId: targetAsset.pageId,
          assetId: targetAsset.id,
          assetName: targetAsset.name,
          ext,
        });
      } catch (err) {
        return {
          status: 'error',
          error: err instanceof Error ? err.message : 'Failed to upload image to GitHub.',
        };
      }

      options?.onProgress?.(85);

      const fileId = `img_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      await saveImageFile(fileId, uploadFile);
      options?.onProgress?.(95);

      const now = new Date().toISOString();
      const optionId = `opt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const newOption: ImageOption = {
        optionId,
        fileId,
        fileName: uploadFile.name,
        mimeType: uploadFile.type || githubUpload.mimeType,
        fileSize: uploadFile.size,
        width,
        height,
        sha256,
        uploadedAt: now,
        addedAt: now,
        githubPath: githubUpload.repoPath,
      };

      const latestState = stateRef.current ?? current;
      const latestTarget = latestState.assets.find((a) => a.id === assetId) ?? targetAsset;
      let nextOptions = [...(latestTarget.options ?? [])];
      let nextSelectedOptionId = latestTarget.selectedOptionId;
      let nextPrimaryImage = latestTarget.image;
      let nextStatus: AssetStatus = latestTarget.status;
      let nextCompleted = latestTarget.completed;

      let candidateDeleteFileIds: string[] = [];

      if (!latestTarget.image) {
        // First image added to this requirement becomes the primary selection
        nextOptions = [newOption, ...nextOptions];
        nextSelectedOptionId = optionId;
        nextPrimaryImage = toImageMetadata(newOption);
        nextStatus = 'uploaded';
        nextCompleted = false;
      } else if (options?.replaceMode === 'add_option') {
        // Append as alternate option without disturbing existing primary selection
        nextOptions = [...nextOptions, newOption];
      } else if (options?.replaceMode === 'discard') {
        const oldPrimaryId = latestTarget.selectedOptionId;
        const oldPrimaryFileId = latestTarget.image.fileId;
        candidateDeleteFileIds = [oldPrimaryFileId];
        nextOptions = nextOptions.filter(
          (opt) => opt.optionId !== oldPrimaryId && opt.fileId !== oldPrimaryFileId
        );
        nextOptions = [newOption, ...nextOptions];
        nextSelectedOptionId = optionId;
        nextPrimaryImage = toImageMetadata(newOption);
        nextStatus = 'uploaded';
        nextCompleted = false;
      } else {
        // 'archive': keep previous primary as an option and set the new image as primary
        nextOptions = [newOption, ...nextOptions];
        nextSelectedOptionId = optionId;
        nextPrimaryImage = toImageMetadata(newOption);
        nextStatus = 'uploaded';
        nextCompleted = false;
      }

      const nextAssets = latestState.assets.map((asset) => {
        if (asset.id !== assetId) return asset;
        return {
          ...asset,
          image: nextPrimaryImage,
          options: nextOptions,
          selectedOptionId: nextSelectedOptionId,
          versions: [],
          status: nextStatus,
          completed: nextCompleted,
          updatedAt: now,
        };
      });

      const nextState: StudioState = {
        ...latestState,
        project: { ...latestState.project, updatedAt: now },
        assets: nextAssets,
      };

      persistState(nextState, true);
      if (candidateDeleteFileIds.length > 0) {
        await safeDeleteUnusedFileIds(nextState, candidateDeleteFileIds);
      }

      options?.onProgress?.(100);
      return { status: 'uploaded' };
    },
    [findDuplicatesForHash, persistState]
  );

  const uploadMultipleFilesToAsset = useCallback(
    async (
      assetId: string,
      files: File[],
      onProgress?: (pct: number) => void
    ): Promise<{ added: number; errors: string[] }> => {
      const errors: string[] = [];
      let added = 0;

      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        const currentAsset = stateRef.current?.assets.find((a) => a.id === assetId);
        const hasPrimary = Boolean(currentAsset?.image);

        const res = await uploadFileToAsset(assetId, file, {
          replaceMode: hasPrimary ? 'add_option' : undefined,
          skipDuplicateCheck: files.length > 1,
        });

        if (res.status === 'uploaded') {
          added += 1;
        } else if (res.status === 'error' && res.error) {
          errors.push(res.error);
        }

        onProgress?.(Math.round(((i + 1) / files.length) * 100));
      }

      return { added, errors };
    },
    [uploadFileToAsset]
  );

  const createAssetWithFileOnPage = useCallback(
    async ({
      pageId,
      name,
      file,
      crossReferencePageIds = [],
      alsoAddOnCrossRefPages = false,
      notes = '',
    }: CreateAssetWithFileParams): Promise<UploadResult> => {
      const current = stateRef.current;
      if (!current) return { status: 'error', error: 'Studio is still loading.' };
      const trimmedName = name.trim();
      if (!trimmedName) return { status: 'error', error: 'Please enter an illustration name.' };

      if (!isValidImageFile(file)) {
        return {
          status: 'error',
          error: `"${file.name}" is not a supported image. Please upload PNG, JPG, JPEG, or WEBP.`,
        };
      }

      const compressed = await compressImageForGitHub(file);
      const assetId = `${pageId}-asset-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      let githubUpload;
      try {
        githubUpload = await uploadImageToGitHub({
          file: compressed.file,
          pageId,
          assetId,
          assetName: trimmedName,
          ext: compressed.ext,
        });
      } catch (err) {
        return {
          status: 'error',
          error: err instanceof Error ? err.message : 'Failed to upload image to GitHub.',
        };
      }

      const fileId = `img_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      await saveImageFile(fileId, compressed.file);

      const now = new Date().toISOString();
      const cleanedCrossRefs = Array.from(
        new Set(crossReferencePageIds.filter((pid) => pid && pid !== pageId))
      );
      const targetPageIds = alsoAddOnCrossRefPages
        ? [pageId, ...cleanedCrossRefs]
        : [pageId];

      const latestState = stateRef.current ?? current;
      const allPageSet = new Set(targetPageIds.concat(cleanedCrossRefs));
      const newAssets: IllustrationAsset[] = [];

      for (let i = 0; i < targetPageIds.length; i += 1) {
        const targetPid = targetPageIds[i];
        const existingOnPage = latestState.assets.filter((a) => a.pageId === targetPid);
        const maxOrder = existingOnPage.reduce((max, a) => Math.max(max, a.order), -1);
        const optionId = `opt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const imageMeta: ImageMetadata = {
          fileId,
          fileName: compressed.file.name,
          mimeType: compressed.mimeType,
          fileSize: compressed.file.size,
          width: compressed.width,
          height: compressed.height,
          sha256: compressed.sha256,
          uploadedAt: now,
          githubPath: githubUpload.repoPath,
        };
        const option: ImageOption = {
          ...imageMeta,
          optionId,
          addedAt: now,
        };

        const itemCrossRefs = Array.from(allPageSet).filter((pid) => pid !== targetPid);

        newAssets.push({
          id: i === 0 ? assetId : `${targetPid}-asset-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          pageId: targetPid,
          name: trimmedName,
          status: 'uploaded',
          completed: false,
          notes: notes.trim(),
          prompt: '',
          order: maxOrder + 1,
          image: imageMeta,
          options: [option],
          selectedOptionId: optionId,
          versions: [],
          crossReferencePageIds: itemCrossRefs,
          updatedAt: now,
        });
      }

      persistState(
        {
          ...latestState,
          project: { ...latestState.project, updatedAt: now },
          assets: [...latestState.assets, ...newAssets],
        },
        true
      );

      return { status: 'uploaded' };
    },
    [persistState]
  );

  const selectAssetOption = useCallback(
    (assetId: string, optionId: string) => {
      const current = stateRef.current;
      if (!current) return;
      const asset = current.assets.find((a) => a.id === assetId);
      if (!asset) return;
      const chosen = asset.options.find((o) => o.optionId === optionId);
      if (!chosen) return;

      const now = new Date().toISOString();
      const nextAssets = current.assets.map((a) => {
        if (a.id !== assetId) return a;
        return {
          ...a,
          image: toImageMetadata(chosen),
          selectedOptionId: chosen.optionId,
          status: (a.status === 'not_started' || a.status === 'in_progress'
            ? 'uploaded'
            : a.status) as AssetStatus,
          updatedAt: now,
        };
      });

      persistState(
        {
          ...current,
          project: { ...current.project, updatedAt: now },
          assets: nextAssets,
        },
        true
      );
    },
    [persistState]
  );

  const deleteAssetOption = useCallback(
    async (assetId: string, optionId: string) => {
      const current = stateRef.current;
      if (!current) return;
      const asset = current.assets.find((a) => a.id === assetId);
      if (!asset) return;
      const targetOption = asset.options.find((o) => o.optionId === optionId);
      if (!targetOption) return;

      const now = new Date().toISOString();
      const remaining = asset.options.filter((o) => o.optionId !== optionId);
      const wasPrimary =
        asset.selectedOptionId === optionId || asset.image?.fileId === targetOption.fileId;

      let nextSelectedId = asset.selectedOptionId;
      let nextImage = asset.image;
      let nextStatus = asset.status;
      let nextCompleted = asset.completed;

      if (wasPrimary) {
        if (remaining.length > 0) {
          nextSelectedId = remaining[0].optionId;
          nextImage = toImageMetadata(remaining[0]);
          if (nextStatus === 'approved') {
            nextStatus = 'uploaded';
            nextCompleted = false;
          }
        } else {
          nextSelectedId = null;
          nextImage = null;
          nextStatus = 'not_started';
          nextCompleted = false;
        }
      }

      const nextAssets = current.assets.map((a) => {
        if (a.id !== assetId) return a;
        return {
          ...a,
          image: nextImage,
          options: remaining,
          selectedOptionId: nextSelectedId,
          status: nextStatus,
          completed: nextCompleted,
          updatedAt: now,
        };
      });

      const nextState: StudioState = {
        ...current,
        project: { ...current.project, updatedAt: now },
        assets: nextAssets,
      };

      persistState(nextState, true);
      await safeDeleteUnusedFileIds(nextState, [targetOption.fileId]);
    },
    [persistState]
  );

  const resolvePendingPrompt = useCallback(
    async (
      choice:
        | 'proceed_duplicate'
        | 'add_option'
        | 'archive_replace'
        | 'discard_replace'
        | 'cancel'
    ) => {
      const prompt = pendingPrompt;
      setPendingPrompt(null);
      if (!prompt || choice === 'cancel') return;

      if (choice === 'proceed_duplicate') {
        await uploadFileToAsset(prompt.targetAssetId, prompt.file, {
          skipDuplicateCheck: true,
          skipCompression: prompt.skipCompression,
        });
        return;
      }

      if (choice === 'add_option') {
        await uploadFileToAsset(prompt.targetAssetId, prompt.file, {
          skipDuplicateCheck: true,
          skipCompression: prompt.skipCompression,
          replaceMode: 'add_option',
        });
        return;
      }

      if (choice === 'archive_replace') {
        await uploadFileToAsset(prompt.targetAssetId, prompt.file, {
          skipDuplicateCheck: true,
          skipCompression: prompt.skipCompression,
          replaceMode: 'archive',
        });
        return;
      }

      if (choice === 'discard_replace') {
        await uploadFileToAsset(prompt.targetAssetId, prompt.file, {
          skipDuplicateCheck: true,
          skipCompression: prompt.skipCompression,
          replaceMode: 'discard',
        });
      }
    },
    [pendingPrompt, uploadFileToAsset]
  );

  const uploadFilesToUnassigned = useCallback(
    async (files: File[]): Promise<{ added: number; errors: string[] }> => {
      const current = stateRef.current;
      if (!current) return { added: 0, errors: ['Studio is still loading.'] };

      const errors: string[] = [];
      const newItems: UnassignedUpload[] = [];
      const now = new Date().toISOString();

      for (const file of files) {
        if (!isValidImageFile(file)) {
          errors.push(`"${file.name}" skipped (only PNG, JPG, JPEG, WEBP supported).`);
          continue;
        }
        try {
          const compressed = await compressImageForGitHub(file);
          const cleanTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
          const unId = `un_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

          const githubUpload = await uploadImageToGitHub({
            file: compressed.file,
            pageId: 'unassigned',
            assetId: unId,
            assetName: cleanTitle || 'unassigned',
            ext: compressed.ext,
          });

          const fileId = `unassigned_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
          await saveImageFile(fileId, compressed.file);

          newItems.push({
            id: unId,
            title: cleanTitle || compressed.file.name,
            image: {
              fileId,
              fileName: compressed.file.name,
              mimeType: compressed.mimeType,
              fileSize: compressed.file.size,
              width: compressed.width,
              height: compressed.height,
              sha256: compressed.sha256,
              uploadedAt: now,
              githubPath: githubUpload.repoPath,
            },
            notes: '',
            createdAt: now,
          });
        } catch (err) {
          errors.push(
            `Failed to store "${file.name}": ${err instanceof Error ? err.message : 'Storage error'}`
          );
        }
      }

      if (newItems.length > 0) {
        const latest = stateRef.current ?? current;
        persistState(
          {
            ...latest,
            project: { ...latest.project, updatedAt: now },
            unassigned: [...newItems, ...latest.unassigned],
          },
          true
        );
      }

      return { added: newItems.length, errors };
    },
    [persistState]
  );

  const assignUnassignedToAsset = useCallback(
    async (
      unassignedId: string,
      targetAssetId: string,
      mode: 'add_option' | 'archive' | 'discard' = 'add_option',
      crossReferencePageIds?: string[]
    ) => {
      const current = stateRef.current;
      if (!current) return;
      const item = current.unassigned.find((u) => u.id === unassignedId);
      const target = current.assets.find((a) => a.id === targetAssetId);
      if (!item || !target) return;

      const now = new Date().toISOString();
      const optionId = `opt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const newOption: ImageOption = {
        ...item.image,
        optionId,
        addedAt: now,
      };

      let nextOptions = [...(target.options ?? [])];
      let nextSelectedId = target.selectedOptionId;
      let nextPrimary = target.image;
      let nextStatus = target.status;
      let nextCompleted = target.completed;
      let candidateDeleteFileIds: string[] = [];

      if (!target.image) {
        nextOptions = [newOption, ...nextOptions];
        nextSelectedId = optionId;
        nextPrimary = item.image;
        nextStatus = 'uploaded';
        nextCompleted = false;
      } else if (mode === 'add_option') {
        nextOptions = [...nextOptions, newOption];
      } else if (mode === 'discard') {
        candidateDeleteFileIds = [target.image.fileId];
        nextOptions = nextOptions.filter(
          (o) => o.optionId !== target.selectedOptionId && o.fileId !== target.image!.fileId
        );
        nextOptions = [newOption, ...nextOptions];
        nextSelectedId = optionId;
        nextPrimary = item.image;
        nextStatus = 'uploaded';
        nextCompleted = false;
      } else {
        // 'archive': keep previous as option & set new as primary
        nextOptions = [newOption, ...nextOptions];
        nextSelectedId = optionId;
        nextPrimary = item.image;
        nextStatus = 'uploaded';
        nextCompleted = false;
      }

      const mergedCrossRefs = crossReferencePageIds
        ? Array.from(
            new Set([
              ...(target.crossReferencePageIds ?? []),
              ...crossReferencePageIds.filter((pid) => pid && pid !== target.pageId),
            ])
          )
        : target.crossReferencePageIds;

      const nextAssets = current.assets.map((asset) => {
        if (asset.id !== targetAssetId) return asset;
        return {
          ...asset,
          image: nextPrimary,
          options: nextOptions,
          selectedOptionId: nextSelectedId,
          versions: [],
          status: nextStatus,
          completed: nextCompleted,
          crossReferencePageIds: mergedCrossRefs,
          notes: asset.notes || item.notes,
          updatedAt: now,
        };
      });

      const nextUnassigned = current.unassigned.filter((u) => u.id !== unassignedId);
      const nextState: StudioState = {
        ...current,
        project: { ...current.project, updatedAt: now },
        assets: nextAssets,
        unassigned: nextUnassigned,
      };

      persistState(nextState, true);
      if (candidateDeleteFileIds.length > 0) {
        await safeDeleteUnusedFileIds(nextState, candidateDeleteFileIds);
      }
    },
    [persistState]
  );

  const createAndAssignFromUnassigned = useCallback(
    async ({
      unassignedId,
      newName,
      primaryPageId,
      crossReferencePageIds = [],
      alsoAddOnCrossRefPages = false,
      notes = '',
    }: CreateAndAssignUnassignedParams) => {
      const current = stateRef.current;
      if (!current) return;
      const item = current.unassigned.find((u) => u.id === unassignedId);
      const trimmedName = newName.trim();
      if (!item || !trimmedName || !primaryPageId) return;

      const now = new Date().toISOString();
      const cleanedCrossRefs = Array.from(
        new Set(crossReferencePageIds.filter((pid) => pid && pid !== primaryPageId))
      );
      const targetPageIds = alsoAddOnCrossRefPages
        ? [primaryPageId, ...cleanedCrossRefs]
        : [primaryPageId];
      const allPageSet = new Set(targetPageIds.concat(cleanedCrossRefs));

      const createdAssets: IllustrationAsset[] = [];
      for (const targetPid of targetPageIds) {
        const existingOnPage = current.assets.filter((a) => a.pageId === targetPid);
        const maxOrder = existingOnPage.reduce((max, a) => Math.max(max, a.order), -1);
        const optionId = `opt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const option: ImageOption = {
          ...item.image,
          optionId,
          addedAt: now,
        };

        createdAssets.push({
          id: `${targetPid}-asset-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          pageId: targetPid,
          name: trimmedName,
          status: 'uploaded',
          completed: false,
          notes: notes.trim() || item.notes,
          prompt: '',
          order: maxOrder + 1,
          image: item.image,
          options: [option],
          selectedOptionId: optionId,
          versions: [],
          crossReferencePageIds: Array.from(allPageSet).filter((pid) => pid !== targetPid),
          updatedAt: now,
        });
      }

      persistState(
        {
          ...current,
          project: { ...current.project, updatedAt: now },
          assets: [...current.assets, ...createdAssets],
          unassigned: current.unassigned.filter((u) => u.id !== unassignedId),
        },
        true
      );
    },
    [persistState]
  );

  const deleteUnassignedUpload = useCallback(
    async (unassignedId: string) => {
      const current = stateRef.current;
      if (!current) return;
      const item = current.unassigned.find((u) => u.id === unassignedId);
      if (!item) return;

      const now = new Date().toISOString();
      const nextState: StudioState = {
        ...current,
        project: { ...current.project, updatedAt: now },
        unassigned: current.unassigned.filter((u) => u.id !== unassignedId),
      };

      persistState(nextState, true);
      await safeDeleteUnusedFileIds(nextState, [item.image.fileId]);
    },
    [persistState]
  );

  const restoreArchivedVersion = useCallback(
    async (assetId: string, versionId: string) => {
      selectAssetOption(assetId, versionId);
    },
    [selectAssetOption]
  );

  const deleteArchivedVersion = useCallback(
    async (assetId: string, versionId: string) => {
      await deleteAssetOption(assetId, versionId);
    },
    [deleteAssetOption]
  );

  const deleteAssetImage = useCallback(
    async (assetId: string) => {
      const current = stateRef.current;
      if (!current) return;
      const asset = current.assets.find((a) => a.id === assetId);
      if (!asset || !asset.image) return;

      const primaryOption =
        asset.options.find((o) => o.optionId === asset.selectedOptionId) ??
        asset.options.find((o) => o.fileId === asset.image!.fileId);

      if (primaryOption) {
        await deleteAssetOption(assetId, primaryOption.optionId);
      } else {
        const oldFileId = asset.image.fileId;
        const now = new Date().toISOString();
        const nextState: StudioState = {
          ...current,
          project: { ...current.project, updatedAt: now },
          assets: current.assets.map((a) =>
            a.id === assetId
              ? {
                  ...a,
                  image: null,
                  selectedOptionId: null,
                  status: 'not_started',
                  completed: false,
                  updatedAt: now,
                }
              : a
          ),
        };
        persistState(nextState, true);
        await safeDeleteUnusedFileIds(nextState, [oldFileId]);
      }
    },
    [deleteAssetOption, persistState]
  );

  const addPage = useCallback(
    (title: string, theme: string, description = ''): BookPage | null => {
      const current = stateRef.current;
      const trimmedTitle = title.trim();
      if (!current || !trimmedTitle) return null;
      const now = new Date().toISOString();
      const maxPageNum = current.pages.reduce((max, p) => Math.max(max, p.pageNumber), 0);
      const newPage: BookPage = {
        id: `page-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        pageNumber: maxPageNum + 1,
        title: trimmedTitle,
        theme: theme.trim() || trimmedTitle,
        description: description.trim(),
        notes: '',
        updatedAt: now,
      };

      persistState(
        {
          ...current,
          project: { ...current.project, updatedAt: now },
          pages: [...current.pages, newPage],
        },
        true
      );
      return newPage;
    },
    [persistState]
  );

  const addAsset = useCallback(
    (pageId: string, name: string, crossReferencePageIds: string[] = []): IllustrationAsset | null => {
      const current = stateRef.current;
      if (!current || !name.trim()) return null;
      const now = new Date().toISOString();
      const pageAssets = current.assets.filter((a) => a.pageId === pageId);
      const maxOrder = pageAssets.reduce((max, a) => Math.max(max, a.order), -1);

      const newAsset: IllustrationAsset = {
        id: `${pageId}-asset-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        pageId,
        name: name.trim(),
        status: 'not_started',
        completed: false,
        notes: '',
        prompt: '',
        order: maxOrder + 1,
        image: null,
        options: [],
        selectedOptionId: null,
        versions: [],
        crossReferencePageIds: Array.from(
          new Set(crossReferencePageIds.filter((pid) => pid && pid !== pageId))
        ),
        updatedAt: now,
      };

      persistState(
        {
          ...current,
          project: { ...current.project, updatedAt: now },
          assets: [...current.assets, newAsset],
        },
        true
      );
      return newAsset;
    },
    [persistState]
  );

  const renameAsset = useCallback(
    (assetId: string, name: string) => {
      const current = stateRef.current;
      if (!current || !name.trim()) return;
      const now = new Date().toISOString();
      persistState(
        {
          ...current,
          project: { ...current.project, updatedAt: now },
          assets: current.assets.map((a) =>
            a.id === assetId ? { ...a, name: name.trim(), updatedAt: now } : a
          ),
        },
        true
      );
    },
    [persistState]
  );

  const deleteAsset = useCallback(
    async (assetId: string) => {
      const current = stateRef.current;
      if (!current) return;
      const asset = current.assets.find((a) => a.id === assetId);
      if (!asset) return;

      const fileIdsToDelete: string[] = [];
      if (asset.image) fileIdsToDelete.push(asset.image.fileId);
      for (const opt of asset.options ?? []) fileIdsToDelete.push(opt.fileId);
      for (const ver of asset.versions ?? []) fileIdsToDelete.push(ver.fileId);

      const now = new Date().toISOString();
      const nextState: StudioState = {
        ...current,
        project: { ...current.project, updatedAt: now },
        assets: current.assets.filter((a) => a.id !== assetId),
      };

      persistState(nextState, true);
      await safeDeleteUnusedFileIds(nextState, fileIdsToDelete);
    },
    [persistState]
  );

  const updateAsset = useCallback(
    (assetId: string, patch: Partial<IllustrationAsset>) => {
      const current = stateRef.current;
      if (!current) return;
      const now = new Date().toISOString();
      const nextAssets = current.assets.map((a) => {
        if (a.id !== assetId) return a;
        const merged = { ...a, ...patch, updatedAt: now };
        if (patch.status !== undefined && patch.completed === undefined) {
          merged.completed = patch.status === 'approved';
        }
        return merged;
      });

      persistState({
        ...current,
        project: { ...current.project, updatedAt: now },
        assets: nextAssets,
      });
    },
    [persistState]
  );

  const toggleAssetCompleted = useCallback(
    (assetId: string) => {
      const current = stateRef.current;
      if (!current) return;
      const now = new Date().toISOString();
      const nextAssets = current.assets.map((a) => {
        if (a.id !== assetId) return a;
        const nextCompleted = !a.completed;
        const nextStatus: AssetStatus = nextCompleted
          ? 'approved'
          : a.image
            ? 'uploaded'
            : 'in_progress';
        return {
          ...a,
          completed: nextCompleted,
          status: nextStatus,
          updatedAt: now,
        };
      });

      persistState(
        {
          ...current,
          project: { ...current.project, updatedAt: now },
          assets: nextAssets,
        },
        true
      );
    },
    [persistState]
  );

  const updatePage = useCallback(
    (pageId: string, patch: Partial<BookPage>) => {
      const current = stateRef.current;
      if (!current) return;
      const now = new Date().toISOString();
      persistState({
        ...current,
        project: { ...current.project, updatedAt: now },
        pages: current.pages.map((p) =>
          p.id === pageId ? { ...p, ...patch, updatedAt: now } : p
        ),
      });
    },
    [persistState]
  );

  const reorderPages = useCallback(
    (fromIndex: number, toIndex: number) => {
      const current = stateRef.current;
      if (!current) return;
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= current.pages.length ||
        toIndex >= current.pages.length
      ) {
        return;
      }

      const sorted = [...current.pages].sort((a, b) => a.pageNumber - b.pageNumber);
      const [moved] = sorted.splice(fromIndex, 1);
      sorted.splice(toIndex, 0, moved);

      const now = new Date().toISOString();
      const renumbered = sorted.map((p, idx) => ({
        ...p,
        pageNumber: idx + 1,
        updatedAt: now,
      }));

      persistState(
        {
          ...current,
          project: { ...current.project, updatedAt: now },
          pages: renumbered,
        },
        true
      );
    },
    [persistState]
  );

  const updateProject = useCallback(
    (patch: Partial<BookProject>) => {
      const current = stateRef.current;
      if (!current) return;
      const now = new Date().toISOString();
      persistState({
        ...current,
        project: { ...current.project, ...patch, updatedAt: now },
      });
    },
    [persistState]
  );

  const resetAllToDefaults = useCallback(async () => {
    const current = stateRef.current;
    if (current) {
      for (const a of current.assets) {
        if (a.image) invalidateCachedImageUrl(a.image.fileId);
        for (const opt of a.options ?? []) invalidateCachedImageUrl(opt.fileId);
        for (const v of a.versions ?? []) invalidateCachedImageUrl(v.fileId);
      }
      for (const u of current.unassigned) {
        invalidateCachedImageUrl(u.image.fileId);
      }
    }
    const fresh = await resetStudioDatabase();
    registerGitHubPathsFromState(fresh);
    setState(fresh);
    stateRef.current = fresh;
    await commitStateToGitHub(fresh);
  }, [commitStateToGitHub]);

  return (
    <StudioContext.Provider
      value={{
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
        uploadFileToAsset,
        uploadMultipleFilesToAsset,
        createAssetWithFileOnPage,
        selectAssetOption,
        deleteAssetOption,
        uploadFilesToUnassigned,
        assignUnassignedToAsset,
        createAndAssignFromUnassigned,
        deleteUnassignedUpload,
        restoreArchivedVersion,
        deleteArchivedVersion,
        deleteAssetImage,
        addPage,
        addAsset,
        renameAsset,
        deleteAsset,
        updateAsset,
        toggleAssetCompleted,
        updatePage,
        reorderPages,
        updateProject,
        resetAllToDefaults,
        findDuplicatesForHash,
      }}
    >
      {children}
    </StudioContext.Provider>
  );
}

export function useStudio() {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error('useStudio must be used inside StudioProvider');
  return ctx;
}
