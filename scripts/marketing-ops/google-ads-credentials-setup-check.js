'use strict';

const fs = require('fs');
const path = require('path');

const REQUIRED_VARS = Object.freeze([
  'GOOGLE_ADS_CUSTOMER_ID',
  'GOOGLE_ADS_DEVELOPER_TOKEN',
  'GOOGLE_ADS_CLIENT_ID',
  'GOOGLE_ADS_CLIENT_SECRET',
  'GOOGLE_ADS_REFRESH_TOKEN'
]);

const OPTIONAL_VARS = Object.freeze([
  'GOOGLE_ADS_LOGIN_CUSTOMER_ID'
]);

function loadDotEnv(root) {
  const envPath = path.join(root, '.env');
  if (!fs.existsSync(envPath)) return {};
  const values = {};
  const text = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of text.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator < 0) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

function normalizeCustomerId(value) {
  return String(value || '').replace(/[^0-9]/gu, '');
}

function maskCustomerId(value) {
  const normalized = normalizeCustomerId(value);
  if (!normalized) return 'missing';
  if (normalized.length <= 4) return '****';
  return `${normalized.slice(0, 3)}...${normalized.slice(-4)}`;
}

function present(value) {
  return Boolean(value && String(value).trim());
}

function main() {
  const env = {
    ...process.env,
    ...loadDotEnv(process.cwd())
  };
  const missingRequired = REQUIRED_VARS.filter((name) => !present(env[name]));

  console.log('Google Ads credentials setup check');
  console.log('Mode: presence_only_no_api_calls');
  console.log('');
  console.log('Required variables:');
  for (const name of REQUIRED_VARS) {
    const status = present(env[name]) ? 'present' : 'missing';
    const masked = name.endsWith('CUSTOMER_ID') && present(env[name]) ? ` (${maskCustomerId(env[name])})` : '';
    console.log(`- ${name}: ${status}${masked} [required]`);
  }
  console.log('');
  console.log('Optional variables:');
  for (const name of OPTIONAL_VARS) {
    const status = present(env[name]) ? 'present' : 'missing';
    const masked = name.endsWith('CUSTOMER_ID') && present(env[name]) ? ` (${maskCustomerId(env[name])})` : '';
    console.log(`- ${name}: ${status}${masked} [optional]`);
  }
  console.log('');
  console.log(`Missing required variables: ${missingRequired.length ? missingRequired.join(', ') : 'none'}`);
  console.log('Google Ads API calls made: false');
  console.log('Secrets printed: false');
  console.log('Tokens printed: false');
  console.log('Platform writes made: false');

  if (missingRequired.length) process.exitCode = 1;
}

main();
