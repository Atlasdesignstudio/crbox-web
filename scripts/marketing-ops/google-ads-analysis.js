'use strict';

const fs = require('fs');
const path = require('path');
const { envValue, missingEnv } = require('./utils');
const { addDays, completeDayPeriods, freshnessStatus, latestCompleteDay, TIMEZONE } = require('./intelligence/daily/date-utils');

const GOOGLE_ADS_API_VERSION = process.env.GOOGLE_ADS_API_VERSION || 'v24';
const REQUEST_TIMEOUT_MS = 15000;
const SCHEMA_VERSION = '1.0';

function normalizeCustomerId(value) {
  return String(value || '').replace(/[^0-9]/g, '');
}

function microsToCurrency(value) {
  return Number((Number(value || 0) / 1000000).toFixed(2));
}

function ratio(numerator, denominator) {
  const den = Number(denominator || 0);
  if (!den) return null;
  return Number((Number(numerator || 0) / den).toFixed(6));
}

function requestSignal() {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  }
  return undefined;
}

function sanitizedError(error) {
  const status = error?.status || 0;
  const text = `${error?.message || ''} ${JSON.stringify(error?.body || {})}`.toLowerCase();
  if (status === 401 || text.includes('invalid_grant')) return 'oauth_error';
  if (status === 403 || text.includes('permission')) return 'permission_error';
  if (text.includes('developer token')) return 'developer_token_error';
  if (status === 429 || text.includes('quota')) return 'quota_or_rate_limit';
  if (status >= 500) return 'google_ads_server_error';
  return 'google_ads_api_error';
}

async function fetchAccessToken(env = process.env) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    signal: requestSignal(),
    body: new URLSearchParams({
      client_id: env.GOOGLE_ADS_CLIENT_ID,
      client_secret: env.GOOGLE_ADS_CLIENT_SECRET,
      refresh_token: env.GOOGLE_ADS_REFRESH_TOKEN,
      grant_type: 'refresh_token'
    })
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error('oauth_token_request_failed');
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return body.access_token;
}

function flattenSearchStreamResponse(chunks) {
  if (!Array.isArray(chunks)) return [];
  return chunks.flatMap((chunk) => chunk.results || []);
}

async function googleAdsSearch(customerId, query, env, accessToken) {
  const headers = {
    authorization: `Bearer ${accessToken}`,
    'developer-token': env.GOOGLE_ADS_DEVELOPER_TOKEN,
    'content-type': 'application/json'
  };
  const loginCustomerId = normalizeCustomerId(env.GOOGLE_ADS_LOGIN_CUSTOMER_ID);
  if (loginCustomerId) headers['login-customer-id'] = loginCustomerId;

  const response = await fetch(
    `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers/${normalizeCustomerId(customerId)}/googleAds:searchStream`,
    {
      method: 'POST',
      headers,
      signal: requestSignal(),
      body: JSON.stringify({ query })
    }
  );
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error('google_ads_search_failed');
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return flattenSearchStreamResponse(body);
}

function metricSummary(metrics = {}) {
  const clicks = Number(metrics.clicks || 0);
  const impressions = Number(metrics.impressions || 0);
  const cost = microsToCurrency(metrics.costMicros || 0);
  const conversions = Number(metrics.conversions || 0);
  return {
    impressions,
    clicks,
    cost,
    ctr: ratio(clicks, impressions),
    average_cpc: clicks ? Number((cost / clicks).toFixed(2)) : null,
    conversions,
    conversion_value: Number(metrics.conversionsValue || 0),
    conversion_rate: ratio(conversions, clicks),
    cpa: conversions ? Number((cost / conversions).toFixed(2)) : null,
    search_impression_share: metrics.searchImpressionShare ?? null,
    search_budget_lost_impression_share: metrics.searchBudgetLostImpressionShare ?? null,
    search_rank_lost_impression_share: metrics.searchRankLostImpressionShare ?? null
  };
}

function campaignRow(result) {
  return {
    campaign_id: result.campaign?.id || null,
    campaign_name: result.campaign?.name || 'not_available',
    status: result.campaign?.status || 'not_available',
    advertising_channel_type: result.campaign?.advertisingChannelType || 'not_available',
    metrics: metricSummary(result.metrics || {})
  };
}

function adGroupRow(result) {
  return {
    campaign_name: result.campaign?.name || 'not_available',
    ad_group_id: result.adGroup?.id || null,
    ad_group_name: result.adGroup?.name || 'not_available',
    status: result.adGroup?.status || 'not_available',
    metrics: metricSummary(result.metrics || {})
  };
}

function keywordRow(result) {
  return {
    campaign_name: result.campaign?.name || 'not_available',
    ad_group_name: result.adGroup?.name || 'not_available',
    criterion_id: result.adGroupCriterion?.criterionId || null,
    keyword_text: result.adGroupCriterion?.keyword?.text || 'not_available',
    match_type: result.adGroupCriterion?.keyword?.matchType || 'not_available',
    status: result.adGroupCriterion?.status || 'not_available',
    quality_score: result.adGroupCriterion?.qualityInfo?.qualityScore ?? null,
    ad_relevance: result.adGroupCriterion?.qualityInfo?.creativeQualityScore || 'not_available',
    expected_ctr: result.adGroupCriterion?.qualityInfo?.searchPredictedCtr || 'not_available',
    landing_page_experience: result.adGroupCriterion?.qualityInfo?.postClickQualityScore || 'not_available',
    metrics: metricSummary(result.metrics || {})
  };
}

function searchTermRow(result) {
  return {
    campaign_name: result.campaign?.name || 'not_available',
    ad_group_name: result.adGroup?.name || 'not_available',
    search_term: result.searchTermView?.searchTerm || 'not_available',
    keyword_text: result.segments?.keyword?.info?.text || 'not_available',
    match_type: result.segments?.keyword?.info?.matchType || 'not_available',
    metrics: metricSummary(result.metrics || {})
  };
}

function dimensionRow(result, dimensionName) {
  return {
    [dimensionName]: result.segments?.[dimensionName] || 'not_available',
    metrics: metricSummary(result.metrics || {})
  };
}

async function querySafe(accessToken, customerId, env, query, warnings, label) {
  try {
    return await googleAdsSearch(customerId, query, env, accessToken);
  } catch (error) {
    warnings.push(`${label}: ${sanitizedError(error)}`);
    return [];
  }
}

function whereDate(period) {
  return `segments.date BETWEEN '${period.start_date}' AND '${period.end_date}'`;
}

async function readGoogleAds(accessToken, customerId, env, period, warnings) {
  const campaignResults = await querySafe(accessToken, customerId, env, `
    SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type,
      metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.ctr, metrics.average_cpc,
      metrics.conversions, metrics.conversions_value, metrics.search_impression_share,
      metrics.search_budget_lost_impression_share, metrics.search_rank_lost_impression_share
    FROM campaign
    WHERE ${whereDate(period)}
    ORDER BY metrics.cost_micros DESC
  `, warnings, 'campaigns');

  const adGroupResults = await querySafe(accessToken, customerId, env, `
    SELECT campaign.name, ad_group.id, ad_group.name, ad_group.status,
      metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value
    FROM ad_group
    WHERE ${whereDate(period)}
    ORDER BY metrics.cost_micros DESC
  `, warnings, 'ad_groups');

  const keywordResults = await querySafe(accessToken, customerId, env, `
    SELECT campaign.name, ad_group.name, ad_group_criterion.criterion_id, ad_group_criterion.keyword.text,
      ad_group_criterion.keyword.match_type, ad_group_criterion.status,
      ad_group_criterion.quality_info.quality_score,
      ad_group_criterion.quality_info.creative_quality_score,
      ad_group_criterion.quality_info.search_predicted_ctr,
      ad_group_criterion.quality_info.post_click_quality_score,
      metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value
    FROM keyword_view
    WHERE ${whereDate(period)}
    ORDER BY metrics.cost_micros DESC
    LIMIT 250
  `, warnings, 'keywords');

  const searchTermResults = await querySafe(accessToken, customerId, env, `
    SELECT campaign.name, ad_group.name, search_term_view.search_term, segments.keyword.info.text,
      segments.keyword.info.match_type, metrics.impressions, metrics.clicks, metrics.cost_micros,
      metrics.conversions, metrics.conversions_value
    FROM search_term_view
    WHERE ${whereDate(period)}
    ORDER BY metrics.cost_micros DESC
    LIMIT 250
  `, warnings, 'search_terms');

  const deviceResults = await querySafe(accessToken, customerId, env, `
    SELECT segments.device, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value
    FROM campaign
    WHERE ${whereDate(period)}
    ORDER BY metrics.cost_micros DESC
  `, warnings, 'devices');

  const networkResults = await querySafe(accessToken, customerId, env, `
    SELECT segments.ad_network_type, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value
    FROM campaign
    WHERE ${whereDate(period)}
    ORDER BY metrics.cost_micros DESC
  `, warnings, 'networks');

  const conversionActionResults = await querySafe(accessToken, customerId, env, `
    SELECT segments.conversion_action_name, metrics.conversions, metrics.conversions_value
    FROM campaign
    WHERE ${whereDate(period)}
      AND segments.conversion_action_name != ''
    ORDER BY metrics.conversions DESC
  `, warnings, 'conversion_actions');

  return {
    campaigns: campaignResults.map(campaignRow),
    adGroups: adGroupResults.map(adGroupRow),
    keywords: keywordResults.map(keywordRow),
    searchTerms: searchTermResults.map(searchTermRow),
    devices: deviceResults.map((row) => dimensionRow(row, 'device')),
    networks: networkResults.map((row) => dimensionRow(row, 'adNetworkType')),
    conversionActions: conversionActionResults.map((row) => ({
      conversion_action_name: row.segments?.conversionActionName || 'not_available',
      conversions: Number(row.metrics?.conversions || 0),
      conversion_value: Number(row.metrics?.conversionsValue || 0)
    }))
  };
}

function summarizeCampaigns(campaigns) {
  const totals = campaigns.reduce((sum, row) => {
    sum.impressions += row.metrics.impressions || 0;
    sum.clicks += row.metrics.clicks || 0;
    sum.cost += row.metrics.cost || 0;
    sum.conversions += row.metrics.conversions || 0;
    sum.conversion_value += row.metrics.conversion_value || 0;
    return sum;
  }, { impressions: 0, clicks: 0, cost: 0, conversions: 0, conversion_value: 0 });
  return {
    ...totals,
    cost: Number(totals.cost.toFixed(2)),
    ctr: ratio(totals.clicks, totals.impressions),
    average_cpc: totals.clicks ? Number((totals.cost / totals.clicks).toFixed(2)) : null,
    conversion_rate: ratio(totals.conversions, totals.clicks),
    cpa: totals.conversions ? Number((totals.cost / totals.conversions).toFixed(2)) : null
  };
}

function flagOpportunities({ campaigns, searchTerms, keywords }) {
  const opportunities = [];
  for (const term of searchTerms) {
    const searchTerm = String(term.search_term || '').toLowerCase();
    if (term.metrics.cost >= 5 && term.metrics.conversions === 0) {
      opportunities.push({
        type: 'high_spend_search_term_without_conversion',
        severity: 'medium',
        label: term.search_term,
        evidence: term,
        recommendation: 'Review intent before adding negatives or changing match types.'
      });
    }
    if (/(correos|empleo|trabajo|vacante|tracking|rastreo)/i.test(searchTerm)) {
      opportunities.push({
        type: 'potential_irrelevant_search_intent',
        severity: 'medium',
        label: term.search_term,
        evidence: term,
        recommendation: 'Review as a negative-keyword candidate only; do not apply automatically.'
      });
    }
  }
  for (const campaign of campaigns) {
    if (campaign.metrics.cost >= 10 && campaign.metrics.conversions === 0) {
      opportunities.push({
        type: 'campaign_spend_without_conversion',
        severity: 'medium',
        label: campaign.campaign_name,
        evidence: campaign,
        recommendation: 'Inspect GA4 paid-session quality before changing budget or bids.'
      });
    }
  }
  for (const keyword of keywords) {
    if (keyword.quality_score !== null && keyword.quality_score <= 3 && keyword.metrics.impressions > 0) {
      opportunities.push({
        type: 'low_quality_score_keyword',
        severity: 'low',
        label: keyword.keyword_text,
        evidence: keyword,
        recommendation: 'Review ad relevance and landing-page alignment; do not change bids automatically.'
      });
    }
  }
  return opportunities;
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

function writeMarkdown(filePath, report) {
  const lines = [
    '# CRBOX Google Ads Daily Analysis',
    '',
    `Generated: ${report.generated_at}`,
    `Status: **${report.status}**`,
    `Account: ${report.account.descriptive_name}`,
    `Reporting period: ${report.reporting_period.start_date} to ${report.reporting_period.end_date}`,
    '',
    '## Summary',
    '',
    `- Spend: $${report.metrics.summary.cost}`,
    `- Impressions: ${report.metrics.summary.impressions}`,
    `- Clicks: ${report.metrics.summary.clicks}`,
    `- CTR: ${report.metrics.summary.ctr}`,
    `- Average CPC: ${report.metrics.summary.average_cpc}`,
    `- Conversions: ${report.metrics.summary.conversions}`,
    '',
    '## Opportunities',
    '',
    report.opportunities.length ? report.opportunities.slice(0, 10).map((item) => `- ${item.type}: ${item.label}`).join('\n') : '- None',
    '',
    '## Warnings',
    '',
    report.warnings.length ? report.warnings.map((warning) => `- ${warning}`).join('\n') : '- None',
    '',
    '## Safety',
    '',
    '- Google Ads writes made: false',
    '- Campaign changes made: false',
    '- Budget changes made: false',
    '- Bid changes made: false',
    '- Keyword changes made: false',
    '- Conversion changes made: false'
  ];
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${lines.join('\n')}\n`);
}

function outputPaths(root, date) {
  return {
    latestJson: path.join(root, 'docs/marketing-ops-daily/latest/google-ads-report.json'),
    latestMarkdown: path.join(root, 'docs/marketing-ops-daily/latest/google-ads-report.md'),
    datedJson: path.join(root, `docs/marketing-ops-daily/${date}/google-ads-report.json`),
    datedMarkdown: path.join(root, `docs/marketing-ops-daily/${date}/google-ads-report.md`)
  };
}

async function runGoogleAdsDailyAnalysis(root, options = {}) {
  const generatedAt = new Date().toISOString();
  const periods = completeDayPeriods({ now: options.now || new Date(), endDate: options.date || null });
  const reportDate = periods.latest_complete_day.end_date;
  const required = [
    'GOOGLE_ADS_DEVELOPER_TOKEN',
    'GOOGLE_ADS_CLIENT_ID',
    'GOOGLE_ADS_CLIENT_SECRET',
    'GOOGLE_ADS_REFRESH_TOKEN',
    'GOOGLE_ADS_CUSTOMER_ID',
    'GOOGLE_ADS_LOGIN_CUSTOMER_ID'
  ];
  const missing = missingEnv(required);
  const warnings = [];
  let report;

  if (missing.length) {
    report = {
      source: 'google_ads',
      schema_version: SCHEMA_VERSION,
      generated_at: generatedAt,
      timezone: TIMEZONE,
      api_version: GOOGLE_ADS_API_VERSION,
      status: 'blocked_missing_credentials',
      account: { customer_id: 'not_available', login_customer_id: 'not_available', descriptive_name: 'not_available' },
      reporting_period: periods.latest_complete_day,
      comparison_periods: periods,
      freshness: { status: 'not_available', latest_available_date: null },
      completeness: { status: 'not_available' },
      metrics: { summary: {}, campaigns: [], adGroups: [], keywords: [], searchTerms: [], devices: [], networks: [], conversionActions: [] },
      dimensions: {},
      comparisons: {},
      anomalies: [],
      opportunities: [],
      warnings: [`Missing Google Ads credential/config variable(s): ${missing.join(', ')}`],
      data_quality: { status: 'blocked_missing_credentials' },
      raw_evidence: { retained: false },
      safety: { googleAdsWritesMade: false, secretsPrinted: false }
    };
  } else {
    try {
      const env = process.env;
      const accessToken = await fetchAccessToken(env);
      const customerId = envValue('GOOGLE_ADS_CUSTOMER_ID');
      const identityRows = await querySafe(accessToken, customerId, env, `
        SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone, customer.status, customer.auto_tagging_enabled
        FROM customer
        LIMIT 1
      `, warnings, 'account_identity');
      const customer = identityRows[0]?.customer || {};
      const data = await readGoogleAds(accessToken, customerId, env, periods.latest_complete_day, warnings);
      const summary = summarizeCampaigns(data.campaigns);
      report = {
        source: 'google_ads',
        schema_version: SCHEMA_VERSION,
        generated_at: generatedAt,
        timezone: TIMEZONE,
        api_version: GOOGLE_ADS_API_VERSION,
        status: warnings.length ? 'success_with_warnings' : 'success',
        account: {
          customer_id: normalizeCustomerId(customer.id || customerId),
          login_customer_id: normalizeCustomerId(envValue('GOOGLE_ADS_LOGIN_CUSTOMER_ID')),
          descriptive_name: customer.descriptiveName || 'not_available',
          currency_code: customer.currencyCode || 'not_available',
          time_zone: customer.timeZone || 'not_available',
          status: customer.status || 'not_available',
          auto_tagging_enabled: customer.autoTaggingEnabled ?? 'not_available'
        },
        reporting_period: periods.latest_complete_day,
        comparison_periods: periods,
        freshness: {
          latest_available_date: reportDate,
          status: freshnessStatus({
            source: 'google_ads',
            latestAvailableDate: reportDate,
            expectedLatestDate: latestCompleteDay(TIMEZONE, options.now || new Date())
          }),
          complete: true
        },
        completeness: { status: 'complete', partialCurrentDayExcluded: true },
        metrics: {
          summary,
          ...data
        },
        dimensions: {
          campaigns: data.campaigns,
          adGroups: data.adGroups,
          keywords: data.keywords,
          searchTerms: data.searchTerms,
          devices: data.devices,
          networks: data.networks
        },
        comparisons: {},
        anomalies: [],
        opportunities: flagOpportunities(data),
        warnings,
        data_quality: {
          status: warnings.length ? 'warning' : 'pass',
          conversionTrackingTrusted: data.conversionActions.length ? 'observed_conversion_action_segments' : 'no_conversion_segments_in_period',
          recommendationsOnly: true
        },
        raw_evidence: { retained: false, reason: 'Only normalized aggregate rows are stored.' },
        safety: {
          googleAdsWritesMade: false,
          campaignChangesMade: false,
          budgetChangesMade: false,
          bidChangesMade: false,
          keywordChangesMade: false,
          conversionChangesMade: false,
          secretsPrinted: false
        }
      };
    } catch (error) {
      report = {
        source: 'google_ads',
        schema_version: SCHEMA_VERSION,
        generated_at: generatedAt,
        timezone: TIMEZONE,
        api_version: GOOGLE_ADS_API_VERSION,
        status: 'failed',
        account: { customer_id: normalizeCustomerId(envValue('GOOGLE_ADS_CUSTOMER_ID')), login_customer_id: normalizeCustomerId(envValue('GOOGLE_ADS_LOGIN_CUSTOMER_ID')), descriptive_name: 'not_available' },
        reporting_period: periods.latest_complete_day,
        comparison_periods: periods,
        freshness: { status: 'not_available', latest_available_date: null },
        completeness: { status: 'failed' },
        metrics: { summary: {}, campaigns: [], adGroups: [], keywords: [], searchTerms: [], devices: [], networks: [], conversionActions: [] },
        dimensions: {},
        comparisons: {},
        anomalies: [],
        opportunities: [],
        warnings: [sanitizedError(error)],
        data_quality: { status: 'failed' },
        raw_evidence: { retained: false },
        safety: { googleAdsWritesMade: false, secretsPrinted: false }
      };
    }
  }

  const paths = outputPaths(root, reportDate);
  writeJson(paths.latestJson, report);
  writeJson(paths.datedJson, report);
  writeMarkdown(paths.latestMarkdown, report);
  writeMarkdown(paths.datedMarkdown, report);
  return { report, paths };
}

function summaryLines(result) {
  return [
    `Google Ads daily analysis status: ${result.report.status}`,
    `Account: ${result.report.account.descriptive_name}`,
    `Reporting period: ${result.report.reporting_period.start_date} to ${result.report.reporting_period.end_date}`,
    `Spend: ${result.report.metrics.summary.cost ?? 'not_available'}`,
    `Clicks: ${result.report.metrics.summary.clicks ?? 'not_available'}`,
    `Conversions: ${result.report.metrics.summary.conversions ?? 'not_available'}`,
    `Warnings: ${result.report.warnings.length ? result.report.warnings.join('; ') : 'none'}`,
    `JSON: ${result.paths.latestJson}`,
    `Markdown: ${result.paths.latestMarkdown}`,
    'Mutation statement: no Google Ads, GA4, GTM, Search Console, website, or production changes were performed.'
  ];
}

module.exports = {
  flagOpportunities,
  runGoogleAdsDailyAnalysis,
  summaryLines
};
