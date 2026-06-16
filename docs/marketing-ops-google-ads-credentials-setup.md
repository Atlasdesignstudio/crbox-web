# CRBOX Google Ads Credentials Setup

## Summary

Phase 3E is currently blocked because the local Google Ads credentials and account ID are not configured.

Current status:

- `blocked_missing_google_ads_credentials`
- `blocked_missing_google_ads_account_id`

This is expected until the required Google Ads environment variables are added locally or in the secure runtime where the Marketing Ops Agent runs.

This guide does not connect Google Ads, import conversions, create conversion actions, create campaigns, or modify any platform.

## Required Environment Variables

| Variable | Required | Purpose | Where to get it |
| --- | --- | --- | --- |
| `GOOGLE_ADS_CUSTOMER_ID` | Yes | The Google Ads customer account to inspect in read-only preflight. | Google Ads account switcher or account settings. Use the customer account that owns the planned conversion actions. |
| `GOOGLE_ADS_LOGIN_CUSTOMER_ID` | Optional | Manager/MCC customer ID used for API access when the target account is under a manager account. | Google Ads manager account. Only needed if API access requires logging in through an MCC/manager account. |
| `GOOGLE_ADS_DEVELOPER_TOKEN` | Yes | Authorizes Google Ads API access for the developer account. | Google Ads API Center in the Google Ads manager/developer account. |
| `GOOGLE_ADS_CLIENT_ID` | Yes | OAuth client ID for Google API authentication. | Google Cloud Console OAuth client configuration. |
| `GOOGLE_ADS_CLIENT_SECRET` | Yes | OAuth client secret for the OAuth client. | Google Cloud Console OAuth client configuration. |
| `GOOGLE_ADS_REFRESH_TOKEN` | Yes | Refresh token granted for Google Ads API read access. | OAuth consent and token exchange flow for the configured OAuth client and Google Ads user. |

## Safe Setup Rules

- Add the values only to a local ignored `.env` file or a secure secrets manager.
- Never commit `.env`.
- Never paste secrets into GitHub issues, PRs, chat, logs, docs, or screenshots.
- Never print refresh tokens, developer tokens, client secrets, access tokens, or authorization codes.
- Keep `GOOGLE_ADS_LOGIN_CUSTOMER_ID` blank unless an MCC/manager login customer is required.
- Use customer IDs without dashes if possible; the helper also tolerates dashed IDs.

## Presence-Only Validation

Run the local helper to check which variables are present without printing values:

```bash
node scripts/marketing-ops/google-ads-credentials-setup-check.js
```

The helper:

- Checks required variable presence only.
- Masks customer IDs.
- Does not print secret values.
- Does not call Google Ads APIs.
- Does not modify Google Ads, GA4, GTM, Meta, or runtime files.

## Preflight Verification After Setup

After adding the credentials safely, rerun:

```bash
npm run marketing:google-ads:account-preflight
```

Expected outcomes:

- If credentials and account access work: `read_only_preflight_pass_with_findings`
- If credentials exist but access is incomplete: a sanitized access error such as `blocked_google_ads_api_access_unavailable`
- If account ID is still missing: `blocked_missing_google_ads_account_id`
- If credentials are still missing: `blocked_missing_google_ads_credentials`

## Next Phase

If the read-only preflight succeeds, proceed to:

`Phase 3F - Google Ads Apply Payload Final Review`

If credentials or access remain blocked, continue:

`Phase 3E-Fix - Google Ads Credentials / Account Access Setup`

## Safety Confirmation

- Google Ads writes made: false
- Google Ads conversions created/imported: false
- Google Ads campaigns created: false
- GA4 writes made: false
- GTM writes made: false
- GTM published: false
- Meta touched: false
- Runtime files touched: false
- Secrets printed: false
- Tokens printed: false
- PII printed: false
- Raw click IDs printed: false
