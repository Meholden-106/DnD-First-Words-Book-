import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { invalidateCachedImageUrl } from '../hooks/useStoredImageUrl';
import {
  deleteGitHubImage,
  fetchGitHubStudioState,
  getGitHubStatus,
  GitHubRepoStatus,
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
  getCachedImageFile,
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
}

interface UploadResult {
  status: 'uploaded' | 'needs_confirmation' | 'error';
  error?: string;
}

function toImageMetadata(option: ImageOption): ImageMetadata {
  const repoPath = option.repoPath || option.githubPath;
  return {
    fileId: option.fileId,
    fileName: option.fileName,
    mimeType: option.mimeType,
    fileSize: option.fileSize,
    width: option.width,
    height: option.height,
    sha256: option.sha256,
    uploadedAt: option.uploadedAt,
    repoPath,
    githubPath: repoPath,
    unsynced: option.unsynced ?? !repoPath,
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
  githubStatusDetail: GitHubRepoStatus | null;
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

function isRepoPathReferenced(studioState: StudioState, repoPath: string): boolean {
  for (const asset of studioState.assets) {
    if ((asset.image?.repoPath || asset.image?.githubPath) === repoPath) return true;
    if (asset.options?.some((opt) => (opt.repoPath || opt.githubPath) === repoPath)) return true;
    if (asset.versions?.some((ver) => (ver.repoPath || ver.githubPath) === repoPath)) return true;
  }
  if (
    studioState.unassigned.some((u) => (u.image.repoPath || u.image.githubPath) === repoPath)
  ) {
    return true;
  }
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
      if (githubPath && !isRepoPathReferenced(nextState, githubPath)) {
        await deleteGitHubImage(githubPath).catch(() => undefined);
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
  const [githubStatusDetail, setGithubStatusDetail] = useState<GitHubRepoStatus | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<PendingUploadPrompt | null>(null);

  const stateRef = useRef<StudioState | null>(null);
  const githubShaRef = useRef<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const commitChainRef = useRef<Promise<void>>(Promise.resolve());
  const uploadedRepoPathsRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const syncPendingImagesToGitHub = useCallback(
    async (targetState: StudioState): Promise<StudioState> => {
      let workingState = targetState;
      let anyUpdated = false;

      const persistPartialProgress = (
        fileId: string,
        resolvedRepoPath: string
      ) => {
        const applyMeta = (m: ImageMetadata): ImageMetadata =>
          m.fileId === fileId
            ? {
                ...m,
                repoPath: resolvedRepoPath,
                githubPath: resolvedRepoPath,
                unsynced: false,
              }
            : m;

        const base = stateRef.current ?? workingState;
        const next: StudioState = {
          ...base,
          assets: base.assets.map((a) => ({
            ...a,
            image: a.image ? applyMeta(a.image) : null,
            options: (a.options ?? []).map((o) => ({ ...o, ...applyMeta(o) })),
          })),
          unassigned: base.unassigned.map((u) => ({
            ...u,
            image: applyMeta(u.image),
          })),
        };
        workingState = next;
        registerGitHubPathsFromState(next);
        setState(next);
        stateRef.current = next;
        saveStudioState(next).catch(() => undefined);
      };

      const ensureUploaded = async (
        meta: ImageMetadata,
        pageId: string,
        assetId: string,
        assetName: string,
        assetExistingHashes?: Map<string, string>
      ): Promise<ImageMetadata> => {
        const existingPath = meta.repoPath || meta.githubPath;
        // Never re-upload images that already have a synced repoPath
        if (existingPath && meta.unsynced !== true) {
          uploadedRepoPathsRef.current.set(meta.fileId, existingPath);
          return meta.repoPath === existingPath && meta.githubPath === existingPath
            ? meta
            : { ...meta, repoPath: existingPath, githubPath: existingPath, unsynced: false };
        }

        // Reuse already-uploaded repoPath on the same asset with the same SHA-256
        if (meta.sha256 && assetExistingHashes?.has(meta.sha256) && meta.unsynced !== true) {
          const matchedPath = assetExistingHashes.get(meta.sha256)!;
          uploadedRepoPathsRef.current.set(meta.fileId, matchedPath);
          anyUpdated = true;
          return {
            ...meta,
            repoPath: matchedPath,
            githubPath: matchedPath,
            unsynced: false,
          };
        }

        // Reuse session-uploaded path for the same fileId unless explicitly marked unsynced to overwrite
        const sessionPath = uploadedRepoPathsRef.current.get(meta.fileId);
        if (sessionPath && meta.unsynced !== true) {
          anyUpdated = true;
          return {
            ...meta,
            repoPath: sessionPath,
            githubPath: sessionPath,
            unsynced: false,
          };
        }

        const cachedBlob = await getCachedImageFile(meta.fileId);
        if (!cachedBlob) return meta;
        const originalFile = new File([cachedBlob], meta.fileName, {
          type: meta.mimeType || cachedBlob.type || 'image/jpeg',
        });
        const compressed = await compressImageForGitHub(originalFile);
        const uploaded = await uploadImageToGitHub({
          file: compressed.file,
          pageId,
          assetId,
          assetName,
          ext: compressed.ext,
          overwritePath: meta.unsynced && existingPath ? existingPath : undefined,
        });
        uploadedRepoPathsRef.current.set(meta.fileId, uploaded.repoPath);
        if (meta.sha256 && assetExistingHashes) {
          assetExistingHashes.set(meta.sha256, uploaded.repoPath);
        }
        anyUpdated = true;
        persistPartialProgress(meta.fileId, uploaded.repoPath);
        return {
          ...meta,
          repoPath: uploaded.repoPath,
          githubPath: uploaded.repoPath,
          unsynced: false,
        };
      };

      const nextAssets: IllustrationAsset[] = [];
      for (const asset of workingState.assets) {
        const assetSyncedHashes = new Map<string, string>();
        for (const opt of asset.options ?? []) {
          const p = opt.repoPath || opt.githubPath;
          if (opt.sha256 && p && opt.unsynced !== true) {
            assetSyncedHashes.set(opt.sha256, p);
          }
        }
        if (asset.image) {
          const p = asset.image.repoPath || asset.image.githubPath;
          if (asset.image.sha256 && p && asset.image.unsynced !== true) {
            assetSyncedHashes.set(asset.image.sha256, p);
          }
        }

        const nextOptions: ImageOption[] = [];
        for (const opt of asset.options ?? []) {
          const updatedOptMeta = await ensureUploaded(
            opt,
            asset.pageId,
            asset.id,
            asset.name,
            assetSyncedHashes
          );
          nextOptions.push({ ...opt, ...updatedOptMeta });
        }
        let nextPrimary = asset.image;
        if (nextPrimary) {
          const matchingOpt = nextOptions.find((o) => o.fileId === nextPrimary!.fileId);
          const matchingPath = matchingOpt?.repoPath || matchingOpt?.githubPath;
          if (matchingPath && matchingOpt?.unsynced !== true) {
            nextPrimary = {
              ...nextPrimary,
              repoPath: matchingPath,
              githubPath: matchingPath,
              unsynced: false,
            };
          } else {
            nextPrimary = await ensureUploaded(
              nextPrimary,
              asset.pageId,
              asset.id,
              asset.name,
              assetSyncedHashes
            );
          }
        }
        nextAssets.push({
          ...asset,
          image: nextPrimary,
          options: nextOptions,
        });
      }

      const nextUnassigned: UnassignedUpload[] = [];
      for (const item of workingState.unassigned) {
        const updatedImg = await ensureUploaded(
          item.image,
          'unassigned',
          item.id,
          item.title || 'unassigned'
        );
        nextUnassigned.push({ ...item, image: updatedImg });
      }

      if (!anyUpdated) return workingState;
      const synced: StudioState = {
        ...(stateRef.current ?? workingState),
        assets: nextAssets,
        unassigned: nextUnassigned,
      };
      registerGitHubPathsFromState(synced);
      setState(synced);
      stateRef.current = synced;
      saveStudioState(synced).catch(() => undefined);
      return synced;
    },
    []
  );

  const commitStateToGitHub = useCallback(
    (targetState: StudioState): Promise<void> => {
      const run = commitChainRef.current.then(async () => {
        setSaveState('saving');
        try {
          const latest = stateRef.current ?? targetState;
          const syncedState = await syncPendingImagesToGitHub(latest);
          const res = await saveGitHubStudioState(syncedState, githubShaRef.current);
          githubShaRef.current = res.sha;
          setSaveState('saved');
          setGithubConfigured(true);
          setLastError(null);
        } catch (err) {
          setSaveState('error');
          const msg = err instanceof Error ? err.message : 'Failed to save to GitHub.';
          setLastError(msg);
        }
      });
      commitChainRef.current = run.catch(() => undefined);
      return run;
    },
    [syncPendingImagesToGitHub]
  );

  useEffect(() => {
    let mounted = true;

    async function bootstrap() {
      const localCached = await loadStudioState();
      registerGitHubPathsFromState(localCached);

      try {
        const status = await getGitHubStatus();
        if (!mounted) return;
        const ready = Boolean(status.configured && status.repoAccessible && status.canWrite);
        setGithubStatusDetail(status);
        setGithubConfigured(ready);
        setGithubRepo(status.repo);

        if (!ready) {
          setState(localCached);
          stateRef.current = localCached;
          setLoading(false);
          setSaveState('error');
          setLastError(
            status.error ||
              (status.repoAccessible && !status.canWrite
                ? `GitHub token (DND) only has read access to ${status.repo}. Enable Contents: Read & Write permission.`
                : 'GitHub token secret (DND) is not configured for this repository. Using local IndexedDB cache.')
          );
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
    setSaveState('saving');
    setLastError(null);
    try {
      const status = await getGitHubStatus();
      const ready = Boolean(status.configured && status.repoAccessible && status.canWrite);
      setGithubStatusDetail(status);
      setGithubConfigured(ready);
      setGithubRepo(status.repo);
      if (!ready) {
        setSaveState('error');
        setLastError(
          status.error ||
            `GitHub repository ${status.repo} is not writable with the current DND token.`
        );
        return;
      }
    } catch {
      // Proceed to attempt direct save and report error if unreachable
    }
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

      let width = 0;
      let height = 0;
      let sha256 = '';

      try {
        const [dims, hash] = await Promise.all([
          readImageDimensions(file),
          computeSha256(file),
        ]);
        width = dims.width;
        height = dims.height;
        sha256 = hash;
      } catch (err) {
        return {
          status: 'error',
          error:
            err instanceof Error
              ? err.message
              : `Failed to read "${file.name}" for upload.`,
        };
      }
      options?.onProgress?.(35);

      // Skip uploading if this exact SHA-256 is already stored & synced for this asset
      const existingMatchingOption = (targetAsset.options ?? []).find(
        (opt) => opt.sha256 === sha256 && (opt.repoPath || opt.githubPath) && opt.unsynced !== true
      );
      const existingPrimaryMatch =
        targetAsset.image &&
        targetAsset.image.sha256 === sha256 &&
        (targetAsset.image.repoPath || targetAsset.image.githubPath) &&
        targetAsset.image.unsynced !== true
          ? targetAsset.image
          : null;

      if (existingMatchingOption || existingPrimaryMatch) {
        const matchedPath =
          existingMatchingOption?.repoPath ||
          existingMatchingOption?.githubPath ||
          existingPrimaryMatch?.repoPath ||
          existingPrimaryMatch?.githubPath;

        if (existingMatchingOption && options?.replaceMode !== 'add_option') {
          const now = new Date().toISOString();
          const nextAssets = (stateRef.current ?? current).assets.map((a) =>
            a.id === assetId
              ? {
                  ...a,
                  image: toImageMetadata(existingMatchingOption),
                  selectedOptionId: existingMatchingOption.optionId,
                  updatedAt: now,
                }
              : a
          );
          const nextState: StudioState = {
            ...(stateRef.current ?? current),
            project: { ...(stateRef.current ?? current).project, updatedAt: now },
            assets: nextAssets,
          };
          persistState(nextState, true);
        } else if (matchedPath) {
          uploadedRepoPathsRef.current.set(
            (existingMatchingOption ?? existingPrimaryMatch)!.fileId,
            matchedPath
          );
        }
        options?.onProgress?.(100);
        return { status: 'uploaded' };
      }

      if (!options?.skipDuplicateCheck) {
        const dupes = findDuplicatesForHash(sha256, assetId);
        if (dupes.length > 0) {
          setPendingPrompt({
            type: 'duplicate',
            file,
            targetAssetId: assetId,
            targetAssetName: targetAsset.name,
            duplicateMatches: dupes,
          });
          return { status: 'needs_confirmation' };
        }
      }

      if (targetAsset.image && !options?.replaceMode) {
        setPendingPrompt({
          type: 'replace',
          file,
          targetAssetId: assetId,
          targetAssetName: targetAsset.name,
          skipDuplicateCheck: true,
        });
        return { status: 'needs_confirmation' };
      }

      options?.onProgress?.(50);

      // Determine if replacing primary artwork should overwrite an existing repoPath
      let overwriteRepoPath: string | undefined;
      if (options?.replaceMode === 'discard' && targetAsset.image) {
        const oldPath = targetAsset.image.repoPath || targetAsset.image.githubPath;
        if (oldPath) {
          const sharedElsewhere = current.assets.some(
            (a) =>
              a.id !== assetId &&
              ((a.image?.repoPath || a.image?.githubPath) === oldPath ||
                a.options?.some((o) => (o.repoPath || o.githubPath) === oldPath))
          );
          const sharedInOtherOption = (targetAsset.options ?? []).some(
            (o) =>
              o.fileId !== targetAsset.image!.fileId &&
              (o.repoPath || o.githubPath) === oldPath
          );
          if (!sharedElsewhere && !sharedInOtherOption) {
            overwriteRepoPath = oldPath;
          }
        }
      }

      // Keep the original file untouched in local IndexedDB cache
      const fileId = `img_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      await saveImageFile(fileId, file);
      options?.onProgress?.(65);

      let githubPath: string | undefined = overwriteRepoPath;
      let unsynced = false;
      let githubError: string | null = null;
      try {
        const compressed = await compressImageForGitHub(file);
        options?.onProgress?.(80);
        const githubUpload = await uploadImageToGitHub({
          file: compressed.file,
          pageId: targetAsset.pageId,
          assetId: targetAsset.id,
          assetName: targetAsset.name,
          ext: compressed.ext,
          overwritePath: overwriteRepoPath,
        });
        githubPath = githubUpload.repoPath;
        uploadedRepoPathsRef.current.set(fileId, githubPath);
        unsynced = false;
      } catch (err) {
        unsynced = true;
        githubError =
          err instanceof Error
            ? err.message
            : `Failed to upload "${file.name}" to GitHub.`;
      }

      options?.onProgress?.(92);

      const now = new Date().toISOString();
      const optionId = `opt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const fallbackExt = getExtensionFromFile(file.name, file.type);
      const originalMime =
        file.type ||
        (fallbackExt === 'png'
          ? 'image/png'
          : fallbackExt === 'webp'
            ? 'image/webp'
            : 'image/jpeg');
      const newOption: ImageOption = {
        optionId,
        fileId,
        fileName: file.name,
        mimeType: originalMime,
        fileSize: file.size,
        width,
        height,
        sha256,
        uploadedAt: now,
        addedAt: now,
        repoPath: githubPath,
        githubPath,
        unsynced,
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

      if (githubError) {
        registerGitHubPathsFromState(nextState);
        setState(nextState);
        stateRef.current = nextState;
        saveStudioState(nextState).catch(() => undefined);
        setSaveState('error');
        setLastError(`Saved "${file.name}" locally, but GitHub sync failed: ${githubError}`);
      } else {
        persistState(nextState, true);
      }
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

      let dims = { width: 0, height: 0 };
      let sha256 = '';
      try {
        [dims, sha256] = await Promise.all([
          readImageDimensions(file),
          computeSha256(file),
        ]);
      } catch (err) {
        return {
          status: 'error',
          error:
            err instanceof Error
              ? err.message
              : `Failed to read "${file.name}" for upload.`,
        };
      }

      const assetId = `${pageId}-asset-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const fileId = `img_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      await saveImageFile(fileId, file);

      let githubPath: string | undefined;
      let githubError: string | null = null;
      try {
        const compressed = await compressImageForGitHub(file);
        const githubUpload = await uploadImageToGitHub({
          file: compressed.file,
          pageId,
          assetId,
          assetName: trimmedName,
          ext: compressed.ext,
        });
        githubPath = githubUpload.repoPath;
        uploadedRepoPathsRef.current.set(fileId, githubPath);
      } catch (err) {
        githubError =
          err instanceof Error
            ? err.message
            : `Failed to upload "${file.name}" to GitHub.`;
      }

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

      const fallbackExt = getExtensionFromFile(file.name, file.type);
      const originalMime =
        file.type ||
        (fallbackExt === 'png'
          ? 'image/png'
          : fallbackExt === 'webp'
            ? 'image/webp'
            : 'image/jpeg');

      for (let i = 0; i < targetPageIds.length; i += 1) {
        const targetPid = targetPageIds[i];
        const existingOnPage = latestState.assets.filter((a) => a.pageId === targetPid);
        const maxOrder = existingOnPage.reduce((max, a) => Math.max(max, a.order), -1);
        const optionId = `opt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const imageMeta: ImageMetadata = {
          fileId,
          fileName: file.name,
          mimeType: originalMime,
          fileSize: file.size,
          width: dims.width,
          height: dims.height,
          sha256,
          uploadedAt: now,
          repoPath: githubPath,
          githubPath,
          unsynced: !githubPath,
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

      const nextState: StudioState = {
        ...latestState,
        project: { ...latestState.project, updatedAt: now },
        assets: [...latestState.assets, ...newAssets],
      };

      if (githubError) {
        registerGitHubPathsFromState(nextState);
        setState(nextState);
        stateRef.current = nextState;
        saveStudioState(nextState).catch(() => undefined);
        setSaveState('error');
        setLastError(`Saved "${trimmedName}" locally, but GitHub sync failed: ${githubError}`);
      } else {
        persistState(nextState, true);
      }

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

      let res: UploadResult | undefined;
      if (choice === 'proceed_duplicate') {
        res = await uploadFileToAsset(prompt.targetAssetId, prompt.file, {
          skipDuplicateCheck: true,
        });
      } else if (choice === 'add_option') {
        res = await uploadFileToAsset(prompt.targetAssetId, prompt.file, {
          skipDuplicateCheck: true,
          replaceMode: 'add_option',
        });
      } else if (choice === 'archive_replace') {
        res = await uploadFileToAsset(prompt.targetAssetId, prompt.file, {
          skipDuplicateCheck: true,
          replaceMode: 'archive',
        });
      } else if (choice === 'discard_replace') {
        res = await uploadFileToAsset(prompt.targetAssetId, prompt.file, {
          skipDuplicateCheck: true,
          replaceMode: 'discard',
        });
      }

      if (res?.status === 'error' && res.error) {
        setLastError(res.error);
      }
    },
    [pendingPrompt, uploadFileToAsset]
  );

  const uploadFilesToUnassigned = useCallback(
    async (files: File[]): Promise<{ added: number; errors: string[] }> => {
      const current = stateRef.current;
      if (!current) return { added: 0, errors: ['Studio is still loading.'] };

      const errors: string[] = [];
      const githubErrors: string[] = [];
      const newItems: UnassignedUpload[] = [];
      const now = new Date().toISOString();

      for (const file of files) {
        if (!isValidImageFile(file)) {
          errors.push(`"${file.name}" skipped (only PNG, JPG, JPEG, WEBP supported).`);
          continue;
        }
        try {
          const [dims, sha256] = await Promise.all([
            readImageDimensions(file),
            computeSha256(file),
          ]);
          const cleanTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
          const unId = `un_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          const fileId = `unassigned_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

          // Keep original untouched in IndexedDB
          await saveImageFile(fileId, file);

          let githubPath: string | undefined;
          try {
            const compressed = await compressImageForGitHub(file);
            const githubUpload = await uploadImageToGitHub({
              file: compressed.file,
              pageId: 'unassigned',
              assetId: unId,
              assetName: cleanTitle || 'unassigned',
              ext: compressed.ext,
            });
            githubPath = githubUpload.repoPath;
            uploadedRepoPathsRef.current.set(fileId, githubPath);
          } catch (err) {
            githubErrors.push(
              err instanceof Error
                ? err.message
                : `Failed to upload "${file.name}" to GitHub.`
            );
          }

          const fallbackExt = getExtensionFromFile(file.name, file.type);
          const originalMime =
            file.type ||
            (fallbackExt === 'png'
              ? 'image/png'
              : fallbackExt === 'webp'
                ? 'image/webp'
                : 'image/jpeg');

          newItems.push({
            id: unId,
            title: cleanTitle || file.name,
            image: {
              fileId,
              fileName: file.name,
              mimeType: originalMime,
              fileSize: file.size,
              width: dims.width,
              height: dims.height,
              sha256,
              uploadedAt: now,
              repoPath: githubPath,
              githubPath,
              unsynced: !githubPath,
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
        const nextState: StudioState = {
          ...latest,
          project: { ...latest.project, updatedAt: now },
          unassigned: [...newItems, ...latest.unassigned],
        };
        if (githubErrors.length > 0) {
          registerGitHubPathsFromState(nextState);
          setState(nextState);
          stateRef.current = nextState;
          saveStudioState(nextState).catch(() => undefined);
          setSaveState('error');
          setLastError(`Saved locally, but GitHub sync failed: ${githubErrors[0]}`);
        } else {
          persistState(nextState, true);
        }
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
        githubStatusDetail,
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
