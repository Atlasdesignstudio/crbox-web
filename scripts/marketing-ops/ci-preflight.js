'use strict';

const fs = require('fs');
const path = require('path');

const { repoRoot } = require('./config');
const { SEARCH_CONSOLE_ENV_VARS } = require('./search-console-client');

const REQUIRED_SECRET_GROUPS = Object.freeze({
  ga4: [
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'GOOGLE_REFRESH_TOKEN',
    'GA4_PROPERTY_ID'
  ],
  google_ads: [
    'GOOGLE_ADS_CLIENT_ID',
    'GOOGLE_ADS_CLIENT_SECRET',
    'GOOGLE_ADS_REFRESH_TOKEN',
    'GOOGLE_ADS_DEVELOPER_TOKEN',
    'GOOGLE_ADS_CUSTOMER_ID',
    'GOOGLE_ADS_LOGIN_CUSTOMER_ID'
  ],
  search_console: [
    SEARCH_CONSOLE_ENV_VARS.clientId,
    SEARCH_CONSOLE_ENV_VARS.clientSecret,
    SEARCH_CONSOLE_ENV_VARS.refreshToken,
    SEARCH_CONSOLE_ENV_VARS.property
  ]
});

function configured(name, env = process.env) {
  return String(env[name] || '').trim().length > 0;
}

function statusForSecret(name, env = process.env) {
  return {
    name,
    status: configured(name, env) ? 'configured' : 'missing'
  };
}

function buildPreflight(env = process.env) {
  const groups = Object.fromEntries(
    Object.entries(REQUIRED_SECRET_GROUPS).map(([group, names]) => [
      group,
      names.map((name) => statusForSecret(name, env))
    ])
  );
  const missing = Object.entries(groups).flatMap(([group, statuses]) => (
    statuses.filter((item) => item.status !== 'configured').map((item) => `${group}:${item.name}`)
  ));
  return {
    status: missing.length ? 'failed_missing_configuration' : 'pass',
    generated_at: new Date().toISOString(),
    required_secret_groups: groups,
    missing,
    safety: {
      valuesPrinted: false,
      platformWritesMade: false,
      credentialFilesWritten: false
    }
  };
}

function writePreflight(root, preflight) {
  const outputDir = path.join(root, 'docs/marketing-ops-daily/latest');
  fs.mkdirSync(outputDir, { recursive: true });
  const filePath = path.join(outputDir, 'ci-preflight.json');
  fs.writeFileSync(filePath, `${JSON.stringify(preflight, null, 2)}\n`);
  return filePath;
}

function summaryLines(preflight, filePath) {
  return [
    `CI preflight status: ${preflight.status}`,
    `GA4 configuration: ${preflight.required_secret_groups.ga4.every((item) => item.status === 'configured') ? 'configured' : 'missing'}`,
    `Google Ads configuration: ${preflight.required_secret_groups.google_ads.every((item) => item.status === 'configured') ? 'configured' : 'missing'}`,
    `Search Console configuration: ${preflight.required_secret_groups.search_console.every((item) => item.status === 'configured') ? 'configured' : 'missing'}`,
    `Missing entries: ${preflight.missing.length ? preflight.missing.join(', ') : 'none'}`,
    `Preflight artifact: ${filePath}`,
    'Mutation statement: no Google Ads, GA4, Search Console, GTM, website, credential, or production changes were performed.'
  ];
}

function runCiPreflight(root = repoRoot(), env = process.env) {
  const preflight = buildPreflight(env);
  const filePath = writePreflight(root, preflight);
  return { preflight, filePath };
}

if (require.main === module) {
  const result = runCiPreflight(repoRoot());
  for (const line of summaryLines(result.preflight, result.filePath)) console.log(line);
  if (result.preflight.status !== 'pass') process.exitCode = 1;
}

module.exports = {
  REQUIRED_SECRET_GROUPS,
  buildPreflight,
  runCiPreflight,
  summaryLines
};
