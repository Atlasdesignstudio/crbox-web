'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  SearchConsoleClient,
  SearchConsoleError,
  loadToken,
  tokenIsUsable
} = require('./search-console-client');
const {
  addDays,
  buildDateAvailability,
  classifyQuery,
  compareSummaries,
  detectLegacyUrlSignal,
  detectOpportunities,
  rowsToCsv,
  summarizeRows
} = require('./search-console-transforms');
const { runSearchConsoleReport } = require('./search-console-report');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'crbox-search-console-test-'));
}

function writeJson(filePath, data, mode = 0o600) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, { mode });
  fs.chmodSync(filePath, mode);
}

function tokenFixture(overrides = {}) {
  return {
    refresh_token: 'test-refresh-token',
    scope: 'https://www.googleapis.com/auth/webmasters.readonly',
    ...overrides
  };
}

function clientFixture() {
  return {
    installed: {
      client_id: 'test-client-id',
      client_secret: 'test-client-secret',
      token_uri: 'https://oauth2.googleapis.com/token',
      redirect_uris: ['http://localhost']
    }
  };
}

function captureThrow(fn) {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('Expected function to throw');
}

test('missing token file is reported safely', () => {
  const error = captureThrow(() => loadToken(path.join(makeTempDir(), 'missing.json')));
  assert.ok(error instanceof SearchConsoleError);
  assert.equal(error.code, 'search_console_token_missing');
});

test('invalid token JSON is rejected', () => {
  const filePath = path.join(makeTempDir(), 'token.json');
  fs.writeFileSync(filePath, '{not-json', { mode: 0o600 });
  const error = captureThrow(() => loadToken(filePath));
  assert.ok(error instanceof SearchConsoleError);
  assert.equal(error.code, 'search_console_token_invalid_json');
});

test('unsafe token permissions are rejected', () => {
  const filePath = path.join(makeTempDir(), 'token.json');
  writeJson(filePath, tokenFixture(), 0o644);
  const error = captureThrow(() => loadToken(filePath));
  assert.ok(error instanceof SearchConsoleError);
  assert.equal(error.code, 'search_console_token_unsafe_permissions');
});

test('missing client JSON blocks refresh without deleting token', async () => {
  const dir = makeTempDir();
  const tokenPath = path.join(dir, 'token.json');
  writeJson(tokenPath, tokenFixture());
  const client = new SearchConsoleClient({
    tokenPath,
    clientPath: path.join(dir, 'missing-client.json'),
    fetchImpl: async () => {
      throw new Error('should not be called');
    }
  });
  await assert.rejects(() => client.ensureAccessToken(), /search_console_client_missing/);
  const token = JSON.parse(fs.readFileSync(tokenPath, 'utf8'));
  assert.equal(token.refresh_token, 'test-refresh-token');
});

test('refresh failure returns a sanitized OAuth error', async () => {
  const dir = makeTempDir();
  const tokenPath = path.join(dir, 'token.json');
  const clientPath = path.join(dir, 'client.json');
  writeJson(tokenPath, tokenFixture());
  writeJson(clientPath, clientFixture());
  const client = new SearchConsoleClient({
    tokenPath,
    clientPath,
    fetchImpl: async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })
  });
  await assert.rejects(async () => client.ensureAccessToken(), (error) => error.code === 'oauth_error');
});

test('property unavailable is reported when accessible sites omit CRBOX', async () => {
  const dir = makeTempDir();
  const tokenPath = path.join(dir, 'token.json');
  writeJson(tokenPath, tokenFixture({
    access_token: 'usable-access-token',
    expiry_date: Date.now() + 3600000
  }));
  const client = new SearchConsoleClient({
    tokenPath,
    clientPath: path.join(dir, 'client.json'),
    fetchImpl: async () => new Response(JSON.stringify({
      siteEntry: [{ siteUrl: 'https://example.com/', permissionLevel: 'siteOwner' }]
    }), { status: 200 })
  });
  await assert.rejects(() => client.validatePropertyAccess('sc-domain:crbox.cr'), /search_console_property_unavailable/);
});

test('empty API response generates a blocked-but-valid report artifact set', async () => {
  const root = makeTempDir();
  const fakeClient = {
    getCredentialStatus: () => ({ tokenFilePresent: true, clientFilePresent: true }),
    validatePropertyAccess: async () => ({
      permissionLevel: 'siteOwner',
      sites: [{ siteUrl: 'sc-domain:crbox.cr', permissionLevel: 'siteOwner' }]
    }),
    querySearchAnalytics: async () => []
  };
  const result = await runSearchConsoleReport(root, { client: fakeClient, today: '2026-07-17' });
  assert.equal(result.report.search_console.complete_days, 0);
  assert.ok(fs.existsSync(result.paths.json));
  assert.ok(fs.existsSync(result.paths.markdown));
});

test('fewer than seven available days are reported without failing', () => {
  const availability = buildDateAvailability({
    today: '2026-07-17',
    dailyRows: [
      { date: '2026-07-12', clicks: 1, impressions: 10 },
      { date: '2026-07-14', clicks: 1, impressions: 10 },
      { date: '2026-07-15', clicks: 1, impressions: 10 }
    ]
  });
  assert.equal(availability.complete_days, 3);
  assert.deepEqual(availability.missing_days, ['2026-07-09', '2026-07-10', '2026-07-11', '2026-07-13']);
});

test('equal-length comparison period is created from complete available days', () => {
  const availability = buildDateAvailability({
    today: '2026-07-17',
    dailyRows: ['2026-07-13', '2026-07-14', '2026-07-15'].map((date) => ({ date }))
  });
  assert.equal(availability.complete_days, 3);
  assert.equal(availability.comparison_date_range.start_date, '2026-07-06');
  assert.equal(availability.comparison_date_range.end_date, '2026-07-08');
});

test('zero baseline comparison avoids invalid percentage math', () => {
  const comparison = compareSummaries({ clicks: 3, impressions: 10, ctr: 0.3, average_position: 4 }, {});
  assert.equal(comparison.clicks.percent_difference, null);
  assert.equal(comparison.impressions.percent_difference, null);
});

test('CTR comparison math reports direction', () => {
  const comparison = compareSummaries({ ctr: 0.08 }, { ctr: 0.04 });
  assert.equal(comparison.ctr.direction, 'improving');
  assert.equal(comparison.ctr.percent_difference, 1);
});

test('average-position comparison treats lower as better', () => {
  const comparison = compareSummaries({ average_position: 4.5 }, { average_position: 7.1 });
  assert.equal(comparison.average_position.direction, 'improving');
});

test('brand classification matches CRBOX terms without broad substring false positives', () => {
  assert.equal(classifyQuery('crbox login'), 'brand');
  assert.equal(classifyQuery('CR Box Costa Rica'), 'brand');
  assert.equal(classifyQuery('microbox courier'), 'non-brand');
});

test('non-brand classification works for courier demand', () => {
  assert.equal(classifyQuery('casilleros costa rica'), 'non-brand');
});

test('unknown classification works for empty query values', () => {
  assert.equal(classifyQuery(''), 'unknown');
});

test('high-impression low-CTR query signal is detected', () => {
  const opportunities = detectOpportunities({
    queries: [{ query: 'casillero miami', clicks: 1, impressions: 200, ctr: 0.005, average_position: 8 }]
  });
  assert.ok(opportunities.some((item) => item.type === 'high_impressions_low_ctr_query'));
});

test('position 4 to 15 signal is detected', () => {
  const opportunities = detectOpportunities({
    queries: [{ query: 'courier costa rica', clicks: 2, impressions: 30, ctr: 0.066, average_position: 6 }]
  });
  assert.ok(opportunities.some((item) => item.type === 'ranking_position_4_to_15_query'));
});

test('legacy URL detection flags obsolete patterns', () => {
  assert.equal(detectLegacyUrlSignal('https://legacy.crbox.cr/old'), 'legacy_url_in_search_console');
});

test('admin URL detection flags admin subdomains', () => {
  assert.equal(detectLegacyUrlSignal('https://admin.crbox.cr/'), 'admin_url_in_search_console');
});

test('HTTP URL detection flags insecure search URLs', () => {
  assert.equal(detectLegacyUrlSignal('http://crbox.cr/tarifas.html'), 'http_url_in_search_console');
});

test('homepage dependency signal is detected', () => {
  const opportunities = detectOpportunities({
    pages: [
      { page: 'https://crbox.cr/', clicks: 20, impressions: 700, ctr: 0.028, average_position: 3 },
      { page: 'https://crbox.cr/cotizar.html', clicks: 5, impressions: 100, ctr: 0.05, average_position: 5 }
    ]
  });
  assert.ok(opportunities.some((item) => item.type === 'homepage_dependency_signal'));
});

test('cannibalization signal is detected across query-page rows', () => {
  const opportunities = detectOpportunities({
    queryPages: [
      { query: 'casillero costa rica', page: 'https://crbox.cr/', impressions: 20, clicks: 1 },
      { query: 'casillero costa rica', page: 'https://crbox.cr/cotizar.html', impressions: 15, clicks: 1 }
    ]
  });
  assert.ok(opportunities.some((item) => item.type === 'possible_query_page_cannibalization'));
});

test('CSV writer escapes values deterministically', () => {
  const csv = rowsToCsv([{ query: 'crbox, login', clicks: 1 }], [{ key: 'query' }, { key: 'clicks' }]);
  assert.equal(csv, 'query,clicks\n"crbox, login",1\n');
});

test('summaries aggregate weighted average position', () => {
  const summary = summarizeRows([
    { clicks: 1, impressions: 10, position: 2 },
    { clicks: 1, impressions: 30, position: 6 }
  ]);
  assert.equal(summary.clicks, 2);
  assert.equal(summary.average_position, 5);
});

test('token usability requires unexpired access token', () => {
  assert.equal(tokenIsUsable({ access_token: 'x', expiry_date: Date.now() + 120000 }), true);
  assert.equal(tokenIsUsable({ access_token: 'x', expiry_date: Date.now() - 1 }), false);
});

test('command router contains the standalone Search Console route', () => {
  const indexSource = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');
  assert.match(indexSource, /case 'search-console'/);
});

test('Search Console modules do not import existing GA4, Ads, or shared OAuth modules', () => {
  const loadedBefore = new Set(Object.keys(require.cache));
  require('./search-console-client');
  require('./search-console-report');
  const newlyLoaded = Object.keys(require.cache).filter((filePath) => !loadedBefore.has(filePath));
  assert.equal(newlyLoaded.some((filePath) => filePath.endsWith('google-auth.js')), false);
  assert.equal(newlyLoaded.some((filePath) => filePath.includes('google-ads-account-preflight.js')), false);
  assert.equal(newlyLoaded.some((filePath) => filePath.includes('ga4-monitoring')), false);
});
