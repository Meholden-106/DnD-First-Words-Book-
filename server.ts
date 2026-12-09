import 'dotenv/config';
import express, { Request, Response } from 'express';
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
  limits: { fileSize: 4 * 1024 * 1024 },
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

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const sha =
      attempt === 0 && knownSha !== undefined
        ? knownSha
        : await getGitHubFileSha(repoPath, token);

    const payload: Record<string, string> = {
      message,
      content: contentBase64,
      branch: GITHUB_BRANCH,
    };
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/status', (_req: Request, res: Response) => {
    res.json({
      configured: Boolean(getGitHubToken()),
      repo: `${GITHUB_OWNER}/${GITHUB_REPO}`,
      branch: GITHUB_BRANCH,
    });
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

  app.post(
    '/api/upload-image',
    upload.single('file'),
    async (req: Request, res: Response) => {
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

        if (fileBuffer.length > 2 * 1024 * 1024 + 64 * 1024) {
          res.status(413).json({
            error: 'Compressed image exceeds 2MB upload limit.',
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

        const result = await putGitHubFile({
          repoPath,
          contentBase64: fileBuffer.toString('base64'),
          message: `Upload artwork ${repoPath}${assetIdRaw ? ` (asset ${assetIdRaw})` : ''}`,
          token,
        });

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
      res.setHeader('Content-Type', mimeFromExt(ext));
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.send(buf);
    } catch (err) {
      const status = err instanceof GitHubApiError ? err.status : 500;
      const message = err instanceof Error ? err.message : 'Failed to fetch image from GitHub.';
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
      const result = await deleteGitHubFile({
        repoPath,
        message: `Remove unused artwork ${repoPath}`,
        token,
      });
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
