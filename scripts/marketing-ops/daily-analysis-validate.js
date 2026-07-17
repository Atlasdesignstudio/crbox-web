'use strict';

const fs = require('fs');
const path = require('path');

const { repoRoot } = require('./config');

const SUCCESS_STATUSES = new Set(['success', 'success_with_warnings']);

function loadManifest(root = repoRoot()) {
  const manifestPath = path.join(root, 'docs/marketing-ops-daily/latest/execution-manifest.json');
  if (!fs.existsSync(manifestPath)) {
    return {
      status: 'failed',
      manifestPath,
      manifest: null,
      errors: ['execution_manifest_missing']
    };
  }
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    return { status: 'loaded', manifestPath, manifest, errors: [] };
  } catch (_error) {
    return {
      status: 'failed',
      manifestPath,
      manifest: null,
      errors: ['execution_manifest_invalid_json']
    };
  }
}

function validateManifest(root = repoRoot()) {
  const loaded = loadManifest(root);
  if (!loaded.manifest) return loaded;
  const errors = [];
  const manifest = loaded.manifest;
  if (!manifest.run_id) errors.push('run_id_missing');
  if (!manifest.start_time || !manifest.end_time) errors.push('run_timestamps_missing');
  if (!manifest.final_platform_status) errors.push('final_platform_status_missing');
  if (!manifest.source_statuses) errors.push('source_statuses_missing');
  if (!manifest.comparability?.status) errors.push('comparability_status_missing');
  if (!manifest.artifact_paths) errors.push('artifact_paths_missing');
  const status = manifest.final_platform_status;
  const workflowOutcome = SUCCESS_STATUSES.has(status) ? 'success' : 'failure';
  return {
    status: errors.length ? 'failed' : 'pass',
    workflowOutcome,
    manifestPath: loaded.manifestPath,
    manifest,
    errors
  };
}

function summaryLines(validation) {
  const status = validation.manifest?.final_platform_status || 'not_available';
  return [
    `Manifest validation status: ${validation.status}`,
    `Execution manifest status: ${status}`,
    `Workflow outcome: ${validation.workflowOutcome || 'failure'}`,
    `Comparability: ${validation.manifest?.comparability?.status || 'not_available'}`,
    `Warnings: ${validation.manifest?.warnings?.length ? validation.manifest.warnings.join('; ') : 'none'}`,
    `Failures: ${validation.manifest?.failures?.length ? validation.manifest.failures.join('; ') : 'none'}`,
    `Manifest: ${validation.manifestPath}`,
    'Mutation statement: no Google Ads, GA4, Search Console, GTM, website, credential, or production changes were performed.'
  ];
}

if (require.main === module) {
  const validation = validateManifest(repoRoot());
  for (const line of summaryLines(validation)) console.log(line);
  if (validation.status !== 'pass' || validation.workflowOutcome !== 'success') process.exitCode = 1;
}

module.exports = {
  SUCCESS_STATUSES,
  loadManifest,
  validateManifest,
  summaryLines
};
