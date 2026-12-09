import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const GITHUB_OWNER = 'Meholden-106';
const GITHUB_REPO = 'DnD-First-Words-Book-';
const GITHUB_BRANCH = 'main';
const STUDIO_STATE_PATH = 'studio-state.json';

const ALLOWED_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024 },
});

function getGitHubToken(): string | null {
  const raw = process.env.DND?.trim() || process.env.GITHUB_TOKEN?.trim();
  return raw && raw.length > 0 ? raw : null;
}

function githubHeaders(token: string, accept = 'application/vnd.github+json'): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: accept,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Fantasy-First-Words-Book-Planner',
  };
}

function encodeGitHubPath(repoPath: string): string {
  return repoPath.split('/').map(encodeURIComponent).join('/');
}

function buildContentsUrl(repoPath: string, withRef = false): string {
  const base = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${encodeGitHubPath(repoPath)}`;
  return withRef ? `${base}?ref=${encodeURIComponent(GITHUB_BRANCH)}` : base;
}

function sanitizeSegment(value: string, fallback: string): string {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 72);
  return cleaned || fallback;
}

function resolveExtension(rawExt?: string, mimeType?: string, originalName?: string): string {
  const candidate = (rawExt || '').toLowerCase().replace(/^\./, '');
  if (ALLOWED_EXTS.has(candidate)) {
    return candidate === 'jpeg' ? 'jpg' : candidate;
  }
  if (originalName) {
    const match = originalName.toLowerCase().match(/\.(png|jpe?g|webp)$/);
    if (match) {
      return match[1] === 'jpeg' ? 'jpg' : match[1];
    }
  }
  if (mimeType === 'image/webp') return 'webp';
  if (mimeType === 'image/png') return 'png';
  return 'jpg';
}

function mimeFromExt(ext: string): string {
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return 'image/jpeg';
}

function sniffImageMime(buf: Buffer, fallbackExt: string): string {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  return mimeFromExt(fallbackExt);
}

function validateRepoImagePath(repoPath: string): boolean {
  if (!repoPath || repoPath.includes('..') || repoPath.includes('//')) return false;
  return /^images\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+$/.test(repoPath);
}

class GitHubApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function parseGitHubError(res: globalThis.Response): Promise<string> {
  try {
    const data = (await res.json()) as { message?: string };
    return data?.message || res.statusText || `GitHub API error (${res.status})`;
  } catch {
    return res.statusText || `GitHub API error (${res.status})`;
  }
}

async function getGitHubFileSha(repoPath: string, token: string): Promise<string | null> {
  const res = await fetch(buildContentsUrl(repoPath, true), {
    method: 'GET',
    headers: githubHeaders(token),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new GitHubApiError(res.status, await parseGitHubError(res));
  }
  const data = (await res.json()) as { sha?: string };
  return data.sha ?? null;
}

async function getGitHubRawFile(repoPath: string, token: string): Promise<Buffer | null> {
  const res = await fetch(buildContentsUrl(repoPath, true), {
    method: 'GET',
    headers: githubHeaders(token, 'application/vnd.github.raw+json'),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new GitHubApiError(res.status, await parseGitHubError(res));
  }
  const arr = await res.arrayBuffer();
  return Buffer.from(arr);
}

async function putGitHubFile({
  repoPath,
  contentBase64,
  message,
  token,
  knownSha,
}: {
  repoPath: string;
  contentBase64: string;
  message: string;
  token: string;
  knownSha?: string | null;
}): Promise<{ path: string; sha: string }> {
  const maxAttempts = 4;

  let omitBranchForEmptyRepo = false;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const sha =
      attempt === 0 && knownSha !== undefined
        ? knownSha
        : await getGitHubFileSha(repoPath, token);

    const payload: Record<string, string> = {
      message,
      content: contentBase64,
    };
    if (!omitBranchForEmptyRepo) {
      payload.branch = GITHUB_BRANCH;
    }
    if (sha) {
      payload.sha = sha;
    }

    const res = await fetch(buildContentsUrl(repoPath, false), {
      method: 'PUT',
      headers: {
        ...githubHeaders(token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        content?: { path?: string; sha?: string };
      };
      return {
        path: data.content?.path || repoPath,
        sha: data.content?.sha || '',
      };
    }

    const errMsg = await parseGitHubError(res);

    if (res.status === 404 && !sha && !omitBranchForEmptyRepo && attempt < maxAttempts - 1) {
      try {
        const branchesRes = await fetch(
          `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/branches`,
          { method: 'GET', headers: githubHeaders(token) }
        );
        if (branchesRes.ok) {
          const branches = (await branchesRes.json()) as unknown[];
          if (Array.isArray(branches) && branches.length === 0) {
            omitBranchForEmptyRepo = true;
            continue;
          }
        }
      } catch {
        // Fall through to standard error handling
      }
    }

    const isShaConflict =
      res.status === 409 ||
      (res.status === 422 && errMsg.toLowerCase().includes('sha'));

    if (isShaConflict && attempt < maxAttempts - 1) {
      await new Promise((r) => setTimeout(r, 120 * (attempt + 1)));
      continue;
    }

    throw new GitHubApiError(res.status, errMsg);
  }

  throw new GitHubApiError(409, 'Conflict updating file on GitHub after retries.');
}

async function deleteGitHubFile({
  repoPath,
  message,
  token,
}: {
  repoPath: string;
  message: string;
  token: string;
}): Promise<{ deleted: boolean }> {
  const maxAttempts = 3;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const sha = await getGitHubFileSha(repoPath, token);
    if (!sha) return { deleted: false };

    const res = await fetch(buildContentsUrl(repoPath, false), {
      method: 'DELETE',
      headers: {
        ...githubHeaders(token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message,
        sha,
        branch: GITHUB_BRANCH,
      }),
    });

    if (res.status === 404) return { deleted: false };
    if (res.ok) return { deleted: true };

    const errMsg = await parseGitHubError(res);
    if (res.status === 409 && attempt < maxAttempts - 1) {
      await new Promise((r) => setTimeout(r, 120 * (attempt + 1)));
      continue;
    }
    throw new GitHubApiError(res.status, errMsg);
  }
  return { deleted: false };
}

let stateWriteChain: Promise<unknown> = Promise.resolve();

function enqueueStateWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = stateWriteChain.then(task, task);
  stateWriteChain = next.catch(() => undefined);
  return next;
}

async function deleteGitHubFilesInSingleCommit({
  repoPaths,
  message,
  token,
}: {
  repoPaths: string[];
  message: string;
  token: string;
}): Promise<{ deletedPaths: string[]; commitSha: string | null }> {
  const uniqueTargets = Array.from(new Set(repoPaths));
  if (uniqueTargets.length === 0) {
    return { deletedPaths: [], commitSha: null };
  }

  const maxAttempts = 3;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const refRes = await fetch(
      `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/git/ref/heads/${encodeURIComponent(GITHUB_BRANCH)}`,
      { method: 'GET', headers: githubHeaders(token) }
    );
    if (!refRes.ok) {
      throw new GitHubApiError(refRes.status, await parseGitHubError(refRes));
    }
    const refData = (await refRes.json()) as { object?: { sha?: string } };
    const headCommitSha = refData.object?.sha;
    if (!headCommitSha) {
      throw new GitHubApiError(500, 'Could not resolve current branch HEAD commit.');
    }

    const commitRes = await fetch(
      `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/git/commits/${encodeURIComponent(headCommitSha)}`,
      { method: 'GET', headers: githubHeaders(token) }
    );
    if (!commitRes.ok) {
      throw new GitHubApiError(commitRes.status, await parseGitHubError(commitRes));
    }
    const commitData = (await commitRes.json()) as { tree?: { sha?: string } };
    const baseTreeSha = commitData.tree?.sha;
    if (!baseTreeSha) {
      throw new GitHubApiError(500, 'Could not resolve base tree SHA for cleanup.');
    }

    const repoImages = await listRepoImages(token);
    const existingSet = new Set(repoImages.map((img) => img.path));
    const pathsToDelete = uniqueTargets.filter((p) => existingSet.has(p));

    if (pathsToDelete.length === 0) {
      return { deletedPaths: [], commitSha: null };
    }

    const createTreeRes = await fetch(
      `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/git/trees`,
      {
        method: 'POST',
        headers: {
          ...githubHeaders(token),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          base_tree: baseTreeSha,
          tree: pathsToDelete.map((p) => ({
            path: p,
            mode: '100644',
            type: 'blob',
            sha: null,
          })),
        }),
      }
    );
    if (!createTreeRes.ok) {
      throw new GitHubApiError(createTreeRes.status, await parseGitHubError(createTreeRes));
    }
    const newTreeData = (await createTreeRes.json()) as { sha?: string };
    if (!newTreeData.sha) {
      throw new GitHubApiError(500, 'GitHub did not return a new tree SHA.');
    }

    const newCommitRes = await fetch(
      `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/git/commits`,
      {
        method: 'POST',
        headers: {
          ...githubHeaders(token),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message,
          tree: newTreeData.sha,
          parents: [headCommitSha],
        }),
      }
    );
    if (!newCommitRes.ok) {
      throw new GitHubApiError(newCommitRes.status, await parseGitHubError(newCommitRes));
    }
    const newCommitData = (await newCommitRes.json()) as { sha?: string };
    if (!newCommitData.sha) {
      throw new GitHubApiError(500, 'GitHub did not return a new commit SHA.');
    }

    const updateRefRes = await fetch(
      `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/git/refs/heads/${encodeURIComponent(GITHUB_BRANCH)}`,
      {
        method: 'PATCH',
        headers: {
          ...githubHeaders(token),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sha: newCommitData.sha,
          force: false,
        }),
      }
    );
    if (updateRefRes.ok) {
      return { deletedPaths: pathsToDelete, commitSha: newCommitData.sha };
    }

    const errMsg = await parseGitHubError(updateRefRes);
    const isConflict = updateRefRes.status === 409 || updateRefRes.status === 422;
    if (isConflict && attempt < maxAttempts - 1) {
      await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
      continue;
    }
    throw new GitHubApiError(updateRefRes.status, errMsg);
  }

  throw new GitHubApiError(409, 'Branch head changed during cleanup commit.');
}

interface RepoImageEntry {
  path: string;
  size: number;
  sha: string;
}

async function listRepoImages(token: string): Promise<RepoImageEntry[]> {
  const branchRes = await fetch(
    `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/branches/${encodeURIComponent(GITHUB_BRANCH)}`,
    { method: 'GET', headers: githubHeaders(token) }
  );
  if (branchRes.status === 404) return [];
  if (!branchRes.ok) {
    throw new GitHubApiError(branchRes.status, await parseGitHubError(branchRes));
  }
  const branchData = (await branchRes.json()) as {
    commit?: { commit?: { tree?: { sha?: string } }; sha?: string };
  };
  const treeSha = branchData.commit?.commit?.tree?.sha || branchData.commit?.sha;
  if (!treeSha) return [];

  const treeRes = await fetch(
    `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/git/trees/${encodeURIComponent(treeSha)}?recursive=1`,
    { method: 'GET', headers: githubHeaders(token) }
  );
  if (!treeRes.ok) {
    throw new GitHubApiError(treeRes.status, await parseGitHubError(treeRes));
  }
  const treeData = (await treeRes.json()) as {
    tree?: Array<{ path?: string; type?: string; size?: number; sha?: string }>;
  };

  return (treeData.tree ?? [])
    .filter(
      (item): item is { path: string; type: string; size?: number; sha?: string } =>
        item.type === 'blob' && typeof item.path === 'string' && item.path.startsWith('images/')
    )
    .map((item) => ({
      path: item.path,
      size: typeof item.size === 'number' ? item.size : 0,
      sha: item.sha ?? '',
    }));
}

interface StateImageRef {
  repoPath?: string;
  githubPath?: string;
}

function collectReferencedRepoPaths(studioState: unknown): Set<string> {
  const refs = new Set<string>();
  if (!studioState || typeof studioState !== 'object') return refs;
  const s = studioState as {
    assets?: Array<{
      image?: StateImageRef | null;
      options?: StateImageRef[];
      versions?: StateImageRef[];
    }>;
    unassigned?: Array<{ image?: StateImageRef | null }>;
  };

  const addRef = (img?: StateImageRef | null) => {
    if (!img) return;
    const p = (img.repoPath || img.githubPath || '').trim();
    if (p) refs.add(p);
  };

  for (const asset of s.assets ?? []) {
    addRef(asset.image);
    for (const opt of asset.options ?? []) addRef(opt);
    for (const ver of asset.versions ?? []) addRef(ver);
  }
  for (const item of s.unassigned ?? []) {
    addRef(item.image);
  }
  return refs;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/status', async (_req: Request, res: Response) => {
    const token = getGitHubToken();
    if (!token) {
      res.json({
        configured: false,
        repoAccessible: false,
        canWrite: false,
        branchExists: false,
        repo: `${GITHUB_OWNER}/${GITHUB_REPO}`,
        branch: GITHUB_BRANCH,
        error: 'GitHub token secret (DND) is not configured on the server.',
      });
      return;
    }

    try {
      const repoRes = await fetch(
        `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}`,
        {
          method: 'GET',
          headers: githubHeaders(token),
        }
      );

      if (!repoRes.ok) {
        const msg = await parseGitHubError(repoRes);
        let hint = '';
        if (repoRes.status === 404) {
          const [userRes, reposRes] = await Promise.all([
            fetch('https://api.github.com/user', { headers: githubHeaders(token) }),
            fetch('https://api.github.com/user/repos?per_page=100&sort=updated', {
              headers: githubHeaders(token),
            }),
          ]);
          const login = userRes.ok
            ? ((await userRes.json()) as { login?: string }).login
            : null;
          const accessibleRepos = reposRes.ok
            ? ((await reposRes.json()) as Array<{ full_name?: string }>)
                .map((r) => r.full_name)
                .filter((n): n is string => Boolean(n))
            : [];
          const closeMatches = accessibleRepos.filter((n) =>
            n.toLowerCase().includes('dnd') || n.toLowerCase().includes('word')
          );
          if (closeMatches.length > 0) {
            hint = ` Accessible matching repos: ${closeMatches.join(', ')}.`;
          } else if (login) {
            hint = ` Token authenticated as ${login} with ${accessibleRepos.length} accessible repo(s).`;
          }
        }
        res.json({
          configured: true,
          repoAccessible: false,
          canWrite: false,
          branchExists: false,
          repo: `${GITHUB_OWNER}/${GITHUB_REPO}`,
          branch: GITHUB_BRANCH,
          statusCode: repoRes.status,
          error:
            repoRes.status === 401
              ? 'GitHub token (DND) was rejected (401 Bad credentials).'
              : repoRes.status === 404
                ? `Repository ${GITHUB_OWNER}/${GITHUB_REPO} was not found or the DND token does not have access to it.${hint}`
                : msg,
        });
        return;
      }

      const repoData = (await repoRes.json()) as {
        default_branch?: string;
        size?: number;
        permissions?: { admin?: boolean; maintain?: boolean; push?: boolean };
      };

      const branchRes = await fetch(
        `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/branches/${encodeURIComponent(GITHUB_BRANCH)}`,
        {
          method: 'GET',
          headers: githubHeaders(token),
        }
      );

      const canWrite = repoData.permissions
        ? Boolean(
            repoData.permissions.push ||
              repoData.permissions.maintain ||
              repoData.permissions.admin
          )
        : true;

      res.json({
        configured: true,
        repoAccessible: true,
        canWrite,
        branchExists: branchRes.status === 200,
        defaultBranch: repoData.default_branch ?? GITHUB_BRANCH,
        repoSize: repoData.size ?? 0,
        repo: `${GITHUB_OWNER}/${GITHUB_REPO}`,
        branch: GITHUB_BRANCH,
      });
    } catch (err) {
      res.json({
        configured: true,
        repoAccessible: false,
        canWrite: false,
        branchExists: false,
        repo: `${GITHUB_OWNER}/${GITHUB_REPO}`,
        branch: GITHUB_BRANCH,
        error: err instanceof Error ? err.message : 'Failed to reach GitHub API.',
      });
    }
  });

  app.get('/api/studio-state', async (_req: Request, res: Response) => {
    const token = getGitHubToken();
    if (!token) {
      res.status(503).json({
        error: 'GitHub token secret (DND) is not configured on the server.',
      });
      return;
    }

    try {
      const [rawBuf, sha] = await Promise.all([
        getGitHubRawFile(STUDIO_STATE_PATH, token),
        getGitHubFileSha(STUDIO_STATE_PATH, token),
      ]);

      if (!rawBuf) {
        res.json({ exists: false, state: null, sha: null });
        return;
      }

      const parsed = JSON.parse(rawBuf.toString('utf8'));
      res.json({ exists: true, state: parsed, sha });
    } catch (err) {
      const status = err instanceof GitHubApiError ? err.status : 500;
      const message = err instanceof Error ? err.message : 'Failed to load studio-state.json';
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  const handleSaveStudioState = async (req: Request, res: Response) => {
    const token = getGitHubToken();
    if (!token) {
      res.status(503).json({
        error: 'GitHub token secret (DND) is not configured on the server.',
      });
      return;
    }

    const body = req.body as { state?: Record<string, unknown>; sha?: string };
    const studioState = body?.state;
    if (
      !studioState ||
      typeof studioState !== 'object' ||
      !studioState.project ||
      !Array.isArray(studioState.pages) ||
      !Array.isArray(studioState.assets) ||
      !Array.isArray(studioState.unassigned)
    ) {
      res.status(400).json({ error: 'Invalid studio state payload.' });
      return;
    }

    try {
      const result = await enqueueStateWrite(async () => {
        const serialized = JSON.stringify(studioState, null, 2);
        const contentBase64 = Buffer.from(serialized, 'utf8').toString('base64');
        return putGitHubFile({
          repoPath: STUDIO_STATE_PATH,
          contentBase64,
          message: `Update studio-state.json (${new Date().toISOString()})`,
          token,
          knownSha: typeof body.sha === 'string' ? body.sha : undefined,
        });
      });

      res.json({
        ok: true,
        path: result.path,
        sha: result.sha,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const status = err instanceof GitHubApiError ? err.status : 500;
      const message = err instanceof Error ? err.message : 'Failed to save studio-state.json';
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  };

  app.put('/api/studio-state', handleSaveStudioState);
  app.post('/api/studio-state', handleSaveStudioState);

  app.post('/api/upload-image', (req: Request, res: Response, next) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        const message =
          err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
            ? 'Uploaded image exceeds the 6MB server limit.'
            : err instanceof Error
              ? err.message
              : 'Failed to read uploaded file.';
        const status = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        res.status(status).json({ error: message });
        return;
      }
      next();
    });
  }, async (req: Request, res: Response) => {
      const token = getGitHubToken();
      if (!token) {
        res.status(503).json({
          error: 'GitHub token secret (DND) is not configured on the server.',
        });
        return;
      }

      try {
        const body = req.body as Record<string, unknown>;
        const pageIdRaw = typeof body.pageId === 'string' ? body.pageId : 'unassigned';
        const assetIdRaw = typeof body.assetId === 'string' ? body.assetId : '';
        const assetNameRaw =
          typeof body.assetName === 'string' && body.assetName.trim()
            ? body.assetName
            : assetIdRaw || 'illustration';
        const overwritePathRaw =
          typeof body.overwritePath === 'string' ? body.overwritePath.trim() : '';

        let fileBuffer: Buffer | null = null;
        let mimeType = 'image/jpeg';
        let originalName = '';

        if (req.file) {
          fileBuffer = req.file.buffer;
          mimeType = req.file.mimetype || mimeType;
          originalName = req.file.originalname || '';
        } else if (typeof body.contentBase64 === 'string' && body.contentBase64.length > 0) {
          fileBuffer = Buffer.from(body.contentBase64, 'base64');
          mimeType = typeof body.mimeType === 'string' ? body.mimeType : mimeType;
          originalName = typeof body.fileName === 'string' ? body.fileName : '';
        }

        if (!fileBuffer || fileBuffer.length === 0) {
          res.status(400).json({ error: 'No image file provided.' });
          return;
        }

        if (fileBuffer.length > 6 * 1024 * 1024) {
          const label = originalName ? `"${originalName}"` : 'Compressed image';
          res.status(413).json({
            error: `${label} exceeds the 6MB upload limit.`,
          });
          return;
        }

        const safePageId = sanitizeSegment(pageIdRaw, 'unassigned');
        const safeAssetName = sanitizeSegment(assetNameRaw, 'illustration');
        const ext = resolveExtension(
          typeof body.ext === 'string' ? body.ext : undefined,
          mimeType,
          originalName
        );

        let repoPath = `images/${safePageId}/${safeAssetName}-${Date.now()}.${ext}`;
        if (overwritePathRaw) {
          if (!validateRepoImagePath(overwritePathRaw)) {
            res.status(400).json({ error: 'Invalid overwritePath.' });
            return;
          }
          repoPath = overwritePathRaw;
        }

        const result = await enqueueStateWrite(() =>
          putGitHubFile({
            repoPath,
            contentBase64: fileBuffer.toString('base64'),
            message: `Upload artwork ${repoPath}${assetIdRaw ? ` (asset ${assetIdRaw})` : ''}`,
            token,
          })
        );

        res.json({
          ok: true,
          repoPath: result.path,
          sha: result.sha,
          size: fileBuffer.length,
          mimeType: mimeFromExt(ext),
        });
      } catch (err) {
        const status = err instanceof GitHubApiError ? err.status : 500;
        const message = err instanceof Error ? err.message : 'Failed to upload image to GitHub.';
        res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
      }
    }
  );

  app.get('/api/github-image', async (req: Request, res: Response) => {
    const token = getGitHubToken();
    if (!token) {
      res.status(503).json({
        error: 'GitHub token secret (DND) is not configured on the server.',
      });
      return;
    }

    const repoPath = typeof req.query.path === 'string' ? req.query.path.trim() : '';
    if (!validateRepoImagePath(repoPath)) {
      res.status(400).json({ error: 'Invalid image path.' });
      return;
    }

    try {
      const buf = await getGitHubRawFile(repoPath, token);
      if (!buf) {
        res.status(404).json({ error: 'Image not found in repository.' });
        return;
      }
      const ext = resolveExtension(repoPath.split('.').pop());
      res.setHeader('Content-Type', sniffImageMime(buf, ext));
      res.setHeader('Cache-Control', 'no-cache');
      res.send(buf);
    } catch (err) {
      const status = err instanceof GitHubApiError ? err.status : 500;
      const message = err instanceof Error ? err.message : 'Failed to fetch image from GitHub.';
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  app.get('/api/github-unused-images', async (_req: Request, res: Response) => {
    const token = getGitHubToken();
    if (!token) {
      res.status(503).json({
        error: 'GitHub token secret (DND) is not configured on the server.',
      });
      return;
    }

    try {
      const [repoImages, rawStateBuf] = await Promise.all([
        listRepoImages(token),
        getGitHubRawFile(STUDIO_STATE_PATH, token),
      ]);

      let referenced = new Set<string>();
      if (rawStateBuf) {
        try {
          referenced = collectReferencedRepoPaths(JSON.parse(rawStateBuf.toString('utf8')));
        } catch {
          res.status(500).json({
            error: 'Could not parse studio-state.json on GitHub. Aborting unused image scan for safety.',
          });
          return;
        }
      }

      const unusedFiles = repoImages
        .filter((img) => !referenced.has(img.path))
        .sort((a, b) => a.path.localeCompare(b.path));

      res.json({
        totalImagesInRepo: repoImages.length,
        referencedCount: referenced.size,
        unusedFiles,
      });
    } catch (err) {
      const status = err instanceof GitHubApiError ? err.status : 500;
      const message = err instanceof Error ? err.message : 'Failed to scan unused GitHub images.';
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  app.post('/api/github-cleanup-images', async (req: Request, res: Response) => {
    const token = getGitHubToken();
    if (!token) {
      res.status(503).json({
        error: 'GitHub token secret (DND) is not configured on the server.',
      });
      return;
    }

    const rawPaths = (req.body as { paths?: unknown })?.paths;
    if (!Array.isArray(rawPaths) || rawPaths.length === 0) {
      res.status(400).json({ error: 'Provide at least one image path to delete.' });
      return;
    }

    const requestedPaths = Array.from(
      new Set(
        rawPaths
          .filter((p): p is string => typeof p === 'string')
          .map((p) => p.trim())
          .filter((p) => validateRepoImagePath(p))
      )
    );

    if (requestedPaths.length === 0) {
      res.status(400).json({ error: 'No valid image paths provided.' });
      return;
    }

    try {
      const result = await enqueueStateWrite(async () => {
        const rawStateBuf = await getGitHubRawFile(STUDIO_STATE_PATH, token);
        let referenced = new Set<string>();
        if (rawStateBuf) {
          referenced = collectReferencedRepoPaths(JSON.parse(rawStateBuf.toString('utf8')));
        }

        const failed: Array<{ path: string; error: string }> = [];
        const safeToDelete: string[] = [];

        for (const repoPath of requestedPaths) {
          if (referenced.has(repoPath)) {
            failed.push({
              path: repoPath,
              error: 'Skipped because it is referenced in studio-state.json.',
            });
          } else {
            safeToDelete.push(repoPath);
          }
        }

        const batch = await deleteGitHubFilesInSingleCommit({
          repoPaths: safeToDelete,
          message: `Clean up ${safeToDelete.length} unused image${safeToDelete.length === 1 ? '' : 's'}`,
          token,
        });

        return {
          deletedCount: batch.deletedPaths.length,
          commitSha: batch.commitSha,
          failed,
        };
      });

      res.json(result);
    } catch (err) {
      const status = err instanceof GitHubApiError ? err.status : 500;
      const message = err instanceof Error ? err.message : 'Failed to clean up unused images.';
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  app.delete('/api/github-image', async (req: Request, res: Response) => {
    const token = getGitHubToken();
    if (!token) {
      res.status(503).json({
        error: 'GitHub token secret (DND) is not configured on the server.',
      });
      return;
    }

    const repoPath =
      typeof (req.body as { repoPath?: string })?.repoPath === 'string'
        ? (req.body as { repoPath: string }).repoPath.trim()
        : '';
    if (!validateRepoImagePath(repoPath)) {
      res.status(400).json({ error: 'Invalid image path.' });
      return;
    }

    try {
      const result = await enqueueStateWrite(() =>
        deleteGitHubFile({
          repoPath,
          message: `Remove unused artwork ${repoPath}`,
          token,
        })
      );
      res.json({ ok: true, deleted: result.deleted });
    } catch (err) {
      const status = err instanceof GitHubApiError ? err.status : 500;
      const message = err instanceof Error ? err.message : 'Failed to delete image from GitHub.';
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Fantasy First Words Studio running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
