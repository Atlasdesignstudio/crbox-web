# Google Ads Credentials Setup

Phase 3E-Fix prepares local credentials for the read-only Google Ads account preflight.

This document does not contain secrets and does not authorize any Google Ads write action.

## Required Local Variables

- `GOOGLE_ADS_CUSTOMER_ID`: target Google Ads customer account.
- `GOOGLE_ADS_DEVELOPER_TOKEN`: approved Google Ads API developer token.
- `GOOGLE_ADS_CLIENT_ID`: OAuth client ID for the local Marketing Ops tooling.
- `GOOGLE_ADS_CLIENT_SECRET`: OAuth client secret for the same OAuth client.
- `GOOGLE_ADS_REFRESH_TOKEN`: refresh token generated for `https://www.googleapis.com/auth/adwords`.

## Optional Local Variables

- `GOOGLE_ADS_LOGIN_CUSTOMER_ID`: MCC or manager account ID, required when accessing a client account through a manager.

## Safe Verification

Run:

```bash
node scripts/marketing-ops/google-ads-credentials-setup-check.js
```

The helper checks presence only. It does not print secret values, does not call Google Ads APIs, and does not mutate any platform account.

After credentials are present, run:

```bash
npm run marketing:google-ads:account-preflight
```

The preflight is read-only and must not create conversion actions, import conversions, create campaigns, or modify GA4, GTM, Google Ads, Meta, or runtime files.

Never commit `.env`.
