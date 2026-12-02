import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { staticSiteRepositories } from './static-site-workspace.ts';

const GITHUB_API = 'https://api.github.com';
const GITHUB_API_VERSION = '2022-11-28';
const APP_ID = /^[1-9][0-9]{0,15}$/;
const TOKEN_REFRESH_MARGIN_MS = 60_000;

export class GitHubAppAuthError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status = 503) {
    super(code);
    this.name = 'GitHubAppAuthError';
    this.code = code;
    this.status = status;
  }
}

type GitHubAppAuthOptions = {
  readonly appId: string | number;
  readonly installationId: string | number;
  readonly privateKeyPath: string;
  readonly appSlug?: string;
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => number;
};

type AccessToken = {
  readonly token: string;
  readonly expiresAt: number;
};

function numericId(value: string | number): string {
  const normalized = String(value ?? '').trim();
  if (!APP_ID.test(normalized)) throw new GitHubAppAuthError('GITHUB_APP_INVALID_CONFIGURATION');
  return normalized;
}

function safeHttpStatus(status: number): number {
  return Number.isInteger(status) && status >= 400 && status < 600 ? status : 502;
}

/**
 * GitHub App installation authentication, entirely on the server.
 *
 * The private key is never sent to the browser. JWTs are limited to the
 * token-exchange endpoint. Installation tokens are used for repository
 * operations and the fixed bot identity lookup on api.github.com.
 */
export function createGitHubAppAuth(options: GitHubAppAuthOptions) {
  const appId = numericId(options.appId);
  const installationId = numericId(options.installationId);
  const path = typeof options.privateKeyPath === 'string' ? options.privateKeyPath.trim() : '';
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  const slug = typeof options.appSlug === 'string' ? options.appSlug.trim().toLowerCase() : '';
  if (slug && !/^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/.test(slug)) {
    throw new GitHubAppAuthError('GITHUB_APP_INVALID_CONFIGURATION');
  }

  if (!path || typeof fetchImpl !== 'function') {
    throw new GitHubAppAuthError('GITHUB_APP_INVALID_CONFIGURATION');
  }

  let privateKey: ReturnType<typeof createPrivateKey>;
  try {
    privateKey = createPrivateKey(readFileSync(path));
    if (privateKey.asymmetricKeyType !== 'rsa') throw new Error('RSA key required');
  } catch {
    // Do not include private key contents or filesystem paths in errors.
    throw new GitHubAppAuthError('GITHUB_APP_PRIVATE_KEY_INVALID');
  }

  let cached: AccessToken | null = null;
  let inFlight: Promise<string> | null = null;
  let cachedBotIdentity: Readonly<{ name: string; email: string }> | null = null;
  let botInFlight: Promise<Readonly<{ name: string; email: string }>> | null = null;

  function createJwt(): string {
    const issuedAt = Math.floor(now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({
      iat: issuedAt - 30,
      exp: issuedAt + 480,
      iss: appId
    })).toString('base64url');
    const unsigned = header + '.' + payload;
    const signature = sign('RSA-SHA256', Buffer.from(unsigned, 'utf8'), privateKey).toString('base64url');
    return unsigned + '.' + signature;
  }

  async function requestInstallationToken(): Promise<string> {
    const response = await fetchImpl(
      GITHUB_API + '/app/installations/' + installationId + '/access_tokens',
      {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: 'Bearer ' + createJwt(),
          'X-GitHub-Api-Version': GITHUB_API_VERSION,
          'User-Agent': 'Hafize-GitHub-App'
        }
      }
    );

    if (!response.ok) {
      throw new GitHubAppAuthError('GITHUB_APP_TOKEN_EXCHANGE_FAILED', safeHttpStatus(response.status));
    }

    let result: unknown;
    try {
      result = await response.json();
    } catch {
      throw new GitHubAppAuthError('GITHUB_APP_TOKEN_RESPONSE_INVALID', 502);
    }

    const data = result && typeof result === 'object' && !Array.isArray(result)
      ? result as Record<string, unknown>
      : {};
    const token = typeof data.token === 'string' ? data.token : '';
    const expiresAt = typeof data.expires_at === 'string' ? Date.parse(data.expires_at) : NaN;

    if (!token || token.length < 20 || /[\s\x00-\x1f]/.test(token) ||
        !Number.isFinite(expiresAt) || expiresAt <= now() + TOKEN_REFRESH_MARGIN_MS) {
      throw new GitHubAppAuthError('GITHUB_APP_TOKEN_RESPONSE_INVALID', 502);
    }

    cached = { token, expiresAt };
    return token;
  }

  async function installationToken(): Promise<string> {
    if (cached && cached.expiresAt - now() > TOKEN_REFRESH_MARGIN_MS) {
      return cached.token;
    }

    if (!inFlight) {
      inFlight = requestInstallationToken().finally(() => {
        inFlight = null;
      });
    }
    return inFlight;
  }

  async function botCommitIdentity(): Promise<Readonly<{ name: string; email: string }>> {
    if (cachedBotIdentity) return cachedBotIdentity;
    if (!slug) throw new GitHubAppAuthError('GITHUB_APP_BOT_SLUG_NOT_CONFIGURED');
    if (!botInFlight) {
      botInFlight = (async () => {
        const expectedLogin = slug + '[bot]';
        const identityUrl = GITHUB_API + '/users/' + encodeURIComponent(expectedLogin);
        const headers = {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': GITHUB_API_VERSION,
          'User-Agent': 'Hafize-GitHub-App'
        };
        let response = await fetchImpl(identityUrl, {
          method: 'GET', redirect: 'error', headers
        });
        // Shared cloud egress can exhaust GitHub's anonymous quota. Retry only
        // the configured bot's fixed identity URL; never a caller URL or redirect.
        if (response.status === 403 || response.status === 429) {
          await response.body?.cancel().catch(() => {});
          const token = await installationToken();
          response = await fetchImpl(identityUrl, {
            method: 'GET', redirect: 'error',
            headers: { ...headers, Authorization: 'Bearer ' + token }
          });
        }
        if (!response.ok) {
          throw new GitHubAppAuthError('GITHUB_APP_BOT_IDENTITY_LOOKUP_FAILED', safeHttpStatus(response.status));
        }
        let data: unknown;
        try { data = await response.json(); }
        catch { throw new GitHubAppAuthError('GITHUB_APP_BOT_IDENTITY_INVALID', 502); }
        const details = data && typeof data === 'object' && !Array.isArray(data)
          ? data as Record<string, unknown> : {};
        const login = typeof details.login === 'string' ? details.login : '';
        const id = details.id;
        if (login.toLowerCase() !== expectedLogin ||
            typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1 ||
            details.type !== 'Bot') {
          throw new GitHubAppAuthError('GITHUB_APP_BOT_IDENTITY_INVALID', 502);
        }
        cachedBotIdentity = Object.freeze({
          name: login,
          email: String(id) + '+' + login + '@users.noreply.github.com'
        });
        return cachedBotIdentity;
      })().finally(() => { botInFlight = null; });
    }
    return botInFlight;
  }

  async function authenticatedFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
    const url = input instanceof URL ? input
      : typeof input === 'string' ? new URL(input)
      : new URL(input.url);

    // A compromised or misconfigured caller cannot send the installation
    // token to other origins or non-repository GitHub endpoints.
    if (url.origin !== GITHUB_API || url.username || url.password || !url.pathname.startsWith('/repos/')) {
      throw new GitHubAppAuthError('GITHUB_APP_ENDPOINT_BLOCKED', 403);
    }

    const method = (init.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const signal = init.signal ?? (input instanceof Request ? input.signal : undefined);
    signal?.throwIfAborted();
    const token = await installationToken();
    signal?.throwIfAborted();
    const send = (credential: string) => {
      const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined));
      headers.set('Authorization', 'Bearer ' + credential);
      // Only the fixed read-only job-log endpoint may return a manual redirect.
      // No authenticated request follows a redirect, even on this endpoint.
      const manual=method==='GET'&&init.redirect==='manual'&&!url.search&&/^\/repos\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/actions\/jobs\/[1-9][0-9]*\/logs$/.test(url.pathname);
      return fetchImpl(input, { ...init, headers, redirect: manual?'manual':'error' });
    };
    const response = await send(token);
    if (response.status !== 401) return response;
    // Invalidate only the credential that actually failed; concurrent callers
    // share a single refresh and cannot discard a newer credential.
    if (cached?.token === token) cached = null;
    // An ambiguous mutation must never be replayed automatically.
    if (method !== 'GET' && method !== 'HEAD') return response;
    await response.body?.cancel().catch(() => {});
    signal?.throwIfAborted();
    const refreshed = await installationToken();
    signal?.throwIfAborted();
    const second = await send(refreshed);
    if (second.status === 401 && cached?.token === refreshed) cached = null;
    return second;
  }

  // Separate, non-generic operation. Require the narrow creation permission;
  // the ordinary repository fetch boundary never permits /user/repos.
  async function createDedicatedSiteRepository(repository: string, signal?: AbortSignal) {
    if (!staticSiteRepositories(repository).includes(repository)) throw new GitHubAppAuthError('SITE_REPO_NAME_NOT_ALLOWED',403);
    const [owner,name]=repository.split('/');
    const deadline=signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000);
    const headers={Accept:'application/vnd.github+json','X-GitHub-Api-Version':GITHUB_API_VERSION,'User-Agent':'Hafize-GitHub-App'};
    const installation=await fetchImpl(GITHUB_API+'/app/installations/'+installationId,{method:'GET',redirect:'error',headers:{...headers,Authorization:'Bearer '+createJwt()},signal:deadline});
    if(!installation.ok){await installation.body?.cancel().catch(()=>{});throw new GitHubAppAuthError('SITE_REPO_INSTALLATION_CHECK_FAILED',safeHttpStatus(installation.status));}
    const info=await installation.json() as Record<string,any>;
    if(String(info.id)!==installationId||info.account?.login?.toLowerCase()!==owner||info.account?.type!=='User'||info.suspended_at)throw new GitHubAppAuthError('SITE_REPO_INSTALLATION_OWNER_MISMATCH',403);
    if(info.permissions?.repository_creation!=='write')throw new GitHubAppAuthError('SITE_REPO_CREATION_PERMISSION_REQUIRED',403);
    // Mint an independent least-privilege token; do not expose or cache it in
    // the general-purpose read/write bridge.
    const exchange=await fetchImpl(GITHUB_API+'/app/installations/'+installationId+'/access_tokens',{method:'POST',redirect:'error',headers:{...headers,Authorization:'Bearer '+createJwt(),'Content-Type':'application/json'},body:JSON.stringify({permissions:{repository_creation:'write',metadata:'read'}}),signal:deadline});
    if(!exchange.ok){await exchange.body?.cancel().catch(()=>{});throw new GitHubAppAuthError('SITE_REPO_CREATION_TOKEN_FAILED',safeHttpStatus(exchange.status));}
    const data=await exchange.json() as Record<string,any>;
    if(typeof data.token!=='string'||data.token.length<20||/\s/.test(data.token)||data.permissions?.repository_creation!=='write'||Object.entries(data.permissions).some(([k,v])=>k!=='repository_creation'&&k!=='metadata'&&v==='write'))throw new GitHubAppAuthError('SITE_REPO_CREATION_TOKEN_INVALID',502);
    const credential=data.token;
    const created=await fetchImpl(GITHUB_API+'/user/repos',{method:'POST',redirect:'error',headers:{...headers,Authorization:'Bearer '+credential,'Content-Type':'application/json'},body:JSON.stringify({name,private:true,auto_init:true,description:'Independent static website workspace',has_issues:false,has_projects:false,has_wiki:false}),signal:deadline});
    if(!created.ok){await created.body?.cancel().catch(()=>{});throw new GitHubAppAuthError('SITE_REPO_CREATION_PROVIDER_HTTP',safeHttpStatus(created.status));}
    const result=await created.json() as Record<string,any>;
    if(created.status!==201||result.full_name?.toLowerCase()!==repository||result.private!==true||result.owner?.login?.toLowerCase()!==owner||!Number.isSafeInteger(result.id))throw new GitHubAppAuthError('SITE_REPO_CREATION_UNVERIFIED',502);
    // The new repository may not yet be visible to a cached installation
    // token. Reacquire on the next ordinary repository operation.
    cached=null;
    return {repository,repositoryId:result.id,created:true,private:true,url:'https://github.com/'+repository,defaultBranch:typeof result.default_branch==='string'?result.default_branch:null};
  }

  return Object.freeze({
    authenticatedFetch,
    installationToken,
    botCommitIdentity,
    createDedicatedSiteRepository
  });
}
