// Encrypted backup snapshots in a separate PRIVATE GitHub repository (owner decision, 14 Dec 2026).
// The repository is storage for already-encrypted snapshots only; it is never read during normal
// requests, so it is not an active database. Rules enforced here, before anything is sent:
// - the repository must be private and must not be the source repository;
// - the token must be its own (not GITHUB_TOKEN) and must not be a classic token: a classic "repo"
//   scope reaches every repository of the account. A fine-grained token with only "Contents: read
//   and write" on that one repository is the shape this accepts. (The repository's "permissions"
//   field shows the ACCOUNT's role, so for the owner it always says admin even for a narrow
//   fine-grained token; it cannot tell how broad the token is and is not used for that.)
// - every write replaces the backup branch with ONE parentless commit holding only the snapshots
//   still kept, so removed snapshots leave the branch history (deleting the repository removes
//   every copy; GitHub may keep unreachable objects for a while before its own clean-up).
// Errors carry fixed codes only; the token, repository contents and response bodies are never logged.
import { basename } from 'node:path';
import { BackupError, snapshotTime, type BackupTarget } from './backup.ts';

export const GITHUB_BACKUP_MAX_BYTES = 20 * 1024 * 1024;
export const GITHUB_BACKUP_KEEP = 7;
const API = 'https://api.github.com';
const REPO_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const BRANCH_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,80}$/;
const CHECK_EVERY_MS = 6 * 60 * 60_000;

export type GithubBackupEnv = Record<string, string | undefined>;

/** Returns null when the backup repository is not configured or the settings are malformed. */
export function githubTarget({ env, fetchImpl = globalThis.fetch, now = () => Date.now() }: { readonly env: GithubBackupEnv; readonly fetchImpl?: typeof fetch; readonly now?: () => number }): (BackupTarget & { readonly repo: string }) | null {
  const repo = (env.HAFIZE_BACKUP_GITHUB_REPO || '').trim();
  const token = (env.HAFIZE_BACKUP_GITHUB_TOKEN || '').trim();
  const branch = (env.HAFIZE_BACKUP_GITHUB_BRANCH || 'hafize-backups').trim();
  if (!REPO_RE.test(repo) || !token || token.length > 400 || /\s/.test(token) || !BRANCH_RE.test(branch) || branch.includes('..')) return null;
  const sources = [env.HAFIZE_SOURCE_REPO || 'umitalgan061-sudo/hafize', env.GITHUB_REPOSITORY, env.HAFIZE_GITHUB_REPO].filter((x): x is string => Boolean(x)).map((x) => x.toLowerCase());
  const shared = [env.GITHUB_TOKEN, env.HAFIZE_GITHUB_TOKEN, env.GH_TOKEN].some((x) => x && x.trim() === token);
  let checkedAt = -Infinity;

  async function call(method: string, path: string, body?: unknown): Promise<{ status: number; data: any; scopes: string | null }> {
    let response: Response;
    try {
      response = await fetchImpl(`${API}/repos/${repo}${path}`, {
        method, redirect: 'error', cache: 'no-store',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'hafize-backup', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(60_000)
      });
    } catch { throw new BackupError('BACKUP_GITHUB_UNAVAILABLE', 503); }
    const data = await response.json().catch(() => null);
    if (response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) throw new BackupError('BACKUP_GITHUB_RATE_LIMITED', 503);
    if (response.status === 401 || response.status === 403) throw new BackupError('BACKUP_GITHUB_AUTH', 503);
    if (response.status >= 500) throw new BackupError('BACKUP_GITHUB_UNAVAILABLE', 503);
    return { status: response.status, data, scopes: response.headers.get('x-oauth-scopes') };
  }

  /** Repository and token checks, repeated every few hours so a repository made public later stops uploads. */
  async function guard() {
    if (now() - checkedAt < CHECK_EVERY_MS) return;
    if (shared) throw new BackupError('BACKUP_GITHUB_TOKEN_SHARED', 503);
    if (sources.includes(repo.toLowerCase())) throw new BackupError('BACKUP_GITHUB_REPO_IS_SOURCE', 503);
    // Classic personal access tokens (ghp_) and OAuth tokens carry account-wide scopes.
    if (/^(ghp|gho)_/.test(token)) throw new BackupError('BACKUP_GITHUB_TOKEN_TOO_BROAD', 503);
    const { status, data, scopes } = await call('GET', '');
    if (scopes && /(^|[\s,])(repo|public_repo|admin:[a-z_]+|delete_repo|workflow)(?=$|[\s,])/.test(scopes)) throw new BackupError('BACKUP_GITHUB_TOKEN_TOO_BROAD', 503);
    if (status === 404) throw new BackupError('BACKUP_GITHUB_REPO_NOT_FOUND', 503);
    if (status !== 200 || !data || typeof data !== 'object') throw new BackupError('BACKUP_GITHUB_UNAVAILABLE', 503);
    if (data.private !== true || data.visibility === 'public') throw new BackupError('BACKUP_GITHUB_REPO_NOT_PRIVATE', 503);
    if (typeof data.full_name === 'string' && sources.includes(data.full_name.toLowerCase())) throw new BackupError('BACKUP_GITHUB_REPO_IS_SOURCE', 503);
    if (data.permissions && data.permissions.push !== true) throw new BackupError('BACKUP_GITHUB_AUTH', 503);
    checkedAt = now();
  }

  const valid = (name: string) => snapshotTime(name) !== null;
  /** Current snapshot files on the backup branch: name -> blob sha. Empty when the branch does not exist yet. */
  async function entries(): Promise<Map<string, string>> {
    await guard();
    const { status, data } = await call('GET', `/git/trees/${encodeURIComponent(branch)}`);
    if (status === 404 || status === 409) return new Map();
    if (status !== 200 || !Array.isArray(data?.tree)) throw new BackupError('BACKUP_GITHUB_UNAVAILABLE', 503);
    return new Map((data.tree as Array<{ path?: unknown; type?: unknown; sha?: unknown }>).filter((e) => e.type === 'blob' && typeof e.path === 'string' && typeof e.sha === 'string' && valid(e.path)).map((e) => [e.path as string, e.sha as string]));
  }
  /** Points the backup branch at one parentless commit with exactly these files. */
  async function writeBranch(files: Map<string, string>) {
    const ref = `/git/refs/heads/${branch.split('/').map(encodeURIComponent).join('/')}`;
    if (!files.size) {
      const { status } = await call('DELETE', ref);
      if (status !== 204 && status !== 404 && status !== 422) throw new BackupError('BACKUP_GITHUB_WRITE_FAILED', 502);
      return;
    }
    const tree = await call('POST', '/git/trees', { tree: [...files].sort(([a], [b]) => a.localeCompare(b)).map(([path, sha]) => ({ path, mode: '100644', type: 'blob', sha })) });
    if (tree.status !== 201 || typeof tree.data?.sha !== 'string') throw new BackupError(tree.status === 409 ? 'BACKUP_GITHUB_REPO_EMPTY' : 'BACKUP_GITHUB_WRITE_FAILED', 502);
    const commit = await call('POST', '/git/commits', { message: 'Hafize encrypted backup', tree: tree.data.sha, parents: [] });
    if (commit.status !== 201 || typeof commit.data?.sha !== 'string') throw new BackupError('BACKUP_GITHUB_WRITE_FAILED', 502);
    const moved = await call('PATCH', ref, { sha: commit.data.sha, force: true });
    if (moved.status === 200) return;
    if (moved.status !== 404 && moved.status !== 422) throw new BackupError('BACKUP_GITHUB_WRITE_FAILED', 502);
    const created = await call('POST', '/git/refs', { ref: `refs/heads/${branch}`, sha: commit.data.sha });
    if (created.status !== 201) throw new BackupError('BACKUP_GITHUB_WRITE_FAILED', 502);
  }

  return {
    kind: 'github', repo, maxBytes: GITHUB_BACKUP_MAX_BYTES, keep: GITHUB_BACKUP_KEEP,
    async put(name, data) {
      if (!valid(name)) throw new BackupError('BACKUP_NAME_INVALID');
      if (data.length > GITHUB_BACKUP_MAX_BYTES) throw new BackupError('BACKUP_TOO_LARGE', 507);
      const files = await entries();
      const blob = await call('POST', '/git/blobs', { content: data.toString('base64'), encoding: 'base64' });
      if (blob.status !== 201 || typeof blob.data?.sha !== 'string') throw new BackupError(blob.status === 409 ? 'BACKUP_GITHUB_REPO_EMPTY' : 'BACKUP_GITHUB_WRITE_FAILED', 502);
      files.set(name, blob.data.sha);
      await writeBranch(files);
    },
    async get(name) {
      const sha = (await entries()).get(basename(name));
      if (!sha) throw new BackupError('BACKUP_NOT_FOUND', 404);
      const { status, data } = await call('GET', `/git/blobs/${sha}`);
      if (status !== 200 || data?.encoding !== 'base64' || typeof data.content !== 'string') throw new BackupError('BACKUP_GITHUB_UNAVAILABLE', 503);
      return Buffer.from(data.content.replace(/\s+/g, ''), 'base64');
    },
    async list() { return [...(await entries()).keys()].sort(); },
    async remove(name) {
      const files = await entries();
      if (!files.delete(basename(name))) return;
      await writeBranch(files);
    }
  };
}
