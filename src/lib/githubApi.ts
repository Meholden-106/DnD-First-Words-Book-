import { StudioState } from '../types/book';

export interface GitHubRepoStatus {
  configured: boolean;
  repoAccessible: boolean;
  canWrite: boolean;
  branchExists: boolean;
  repo: string;
  branch: string;
  statusCode?: number;
  error?: string;
}

export interface GitHubStateResponse {
  exists: boolean;
  state: StudioState | null;
  sha: string | null;
}

export interface GitHubImageUploadResponse {
  ok: boolean;
  repoPath: string;
  sha: string;
  size: number;
  mimeType: string;
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    return data?.error || fallback;
  } catch {
    return res.statusText || fallback;
  }
}

export async function getGitHubStatus(): Promise<GitHubRepoStatus> {
  const res = await fetch('/api/status');
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Failed to check GitHub connection status.'));
  }
  return (await res.json()) as GitHubRepoStatus;
}

export async function fetchGitHubStudioState(): Promise<GitHubStateResponse> {
  const res = await fetch('/api/studio-state');
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Failed to load studio-state.json from GitHub.'));
  }
  return (await res.json()) as GitHubStateResponse;
}

export async function saveGitHubStudioState(
  state: StudioState,
  sha?: string | null
): Promise<{ sha: string; updatedAt: string }> {
  const res = await fetch('/api/studio-state', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ state, sha: sha ?? undefined }),
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Failed to save studio-state.json to GitHub.'));
  }
  const data = (await res.json()) as { sha: string; updatedAt: string };
  return data;
}

export async function uploadImageToGitHub(params: {
  file: File;
  pageId: string;
  assetId: string;
  assetName: string;
  ext: string;
  overwritePath?: string;
}): Promise<GitHubImageUploadResponse> {
  const formData = new FormData();
  formData.append('file', params.file);
  formData.append('pageId', params.pageId);
  formData.append('assetId', params.assetId);
  formData.append('assetName', params.assetName);
  formData.append('ext', params.ext);
  if (params.overwritePath) {
    formData.append('overwritePath', params.overwritePath);
  }

  const res = await fetch('/api/upload-image', {
    method: 'POST',
    body: formData,
  });

  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Failed to upload artwork to GitHub.'));
  }

  return (await res.json()) as GitHubImageUploadResponse;
}

export async function fetchGitHubImageBlob(repoPath: string): Promise<Blob | null> {
  const res = await fetch(`/api/github-image?path=${encodeURIComponent(repoPath)}`);
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Failed to download artwork from GitHub.'));
  }
  return res.blob();
}

export async function deleteGitHubImage(repoPath: string): Promise<void> {
  const res = await fetch('/api/github-image', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ repoPath }),
  });
  if (!res.ok && res.status !== 404) {
    throw new Error(await readErrorMessage(res, 'Failed to remove artwork from GitHub.'));
  }
}

export interface UnusedGitHubImageItem {
  path: string;
  size: number;
  sha: string;
}

export interface UnusedGitHubImagesScanResult {
  totalImagesInRepo: number;
  referencedCount: number;
  unusedFiles: UnusedGitHubImageItem[];
}

export async function scanUnusedGitHubImages(): Promise<UnusedGitHubImagesScanResult> {
  const res = await fetch('/api/github-unused-images');
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Failed to scan unused GitHub images.'));
  }
  return (await res.json()) as UnusedGitHubImagesScanResult;
}

export interface CleanupGitHubImagesResult {
  deletedCount: number;
  failed: Array<{ path: string; error: string }>;
}

export async function cleanupUnusedGitHubImages(
  paths: string[]
): Promise<CleanupGitHubImagesResult> {
  const res = await fetch('/api/github-cleanup-images', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths }),
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Failed to delete unused GitHub images.'));
  }
  return (await res.json()) as CleanupGitHubImagesResult;
}
