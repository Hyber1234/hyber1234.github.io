/**
 * Minimal GitHub REST client for the CMS. Content lives in the site's own repository;
 * publishing = one commit (blobs → tree → commit → move the branch), which triggers the
 * GitHub Pages deploy workflow.
 */
export interface Session { token: string; repo: string; branch: string; login?: string; avatar?: string; name?: string }
export interface RepoFile { content: string; sha: string }
export interface CommitFile { path: string; text?: string; base64?: string; delete?: boolean }

export class GitHubError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

const API = 'https://api.github.com';

export const b64encode = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
export const b64decode = (b64: string) => {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
};

export class GitHub {
  constructor(public s: Session) {}

  async req<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetch(path.startsWith('http') ? path : `${API}${path}`, {
        ...init,
        cache: 'no-store',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${this.s.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...(init.headers ?? {}),
        },
      });
    } catch {
      throw new GitHubError('Network error — check your connection and try again.', 0);
    }
    if (!res.ok) {
      let msg = res.statusText;
      try { msg = (await res.json()).message || msg; } catch { /* not json */ }
      if (res.status === 401) msg = 'GitHub rejected the access token (expired or revoked). Sign in again.';
      if (res.status === 403 && /rate limit/i.test(msg)) msg = 'GitHub rate limit reached — wait a minute and try again.';
      else if (res.status === 403 && /not accessible by (personal access|integration)/i.test(msg)) msg = 'Your access token can read the site but not save to it. On GitHub, edit the token → Repository permissions → set “Contents” to “Read and write” (and make sure this repository is selected), then sign in again.';
      if (res.status === 404) msg = `Not found on GitHub: ${msg}`;
      throw new GitHubError(msg, res.status);
    }
    if (res.status === 204) return undefined as T;
    return res.json() as Promise<T>;
  }

  user() { return this.req<{ login: string; avatar_url: string; name: string | null }>('/user'); }
  repoInfo() { return this.req<{ full_name: string; default_branch: string; private: boolean; /** KB, history included */ size: number; permissions?: { push: boolean } }>(`/repos/${this.s.repo}`); }
  branches() { return this.req<{ name: string }[]>(`/repos/${this.s.repo}/branches?per_page=100`); }

  async getFile(path: string, ref = this.s.branch): Promise<RepoFile> {
    const r = await this.req<{ content: string; sha: string; encoding: string }>(`/repos/${this.s.repo}/contents/${path}?ref=${encodeURIComponent(ref)}`);
    return { content: b64decode(r.content), sha: r.sha };
  }
  async listDir(path: string) {
    try {
      return await this.req<{ name: string; path: string; size: number; sha: string; type: string }[]>(`/repos/${this.s.repo}/contents/${path}?ref=${encodeURIComponent(this.s.branch)}`);
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404) return [];
      throw e;
    }
  }
  /** every file in the branch with its size (one request) */
  tree() {
    return this.req<{ truncated: boolean; tree: { path: string; type: string; size?: number; sha: string }[] }>(`/repos/${this.s.repo}/git/trees/${encodeURIComponent(this.s.branch)}?recursive=1`);
  }
  /** proves the token can write: creates a tiny unreferenced blob (harmless, garbage-collected by GitHub) */
  canWrite() { return this.req(`/repos/${this.s.repo}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: 'cms write check', encoding: 'utf-8' }) }).then(() => true); }
  headSha() { return this.req<{ object: { sha: string } }>(`/repos/${this.s.repo}/git/ref/heads/${this.s.branch}`).then((r) => r.object.sha); }

  /** one commit with any number of changed / added / deleted files */
  async commit(files: CommitFile[], message: string, onStep?: (label: string, done: number, total: number) => void) {
    const repo = this.s.repo;
    const head = await this.headSha();
    const base = await this.req<{ tree: { sha: string } }>(`/repos/${repo}/git/commits/${head}`);
    const tree: { path: string; mode: string; type: string; sha: string | null }[] = [];
    let n = 0;
    for (const f of files) {
      onStep?.(f.delete ? `Removing ${f.path}` : `Uploading ${f.path.split('/').pop()}`, n, files.length);
      if (f.delete) tree.push({ path: f.path, mode: '100644', type: 'blob', sha: null });
      else {
        const blob = await this.req<{ sha: string }>(`/repos/${repo}/git/blobs`, {
          method: 'POST',
          body: JSON.stringify(f.base64 != null ? { content: f.base64, encoding: 'base64' } : { content: f.text ?? '', encoding: 'utf-8' }),
        });
        tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
      }
      n++;
    }
    onStep?.('Saving the commit', n, files.length);
    const t = await this.req<{ sha: string }>(`/repos/${repo}/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: base.tree.sha, tree }) });
    const c = await this.req<{ sha: string; html_url: string }>(`/repos/${repo}/git/commits`, { method: 'POST', body: JSON.stringify({ message, tree: t.sha, parents: [head] }) });
    await this.req(`/repos/${repo}/git/refs/heads/${this.s.branch}`, { method: 'PATCH', body: JSON.stringify({ sha: c.sha }) });
    return c;
  }

  commits(path: string, per = 50) {
    return this.req<{ sha: string; html_url: string; commit: { message: string; author: { name: string; date: string } }; author: { login: string; avatar_url: string } | null }[]>(
      `/repos/${this.s.repo}/commits?sha=${encodeURIComponent(this.s.branch)}&path=${encodeURIComponent(path)}&per_page=${per}`);
  }
  commitFiles(sha: string) {
    return this.req<{ files: { filename: string; status: string; additions: number; deletions: number }[]; html_url: string }>(`/repos/${this.s.repo}/commits/${sha}`);
  }
  runs() {
    return this.req<{ workflow_runs: { id: number; head_sha: string; status: string; conclusion: string | null; created_at: string; updated_at: string; html_url: string; run_started_at?: string }[] }>(
      `/repos/${this.s.repo}/actions/runs?branch=${encodeURIComponent(this.s.branch)}&per_page=50`).then((r) => r.workflow_runs).catch(() => []);
  }
  rawUrl(path: string) { return `https://raw.githubusercontent.com/${this.s.repo}/${this.s.branch}/${path}`; }
}
