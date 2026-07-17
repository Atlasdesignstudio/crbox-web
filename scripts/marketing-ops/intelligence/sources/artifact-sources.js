'use strict';

const fs = require('fs');
const path = require('path');

const SOURCE_ARTIFACTS = Object.freeze({
  ga4: Object.freeze([
    'docs/marketing-ops-daily/latest/ga4-report.json',
    'docs/marketing-ops-ga4-event-processing-validation.json',
    'docs/marketing-ops-ga4-monitoring-dashboard.json',
    'docs/marketing-ops-ga4-monitoring-readiness.json'
  ]),
  google_ads: Object.freeze([
    'docs/marketing-ops-daily/latest/google-ads-report.json',
    'docs/marketing-ops-google-ads-account-preflight.json',
    'docs/marketing-ops-paid-media-conversion-map.json'
  ]),
  search_console: Object.freeze([
    'docs/marketing-ops-search-console-report.json'
  ])
});

function readJson(root, relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    return {
      path: relativePath,
      available: false,
      data: null,
      error: null
    };
  }
  try {
    return {
      path: relativePath,
      available: true,
      data: JSON.parse(fs.readFileSync(absolutePath, 'utf8')),
      error: null
    };
  } catch (error) {
    return {
      path: relativePath,
      available: true,
      data: null,
      error: 'invalid_json'
    };
  }
}

function artifactAvailability(root) {
  return Object.fromEntries(
    Object.entries(SOURCE_ARTIFACTS).map(([source, files]) => [
      source,
      files.map((relativePath) => {
        const result = readJson(root, relativePath);
        return {
          path: relativePath,
          available: result.available,
          parseStatus: result.error || (result.available ? 'pass' : 'missing')
        };
      })
    ])
  );
}

function eventVolumes(processing) {
  const rows = processing?.eventVolumeValidation || [];
  return Object.fromEntries(rows.map((row) => [
    row.eventName,
    {
      eventName: row.eventName,
      todayCount: row.todayCount ?? null,
      last7DaysCount: row.last7DaysCount ?? null,
      status: row.status || 'not_available'
    }
  ]));
}

function normalizeGa4(root) {
  const daily = readJson(root, SOURCE_ARTIFACTS.ga4[0]);
  const processing = readJson(root, SOURCE_ARTIFACTS.ga4[1]);
  const dashboard = readJson(root, SOURCE_ARTIFACTS.ga4[2]);
  const readiness = readJson(root, SOURCE_ARTIFACTS.ga4[3]);
  if (daily.data?.source === 'ga4') {
    const eventVolumes = Object.fromEntries(Object.entries(daily.data.metrics?.events || {}).map(([eventName, row]) => [
      eventName,
      {
        eventName,
        todayCount: row.eventCount ?? null,
        last7DaysCount: row.eventCount ?? null,
        status: row.status === 'observed' ? 'observed_recently' : (row.status || 'not_available')
      }
    ]));
    return {
      source: 'ga4',
      available: true,
      schemaVersion: daily.data.schema_version || '1.0',
      artifacts: [daily, processing, dashboard, readiness].map((item) => ({
        path: item.path,
        available: item.available,
        parseStatus: item.error || (item.available ? 'pass' : 'missing')
      })),
      generatedAt: daily.data.generated_at,
      reporting_period: daily.data.reporting_period,
      dateRanges: [daily.data.reporting_period],
      property: daily.data.property || {},
      overallStatus: daily.data.status,
      eventVolumes,
      funnelValidation: {},
      attributionQuality: daily.data.data_quality || {},
      duplicateRiskValidation: {},
      paidMediaReadiness: { paidSearch: daily.data.metrics?.paidSearch || [] },
      metrics: daily.data.metrics || {},
      dimensions: daily.data.dimensions || {},
      comparisons: daily.data.comparisons || {},
      warnings: daily.data.warnings || [],
      dataQuality: daily.data.data_quality || {},
      limitations: daily.data.data_quality?.limitations || [
        'calculator_result may not always represent a completed quotation.',
        'Some quotation submission surfaces may not yet emit the same event.',
        'Attribution currently relies heavily on browser/session data.',
        'Downstream package arrival or operational milestones may not yet retain campaign attribution.'
      ]
    };
  }
  const data = {
    source: 'ga4',
    available: Boolean(processing.data || dashboard.data || readiness.data),
    artifacts: [daily, processing, dashboard, readiness].map((item) => ({
      path: item.path,
      available: item.available,
      parseStatus: item.error || (item.available ? 'pass' : 'missing')
    })),
    generatedAt: processing.data?.generatedAt || dashboard.data?.generatedAt || readiness.data?.generatedAt || null,
    dateRanges: processing.data?.dateRanges || [],
    property: processing.data?.property || dashboard.data?.property || readiness.data?.property || {},
    overallStatus: processing.data?.validationStatus || dashboard.data?.overallStatus || readiness.data?.readinessStatus || 'not_available',
    eventVolumes: eventVolumes(processing.data),
    funnelValidation: processing.data?.funnelValidation || {},
    attributionQuality: processing.data?.attributionQuality || dashboard.data?.attributionQuality || {},
    duplicateRiskValidation: processing.data?.duplicateRiskValidation || {},
    paidMediaReadiness: processing.data?.paidMediaReadiness || dashboard.data?.paidMediaReadiness || {},
    limitations: [
      'calculator_result may not always represent a completed quotation.',
      'Some quotation submission surfaces may not yet emit the same event.',
      'Attribution currently relies heavily on browser/session data.',
      'Downstream package arrival or operational milestones may not yet retain campaign attribution.'
    ]
  };
  return data;
}

function normalizeGoogleAds(root) {
  const daily = readJson(root, SOURCE_ARTIFACTS.google_ads[0]);
  const preflight = readJson(root, SOURCE_ARTIFACTS.google_ads[1]);
  const conversionMap = readJson(root, SOURCE_ARTIFACTS.google_ads[2]);
  if (daily.data?.source === 'google_ads') {
    return {
      source: 'google_ads',
      available: true,
      schemaVersion: daily.data.schema_version || '1.0',
      artifacts: [daily, preflight, conversionMap].map((item) => ({
        path: item.path,
        available: item.available,
        parseStatus: item.error || (item.available ? 'pass' : 'missing')
      })),
      generatedAt: daily.data.generated_at,
      reporting_period: daily.data.reporting_period,
      accountIdentity: {
        descriptiveName: daily.data.account?.descriptive_name,
        customerId: daily.data.account?.customer_id,
        timeZone: daily.data.account?.time_zone,
        accountStatus: daily.data.account?.status
      },
      overallStatus: daily.data.status,
      importReadinessClassification: 'daily_performance_report',
      permissionAccessStatus: {
        apiReadAccessAvailable: daily.data.status === 'success' || daily.data.status === 'success_with_warnings',
        sanitizedMessage: daily.data.status === 'failed' ? 'daily_read_failed' : 'read_only_access_succeeded'
      },
      existingConversionActions: [],
      conversionActionCount: daily.data.metrics?.conversionActions?.length || 0,
      duplicateRiskResult: 'not_evaluated_in_daily_performance_report',
      duplicateRiskReview: [],
      autoTaggingStatus: { status: daily.data.account?.auto_tagging_enabled === true ? 'checked' : 'not_checked', autoTaggingEnabled: daily.data.account?.auto_tagging_enabled ?? 'not_available' },
      ga4LinkStatus: { status: 'not_checked_in_daily_performance_report' },
      primaryConversions: conversionMap.data?.primaryConversions || [],
      secondaryConversions: conversionMap.data?.secondaryConversions || [],
      doNotOptimizeEvents: conversionMap.data?.doNotOptimizeEvents || [],
      metrics: daily.data.metrics || {},
      dimensions: daily.data.dimensions || {},
      opportunities: daily.data.opportunities || [],
      warnings: daily.data.warnings || [],
      dataQuality: daily.data.data_quality || {},
      limitations: [
        'Google Ads daily report is read-only and recommendation-only.',
        'Campaign changes, budget changes, bid changes, and keyword changes are not performed by this pipeline.'
      ]
    };
  }
  const rawActions = preflight.data?.existingConversionActions || [];
  const existingConversionActions = Array.isArray(rawActions)
    ? rawActions
    : (Array.isArray(rawActions.actions) ? rawActions.actions : []);
  return {
    source: 'google_ads',
    available: Boolean(preflight.data || conversionMap.data),
    artifacts: [daily, preflight, conversionMap].map((item) => ({
      path: item.path,
      available: item.available,
      parseStatus: item.error || (item.available ? 'pass' : 'missing')
    })),
    generatedAt: preflight.data?.generatedAt || conversionMap.data?.generatedAt || null,
    accountIdentity: preflight.data?.accountIdentity || {},
    overallStatus: preflight.data?.overallStatus || 'not_available',
    importReadinessClassification: preflight.data?.importReadinessClassification || 'not_available',
    permissionAccessStatus: preflight.data?.permissionAccessStatus || {},
    existingConversionActions,
    conversionActionCount: existingConversionActions.length,
    duplicateRiskResult: preflight.data?.duplicateRiskReviewResult
      || preflight.data?.duplicateRiskResult
      || 'not_available',
    duplicateRiskReview: preflight.data?.duplicateRiskReview || [],
    autoTaggingStatus: preflight.data?.autoTaggingStatus || {},
    ga4LinkStatus: preflight.data?.ga4LinkStatus || {},
    primaryConversions: conversionMap.data?.primaryConversions || [],
    secondaryConversions: conversionMap.data?.secondaryConversions || [],
    doNotOptimizeEvents: conversionMap.data?.doNotOptimizeEvents || [],
    limitations: [
      'Daily Google Ads performance rows are not yet normalized in this artifact-backed Phase 3B foundation.',
      'Google Ads write operations are out of scope for the intelligence platform.'
    ]
  };
}

function normalizeSearchConsole(root) {
  const report = readJson(root, SOURCE_ARTIFACTS.search_console[0]);
  const sc = report.data?.search_console || {};
  return {
    source: 'search_console',
    available: Boolean(report.data),
    artifacts: [{
      path: report.path,
      available: report.available,
      parseStatus: report.error || (report.available ? 'pass' : 'missing')
    }],
    generatedAt: sc.generated_at || null,
    property: sc.property || 'not_available',
    overallStatus: sc.overall_status || 'not_available',
    requestedDateRange: sc.requested_date_range || {},
    actualDateRange: sc.actual_date_range || {},
    comparisonDateRange: sc.comparison_date_range || {},
    latestAvailableDate: sc.latest_available_date || null,
    completeDays: sc.complete_days || 0,
    summary: sc.summary || {},
    comparison: sc.comparison || {},
    daily: sc.daily || [],
    queries: sc.queries || [],
    pages: sc.pages || [],
    devices: sc.devices || [],
    countries: sc.countries || [],
    queryPages: sc.query_pages || [],
    opportunities: sc.opportunities || [],
    warnings: sc.warnings || [],
    limitations: [
      'Search Console has reporting lag and should not be date-matched directly with same-day GA4 or Ads data unless ranges align.'
    ]
  };
}

function loadMarketingSources(root) {
  return {
    generatedAt: new Date().toISOString(),
    mode: 'artifact_backed_read_only',
    sources: {
      ga4: normalizeGa4(root),
      google_ads: normalizeGoogleAds(root),
      search_console: normalizeSearchConsole(root)
    },
    artifactAvailability: artifactAvailability(root)
  };
}

module.exports = {
  SOURCE_ARTIFACTS,
  artifactAvailability,
  loadMarketingSources,
  normalizeGa4,
  normalizeGoogleAds,
  normalizeSearchConsole
};
