#!/usr/bin/env node
'use strict';

const { repoRoot } = require('./config');
const { loadDotEnv } = require('./env-loader');

const REQUIRED = Object.freeze([
  'GOOGLE_ADS_CUSTOMER_ID',
  'GOOGLE_ADS_DEVELOPER_TOKEN',
  'GOOGLE_ADS_CLIENT_ID',
  'GOOGLE_ADS_CLIENT_SECRET',
  'GOOGLE_ADS_REFRESH_TOKEN'
]);

const OPTIONAL = Object.freeze([
  'GOOGLE_ADS_LOGIN_CUSTOMER_ID'
]);

function present(name) {
  return Boolean(process.env[name] && String(process.env[name]).trim());
}

function maskCustomerId(value) {
  const normalized = String(value || '').replace(/[^0-9]/g, '');
  if (!normalized) return 'not_configured';
  if (normalized.length <= 4) return '****';
  return `${normalized.slice(0, 3)}...${normalized.slice(-4)}`;
}

function statusLine(name, required) {
  const isPresent = present(name);
  if (name.endsWith('CUSTOMER_ID')) {
    return `- ${name}: ${isPresent ? 'present' : 'missing'} (${maskCustomerId(process.env[name])})${required ? ' [required]' : ' [optional]'}`;
  }
  return `- ${name}: ${isPresent ? 'present' : 'missing'}${required ? ' [required]' : ' [optional]'}`;
}

function main() {
  loadDotEnv(repoRoot());
  const missing = REQUIRED.filter((name) => !present(name));

  console.log('Google Ads credentials setup check');
  console.log('Mode: presence_only_no_api_calls');
  console.log('');
  console.log('Required variables:');
  for (const name of REQUIRED) console.log(statusLine(name, true));
  console.log('');
  console.log('Optional variables:');
  for (const name of OPTIONAL) console.log(statusLine(name, false));
  console.log('');
  console.log(`Missing required variables: ${missing.length ? missing.join(', ') : 'none'}`);
  console.log('Google Ads API calls made: false');
  console.log('Secrets printed: false');
  console.log('Tokens printed: false');
  console.log('Platform writes made: false');

  if (missing.length) process.exitCode = 1;
}

main();
