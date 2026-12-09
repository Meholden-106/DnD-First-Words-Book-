import { ANIMALS_FANTASY_CREATURES, createInitialStudioState } from '../data/defaultBook';
import { ImageMetadata, ImageOption, IllustrationAsset, StudioState } from '../types/book';
import { fetchGitHubImageBlob } from './githubApi';

const DB_NAME = 'ffw_book_planner_db';
const DB_VERSION = 1;
const STATE_STORE = 'studio_state';
const FILES_STORE = 'image_files';
const STATE_KEY = 'current_project';
const ANIMALS_MIGRATION_KEY = 'migration_animals_creatures_v1';

interface StoredFileRecord {
  id: string;
  blob: Blob;
  createdAt: string;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STATE_STORE)) {
        db.createObjectStore(STATE_STORE);
      }
      if (!db.objectStoreNames.contains(FILES_STORE)) {
        db.createObjectStore(FILES_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open local studio database.'));
  });
}

function normalizeImageMeta(meta: ImageMetadata): ImageMetadata {
  const repoPath = meta.repoPath || meta.githubPath;
  return {
    ...meta,
    repoPath,
    githubPath: repoPath,
    unsynced: repoPath ? Boolean(meta.unsynced) : true,
  };
}

function normalizeAssetOptions(asset: IllustrationAsset): IllustrationAsset {
  if (Array.isArray(asset.options)) {
    const normalizedOptions = asset.options.map((opt) => ({
      ...opt,
      ...normalizeImageMeta(opt),
    }));
    const normalizedImage = asset.image ? normalizeImageMeta(asset.image) : null;
    const normalizedVersions = Array.isArray(asset.versions)
      ? asset.versions.map((ver) => ({ ...ver, ...normalizeImageMeta(ver) }))
      : [];
    return {
      ...asset,
      image: normalizedImage,
      options: normalizedOptions,
      versions: normalizedVersions,
    };
  }
  const options: ImageOption[] = [];
  let selectedOptionId: string | null = null;

  if (asset.image) {
    const normalizedPrimary = normalizeImageMeta(asset.image);
    const primaryOptionId = `opt_${asset.image.fileId}`;
    options.push({
      ...normalizedPrimary,
      optionId: primaryOptionId,
      addedAt: asset.image.uploadedAt,
    });
    selectedOptionId = primaryOptionId;
  }

  if (Array.isArray(asset.versions)) {
    for (const ver of asset.versions) {
      const normalizedVer = normalizeImageMeta(ver);
      options.push({
        ...normalizedVer,
        optionId: ver.versionId,
        addedAt: ver.archivedAt,
      });
    }
  }

  return {
    ...asset,
    image: asset.image ? normalizeImageMeta(asset.image) : null,
    options,
    selectedOptionId,
    versions: [],
  };
}

export function normalizeStudioState(state: StudioState): StudioState {
  return {
    ...state,
    assets: state.assets.map(normalizeAssetOptions),
    unassigned: (state.unassigned ?? []).map((item) => ({
      ...item,
      image: normalizeImageMeta(item.image),
    })),
  };
}

export function applyAnimalsMigration(state: StudioState): StudioState {
  const animalsPage =
    state.pages.find((p) => p.id === 'page-04') ??
    state.pages.find((p) => p.title.toLowerCase() === 'animals');
  if (!animalsPage) return state;

  const existingAssets = state.assets.filter((a) => a.pageId === animalsPage.id);
  const existingNames = new Set(existingAssets.map((a) => a.name.trim().toLowerCase()));
  let maxOrder = existingAssets.reduce((max, a) => Math.max(max, a.order), -1);
  const now = new Date().toISOString();

  const additions: IllustrationAsset[] = [];
  for (const creature of ANIMALS_FANTASY_CREATURES) {
    if (existingNames.has(creature.name.toLowerCase())) continue;
    maxOrder += 1;
    additions.push({
      id: `${animalsPage.id}-asset-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      pageId: animalsPage.id,
      name: creature.name,
      status: 'not_started',
      completed: false,
      notes: creature.notes,
      prompt: '',
      order: maxOrder,
      image: null,
      options: [],
      selectedOptionId: null,
      versions: [],
      updatedAt: now,
    });
  }

  if (additions.length === 0) return state;

  return {
    ...state,
    project: { ...state.project, updatedAt: now },
    assets: [...state.assets, ...additions],
  };
}

export async function loadStudioState(): Promise<StudioState> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STATE_STORE, 'readwrite');
    const store = tx.objectStore(STATE_STORE);
    const getReq = store.get(STATE_KEY);
    const migReq = store.get(ANIMALS_MIGRATION_KEY);

    let loadedState: StudioState | undefined;
    let migDone = false;
    let settled = 0;

    const finalize = () => {
      settled += 1;
      if (settled < 2) return;

      if (!loadedState) {
        const initial = createInitialStudioState();
        store.put(initial, STATE_KEY);
        store.put(true, ANIMALS_MIGRATION_KEY);
        resolve(initial);
        return;
      }

      if (!migDone) {
        const migrated = normalizeStudioState(applyAnimalsMigration(loadedState));
        store.put(migrated, STATE_KEY);
        store.put(true, ANIMALS_MIGRATION_KEY);
        resolve(migrated);
        return;
      }

      resolve(normalizeStudioState(loadedState));
    };

    getReq.onsuccess = () => {
      loadedState = getReq.result as StudioState | undefined;
      finalize();
    };
    migReq.onsuccess = () => {
      migDone = Boolean(migReq.result);
      finalize();
    };
    getReq.onerror = () => reject(getReq.error ?? new Error('Failed to load studio state.'));
    migReq.onerror = () => reject(migReq.error ?? new Error('Failed to check migration state.'));
  });
}

export async function saveStudioState(state: StudioState): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STATE_STORE, 'readwrite');
    const store = tx.objectStore(STATE_STORE);
    const putReq = store.put(state, STATE_KEY);
    putReq.onsuccess = () => resolve();
    putReq.onerror = () => reject(putReq.error ?? new Error('Failed to save studio state.'));
  });
}

export async function saveImageFile(fileId: string, blob: Blob): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FILES_STORE, 'readwrite');
    const store = tx.objectStore(FILES_STORE);
    const record: StoredFileRecord = {
      id: fileId,
      blob,
      createdAt: new Date().toISOString(),
    };
    const req = store.put(record);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Failed to store image file.'));
  });
}

export async function getCachedImageFile(fileId: string): Promise<Blob | null> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FILES_STORE, 'readonly');
    const store = tx.objectStore(FILES_STORE);
    const req = store.get(fileId);
    req.onsuccess = () => {
      const record = req.result as StoredFileRecord | undefined;
      resolve(record ? record.blob : null);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to read image file.'));
  });
}

const inflightFetches = new Map<string, Promise<Blob | null>>();
const githubPathRegistry = new Map<string, string>();

export function registerGitHubPathsFromState(state: StudioState): void {
  for (const asset of state.assets) {
    const primaryPath = asset.image?.repoPath || asset.image?.githubPath;
    if (asset.image?.fileId && primaryPath) {
      githubPathRegistry.set(asset.image.fileId, primaryPath);
    }
    for (const opt of asset.options ?? []) {
      const optPath = opt.repoPath || opt.githubPath;
      if (opt.fileId && optPath) {
        githubPathRegistry.set(opt.fileId, optPath);
      }
    }
    for (const ver of asset.versions ?? []) {
      const verPath = ver.repoPath || ver.githubPath;
      if (ver.fileId && verPath) {
        githubPathRegistry.set(ver.fileId, verPath);
      }
    }
  }
  for (const item of state.unassigned) {
    const itemPath = item.image?.repoPath || item.image?.githubPath;
    if (item.image?.fileId && itemPath) {
      githubPathRegistry.set(item.image.fileId, itemPath);
    }
  }
}

export function getRegisteredGitHubPath(fileId: string): string | undefined {
  return githubPathRegistry.get(fileId);
}

export async function getImageFile(fileId: string, githubPath?: string): Promise<Blob | null> {
  const cached = await getCachedImageFile(fileId);
  if (cached) return cached;

  const resolvedPath = githubPath ?? githubPathRegistry.get(fileId);
  if (!resolvedPath) return null;

  const existingPromise = inflightFetches.get(fileId);
  if (existingPromise) return existingPromise;

  const fetchPromise = (async () => {
    try {
      let blob = await fetchGitHubImageBlob(resolvedPath).catch(() => null);
      if (!blob) {
        await new Promise((r) => setTimeout(r, 250));
        blob = await fetchGitHubImageBlob(resolvedPath);
      }
      if (blob) {
        await saveImageFile(fileId, blob);
      }
      return blob;
    } catch {
      return null;
    } finally {
      inflightFetches.delete(fileId);
    }
  })();

  inflightFetches.set(fileId, fetchPromise);
  return fetchPromise;
}

export async function prefetchMissingGitHubImages(state: StudioState): Promise<void> {
  registerGitHubPathsFromState(state);
  const targets = new Map<string, string>();

  for (const asset of state.assets) {
    const primaryPath = asset.image?.repoPath || asset.image?.githubPath;
    if (asset.image?.fileId && primaryPath) {
      targets.set(asset.image.fileId, primaryPath);
    }
  }
  for (const asset of state.assets) {
    for (const opt of asset.options ?? []) {
      const optPath = opt.repoPath || opt.githubPath;
      if (opt.fileId && optPath && !targets.has(opt.fileId)) {
        targets.set(opt.fileId, optPath);
      }
    }
  }
  for (const item of state.unassigned) {
    const itemPath = item.image?.repoPath || item.image?.githubPath;
    if (item.image?.fileId && itemPath && !targets.has(item.image.fileId)) {
      targets.set(item.image.fileId, itemPath);
    }
  }

  const entries = Array.from(targets.entries());
  const concurrency = 4;
  let cursor = 0;

  async function worker() {
    while (cursor < entries.length) {
      const index = cursor;
      cursor += 1;
      const [fileId, repoPath] = entries[index];
      const cached = await getCachedImageFile(fileId);
      if (!cached) {
        await getImageFile(fileId, repoPath);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, entries.length) }, worker));
}

export async function deleteImageFile(fileId: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FILES_STORE, 'readwrite');
    const store = tx.objectStore(FILES_STORE);
    const req = store.delete(fileId);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Failed to delete image file.'));
  });
}

export async function resetStudioDatabase(): Promise<StudioState> {
  const db = await openDatabase();
  const initial = createInitialStudioState();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STATE_STORE, FILES_STORE], 'readwrite');
    tx.objectStore(FILES_STORE).clear();
    const stateStore = tx.objectStore(STATE_STORE);
    stateStore.put(initial, STATE_KEY);
    stateStore.put(true, ANIMALS_MIGRATION_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to reset database.'));
  });
  return initial;
}

export async function getStorageEstimate(): Promise<{ usage: number; quota: number } | null> {
  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
    try {
      const estimate = await navigator.storage.estimate();
      if (typeof estimate.usage === 'number' && typeof estimate.quota === 'number') {
        return { usage: estimate.usage, quota: estimate.quota };
      }
    } catch {
      return null;
    }
  }
  return null;
}
