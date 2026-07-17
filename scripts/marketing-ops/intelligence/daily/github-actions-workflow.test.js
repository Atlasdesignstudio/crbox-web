'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  SearchConsoleClient,
  envCredentialsPresent
} = require('../../search-console-client');
const { buildPreflight } = require('../../ci-preflight');
const { githubMetadata } = require('../../daily-analysis');
const { validateManifest } = require('../../daily-analysis-validate');

const root = path.resolve(__dirname, '../../../..');
const workflowPath = path.join(root, '.github/workflows/marketing-intelligence-daily.yml');

function tempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'crbox-workflow-test-'));
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function completeEnv() {
  return {
    GOOGLE_CLIENT_ID: 'configured',
    GOOGLE_CLIENT_SECRET: 'configured',
    GOOGLE_REFRESH_TOKEN: 'configured',
    GA4_PROPERTY_ID: 'configured',
    GOOGLE_ADS_CLIENT_ID: 'configured',
    GOOGLE_ADS_CLIENT_SECRET: 'configured',
    GOOGLE_ADS_REFRESH_TOKEN: 'configured',
    GOOGLE_ADS_DEVELOPER_TOKEN: 'configured',
    GOOGLE_ADS_CUSTOMER_ID: 'configured',
    GOOGLE_ADS_LOGIN_CUSTOMER_ID: 'configured',
    GOOGLE_SEARCH_CONSOLE_CLIENT_ID: 'configured',
    GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET: 'configured',
    GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN: 'configured',
    GOOGLE_SEARCH_CONSOLE_PROPERTY: 'sc-domain:crbox.cr'
  };
}

test('Search Console supports CI environment credentials without local files', () => {
  const env = completeEnv();
  assert.equal(envCredentialsPresent(env), true);
  const client = new SearchConsoleClient({
    env,
    tokenPath: path.join(tempRoot(), 'missing-token.json'),
    clientPath: path.join(tempRoot(), 'missing-client.json')
  });
  const status = client.getCredentialStatus();
  assert.equal(status.credentialMode, 'environment');
  assert.equal(status.tokenStructurallyValid, true);
  assert.equal(status.clientStructurallyValid, true);
  assert.equal(status.requiredScopePresent, true);
});

test('Search Console falls back to local credential mode when CI env is incomplete', () => {
  const client = new SearchConsoleClient({ env: {} });
  assert.equal(client.getCredentialStatus().credentialMode, 'local_files');
});

test('CI preflight reports only configured or missing statuses', () => {
  const preflight = buildPreflight(completeEnv());
  assert.equal(preflight.status, 'pass');
  assert.equal(preflight.missing.length, 0);
  const serialized = JSON.stringify(preflight);
  assert.equal(serialized.includes('configured'), true);
  assert.equal(serialized.includes('GOOGLE_REFRESH_TOKEN'), true);
  assert.equal(serialized.includes('test-refresh-token'), false);
});

test('CI preflight fails before partial API calls when required secrets are missing', () => {
  const preflight = buildPreflight({
    GOOGLE_CLIENT_ID: 'configured'
  });
  assert.equal(preflight.status, 'failed_missing_configuration');
  assert.ok(preflight.missing.some((item) => item.includes('GOOGLE_CLIENT_SECRET')));
});

test('daily manifest includes GitHub Actions metadata without credential fields', () => {
  const metadata = githubMetadata({
    GITHUB_ACTIONS: 'true',
    GITHUB_RUN_ID: '123',
    GITHUB_RUN_ATTEMPT: '2',
    GITHUB_SHA: 'abc123',
    GITHUB_REF_NAME: 'main',
    GITHUB_EVENT_NAME: 'workflow_dispatch'
  });
  assert.deepEqual(metadata, {
    github_actions: true,
    github_run_id: '123',
    github_run_attempt: '2',
    git_commit_sha: 'abc123',
    branch: 'main',
    trigger_type: 'workflow_dispatch'
  });
  assert.equal(JSON.stringify(metadata).includes('TOKEN'), false);
});

test('manifest validator maps success_with_warnings to workflow success', () => {
  const rootDir = tempRoot();
  writeJson(path.join(rootDir, 'docs/marketing-ops-daily/latest/execution-manifest.json'), {
    run_id: 'test-run',
    start_time: '2026-07-17T01:00:00.000Z',
    end_time: '2026-07-17T01:01:00.000Z',
    final_platform_status: 'success_with_warnings',
    source_statuses: { ga4: 'success', google_ads: 'success', search_console: 'success' },
    comparability: { status: 'directional_comparison' },
    artifact_paths: {},
    warnings: ['source_comparability: directional_comparison'],
    failures: []
  });
  const validation = validateManifest(rootDir);
  assert.equal(validation.status, 'pass');
  assert.equal(validation.workflowOutcome, 'success');
});

test('manifest validator maps partial status to workflow failure', () => {
  const rootDir = tempRoot();
  writeJson(path.join(rootDir, 'docs/marketing-ops-daily/latest/execution-manifest.json'), {
    run_id: 'test-run',
    start_time: '2026-07-17T01:00:00.000Z',
    end_time: '2026-07-17T01:01:00.000Z',
    final_platform_status: 'partial',
    source_statuses: { ga4: 'success', google_ads: 'failed', search_console: 'success' },
    comparability: { status: 'partially_comparable' },
    artifact_paths: {},
    warnings: [],
    failures: ['google_ads: permission_error']
  });
  const validation = validateManifest(rootDir);
  assert.equal(validation.status, 'pass');
  assert.equal(validation.workflowOutcome, 'failure');
});

test('workflow is manual-validation only and uses least-privilege permissions', () => {
  const workflow = fs.readFileSync(workflowPath, 'utf8');
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^\s+schedule:/m);
  assert.match(workflow, /#\s+schedule:/);
  assert.match(workflow, /permissions:\n\s+contents: read/);
  assert.doesNotMatch(workflow, /contents: write/);
  assert.match(workflow, /cancel-in-progress: false/);
  assert.match(workflow, /timeout-minutes: 30/);
});

test('workflow runs preflight, daily analysis, manifest validation, and artifact upload', () => {
  const workflow = fs.readFileSync(workflowPath, 'utf8');
  assert.match(workflow, /npm run marketing:ci-preflight/);
  assert.match(workflow, /npm run marketing:daily-analysis -- --profile=/);
  assert.match(workflow, /npm run marketing:daily-analysis:validate/);
  assert.match(workflow, /actions\/upload-artifact@v4/);
  assert.match(workflow, /retention-days: 60/);
});
