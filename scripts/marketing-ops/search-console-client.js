'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const SEARCH_CONSOLE_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
const SEARCH_CONSOLE_PROPERTY = 'sc-domain:crbox.cr';
const DEFAULT_TOKEN_PATH = path.join(os.homedir(), '.config', 'crbox', 'search-console-token.json');
const DEFAULT_CLIENT_PATH = path.join(os.homedir(), 'Downloads', 'search-console-client-secret.json');
const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_RETRIES = 2;
const API_BASE = 'https://www.googleapis.com/webmasters/v3';
const SEARCH_CONSOLE_ENV_VARS = Object.freeze({
  clientId: 'GOOGLE_SEARCH_CONSOLE_CLIENT_ID',
  clientSecret: 'GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET',
  refreshToken: 'GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN',
  property: 'GOOGLE_SEARCH_CONSOLE_PROPERTY'
});

class SearchConsoleError extends Error {
  constructor(code, message, details = {}) {
    super(message || code);
    this.name = 'SearchConsoleError';
    this.code = code;
    this.details = details;
  }
}

function expandHome(value) {
  const text = String(value || '');
  if (text === '~') return os.homedir();
  if (text.startsWith('~/')) return path.join(os.homedir(), text.slice(2));
  return text;
}

function safeStat(filePath, label) {
  const absolutePath = expandHome(filePath);
  try {
    return fs.statSync(absolutePath);
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      throw new SearchConsoleError(`${label}_missing`, `${label}_missing`, { path: absolutePath });
    }
    throw new SearchConsoleError(`${label}_unreadable`, `${label}_unreadable`, { path: absolutePath });
  }
}

function assertSafeFilePermissions(filePath, label) {
  const stat = safeStat(filePath, label);
  if ((stat.mode & 0o077) !== 0) {
    throw new SearchConsoleError(`${label}_unsafe_permissions`, `${label}_unsafe_permissions`, {
      path: expandHome(filePath),
      mode: (stat.mode & 0o777).toString(8)
    });
  }
  return stat;
}

function readJsonFile(filePath, label) {
  assertSafeFilePermissions(filePath, label);
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(expandHome(filePath), 'utf8'));
  } catch (_error) {
    throw new SearchConsoleError(`${label}_invalid_json`, `${label}_invalid_json`, { path: expandHome(filePath) });
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new SearchConsoleError(`${label}_invalid_json`, `${label}_invalid_json`, { path: expandHome(filePath) });
  }
  return parsed;
}

function loadToken(tokenPath = DEFAULT_TOKEN_PATH) {
  const token = readJsonFile(tokenPath, 'search_console_token');
  if (!token.refresh_token && !token.access_token) {
    throw new SearchConsoleError('search_console_token_missing_token_fields', 'search_console_token_missing_token_fields');
  }
  if (token.scope && !String(token.scope).split(/\s+/).includes(SEARCH_CONSOLE_SCOPE)) {
    throw new SearchConsoleError('search_console_token_missing_required_scope', 'search_console_token_missing_required_scope');
  }
  return token;
}

function loadDesktopClient(clientPath = DEFAULT_CLIENT_PATH) {
  const client = readJsonFile(clientPath, 'search_console_client');
  const installed = client.installed;
  if (!installed || typeof installed !== 'object') {
    throw new SearchConsoleError('search_console_client_not_desktop_oauth', 'search_console_client_not_desktop_oauth');
  }
  if (!installed.client_id || !installed.client_secret || !installed.token_uri) {
    throw new SearchConsoleError('search_console_client_missing_required_fields', 'search_console_client_missing_required_fields');
  }
  return installed;
}

function loadEnvCredentials(env = process.env) {
  const clientId = String(env[SEARCH_CONSOLE_ENV_VARS.clientId] || '').trim();
  const clientSecret = String(env[SEARCH_CONSOLE_ENV_VARS.clientSecret] || '').trim();
  const refreshToken = String(env[SEARCH_CONSOLE_ENV_VARS.refreshToken] || '').trim();
  if (!clientId || !clientSecret || !refreshToken) return null;
  return {
    client: {
      client_id: clientId,
      client_secret: clientSecret,
      token_uri: 'https://oauth2.googleapis.com/token'
    },
    token: {
      refresh_token: refreshToken,
      scope: SEARCH_CONSOLE_SCOPE
    }
  };
}

function envCredentialsPresent(env = process.env) {
  return Boolean(loadEnvCredentials(env));
}

function tokenIsUsable(token, now = Date.now()) {
  if (!token.access_token) return false;
  if (!token.expiry_date) return false;
  return Number(token.expiry_date) > now + 60000;
}

function writeTokenAtomically(tokenPath, token) {
  const absolutePath = expandHome(tokenPath);
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true, mode: 0o700 });
  const tempPath = `${absolutePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(token, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tempPath, absolutePath);
  fs.chmodSync(absolutePath, 0o600);
}

function classifyHttpError(status, body) {
  const text = `${JSON.stringify(body || {})}`.toLowerCase();
  if (status === 401 || text.includes('invalid_grant')) return 'oauth_error';
  if (status === 403 && (text.includes('quota') || text.includes('rate'))) return 'quota_or_rate_limit';
  if (status === 403) return 'permission_error';
  if (status === 404) return 'property_unavailable';
  if (status === 429) return 'quota_or_rate_limit';
  if (status >= 500) return 'search_console_server_error';
  return 'search_console_api_error';
}

function sanitizeError(error) {
  if (error instanceof SearchConsoleError) {
    return {
      code: error.code,
      message: error.code,
      httpStatus: error.details?.httpStatus || null
    };
  }
  if (error && error.name === 'AbortError') {
    return { code: 'search_console_timeout', message: 'search_console_timeout', httpStatus: null };
  }
  return { code: 'search_console_error', message: 'search_console_error', httpStatus: null };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function requestSignal(timeoutMs) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(timeoutMs);
  }
  return undefined;
}

async function parseJsonResponse(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch (_error) {
    throw new SearchConsoleError('search_console_invalid_json_response', 'search_console_invalid_json_response', {
      httpStatus: response.status
    });
  }
}

class SearchConsoleClient {
  constructor(options = {}) {
    this.tokenPath = expandHome(options.tokenPath || DEFAULT_TOKEN_PATH);
    this.clientPath = expandHome(options.clientPath || DEFAULT_CLIENT_PATH);
    this.env = options.env || process.env;
    this.envCredentials = options.envCredentials || loadEnvCredentials(this.env);
    this.runtimeToken = null;
    this.fetchImpl = options.fetchImpl || fetch;
    this.timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
    this.retries = options.retries ?? DEFAULT_RETRIES;
  }

  getCredentialStatus() {
    const status = {
      credentialMode: this.envCredentials ? 'environment' : 'local_files',
      tokenPath: this.tokenPath,
      clientPath: this.clientPath,
      envClientConfigured: Boolean(this.envCredentials?.client?.client_id),
      envClientSecretConfigured: Boolean(this.envCredentials?.client?.client_secret),
      envRefreshTokenConfigured: Boolean(this.envCredentials?.token?.refresh_token),
      tokenFilePresent: fs.existsSync(this.tokenPath),
      clientFilePresent: fs.existsSync(this.clientPath),
      tokenPermissionsSafe: false,
      clientPermissionsSafe: false,
      tokenStructurallyValid: false,
      clientStructurallyValid: false,
      requiredScopePresent: false
    };

    if (this.envCredentials) {
      status.tokenStructurallyValid = true;
      status.clientStructurallyValid = true;
      status.requiredScopePresent = true;
      return status;
    }

    try {
      assertSafeFilePermissions(this.tokenPath, 'search_console_token');
      status.tokenPermissionsSafe = true;
      const token = loadToken(this.tokenPath);
      status.tokenStructurallyValid = true;
      status.requiredScopePresent = !token.scope || String(token.scope).split(/\s+/).includes(SEARCH_CONSOLE_SCOPE);
    } catch (_error) {
      // Status remains sanitized and value-free.
    }

    try {
      assertSafeFilePermissions(this.clientPath, 'search_console_client');
      status.clientPermissionsSafe = true;
      loadDesktopClient(this.clientPath);
      status.clientStructurallyValid = true;
    } catch (_error) {
      // Status remains sanitized and value-free.
    }

    return status;
  }

  validateCredentialFiles() {
    if (this.envCredentials) return true;
    loadToken(this.tokenPath);
    loadDesktopClient(this.clientPath);
    return true;
  }

  async ensureAccessToken() {
    if (this.envCredentials) {
      if (this.runtimeToken && tokenIsUsable(this.runtimeToken)) return this.runtimeToken.access_token;
      return this.refreshAccessToken(this.envCredentials.token);
    }
    const token = loadToken(this.tokenPath);
    if (tokenIsUsable(token)) return token.access_token;
    return this.refreshAccessToken(token);
  }

  async refreshAccessToken(existingToken) {
    if (!existingToken.refresh_token) {
      throw new SearchConsoleError('search_console_token_refresh_token_missing', 'search_console_token_refresh_token_missing');
    }
    const client = this.envCredentials ? this.envCredentials.client : loadDesktopClient(this.clientPath);
    const response = await this.fetchImpl(client.token_uri, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      signal: requestSignal(this.timeoutMs),
      body: new URLSearchParams({
        client_id: client.client_id,
        client_secret: client.client_secret,
        refresh_token: existingToken.refresh_token,
        grant_type: 'refresh_token'
      })
    });
    const body = await parseJsonResponse(response);
    if (!response.ok) {
      throw new SearchConsoleError(classifyHttpError(response.status, body), classifyHttpError(response.status, body), {
        httpStatus: response.status
      });
    }
    if (!body.access_token || !body.expires_in) {
      throw new SearchConsoleError('search_console_refresh_missing_token_response', 'search_console_refresh_missing_token_response');
    }
    if (body.scope && !String(body.scope).split(/\s+/).includes(SEARCH_CONSOLE_SCOPE)) {
      throw new SearchConsoleError('search_console_refresh_missing_required_scope', 'search_console_refresh_missing_required_scope');
    }

    const refreshedToken = {
      ...existingToken,
      token_type: body.token_type || existingToken.token_type || 'Bearer',
      scope: body.scope || existingToken.scope || SEARCH_CONSOLE_SCOPE,
      access_token: body.access_token,
      expiry_date: Date.now() + Number(body.expires_in) * 1000,
      refresh_token: body.refresh_token || existingToken.refresh_token
    };
    if (this.envCredentials) {
      this.runtimeToken = refreshedToken;
    } else {
      writeTokenAtomically(this.tokenPath, refreshedToken);
    }
    return refreshedToken.access_token;
  }

  async requestJson(url, options = {}) {
    const accessToken = await this.ensureAccessToken();
    let lastError = null;
    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      try {
        const response = await this.fetchImpl(url, {
          ...options,
          headers: {
            ...(options.headers || {}),
            authorization: `Bearer ${accessToken}`,
            accept: 'application/json'
          },
          signal: requestSignal(this.timeoutMs)
        });
        const body = await parseJsonResponse(response);
        if (response.ok) return body;
        const code = classifyHttpError(response.status, body);
        if ((response.status === 429 || response.status >= 500) && attempt < this.retries) {
          await sleep(250 * (2 ** attempt));
          continue;
        }
        throw new SearchConsoleError(code, code, { httpStatus: response.status });
      } catch (error) {
        lastError = error;
        if (error instanceof SearchConsoleError && error.code !== 'quota_or_rate_limit' && error.code !== 'search_console_server_error') {
          throw error;
        }
        if (attempt < this.retries) {
          await sleep(250 * (2 ** attempt));
          continue;
        }
      }
    }
    throw lastError || new SearchConsoleError('search_console_request_failed', 'search_console_request_failed');
  }

  async listSites() {
    const body = await this.requestJson(`${API_BASE}/sites`);
    if (!Array.isArray(body.siteEntry)) return [];
    return body.siteEntry.map((site) => ({
      siteUrl: site.siteUrl,
      permissionLevel: site.permissionLevel || 'not_available'
    }));
  }

  async validatePropertyAccess(property = SEARCH_CONSOLE_PROPERTY) {
    const sites = await this.listSites();
    const match = sites.find((site) => site.siteUrl === property);
    if (!match) {
      throw new SearchConsoleError('search_console_property_unavailable', 'search_console_property_unavailable');
    }
    return { property: match.siteUrl, permissionLevel: match.permissionLevel, sites };
  }

  async querySearchAnalytics(property, request = {}) {
    const url = `${API_BASE}/sites/${encodeURIComponent(property)}/searchAnalytics/query`;
    const rowLimit = Math.min(Number(request.rowLimit || 25000), 25000);
    const rows = [];
    let startRow = Number(request.startRow || 0);
    let page = 0;

    while (page < 20) {
      const body = await this.requestJson(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...request,
          rowLimit,
          startRow
        })
      });
      const batch = Array.isArray(body.rows) ? body.rows : [];
      rows.push(...batch);
      if (batch.length < rowLimit) break;
      startRow += rowLimit;
      page += 1;
    }

    return rows;
  }
}

module.exports = {
  DEFAULT_CLIENT_PATH,
  DEFAULT_TOKEN_PATH,
  SEARCH_CONSOLE_ENV_VARS,
  SEARCH_CONSOLE_PROPERTY,
  SEARCH_CONSOLE_SCOPE,
  SearchConsoleClient,
  SearchConsoleError,
  assertSafeFilePermissions,
  envCredentialsPresent,
  loadEnvCredentials,
  loadDesktopClient,
  loadToken,
  sanitizeError,
  tokenIsUsable,
  writeTokenAtomically
};
