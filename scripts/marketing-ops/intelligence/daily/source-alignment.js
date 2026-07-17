'use strict';

const { classifyComparability, freshnessStatus, latestCompleteDay, TIMEZONE } = require('./date-utils');

function sourceSummary(name, report, options = {}) {
  if (!report) {
    return {
      source: name,
      available: false,
      status: 'missing',
      reporting_period: null,
      latest_available_date: null,
      freshness: { status: 'missing' },
      warnings: ['source_report_missing']
    };
  }
  const reportingPeriod = report.reporting_period || report.actualDateRange || report.actual_date_range || report.search_console?.actual_date_range || null;
  const latestAvailableDate = report.freshness?.latest_available_date
    || report.latestAvailableDate
    || report.latest_available_date
    || report.search_console?.latest_available_date
    || reportingPeriod?.end_date
    || reportingPeriod?.endDate
    || null;
  const expectedLatestDate = options.expectedLatestDate || latestCompleteDay(TIMEZONE);
  const allowedLagDays = name === 'search_console' ? 3 : 0;
  return {
    source: name,
    available: true,
    status: report.status || report.overall_status || report.search_console?.overall_status || 'available',
    reporting_period: reportingPeriod,
    latest_available_date: latestAvailableDate,
    freshness: {
      status: freshnessStatus({ source: name, latestAvailableDate, expectedLatestDate, allowedLagDays }),
      allowed_lag_days: allowedLagDays,
      expected_latest_date: expectedLatestDate
    },
    warnings: report.warnings || report.search_console?.warnings || []
  };
}

function validateSourceAlignment(reports, options = {}) {
  const sources = [
    sourceSummary('ga4', reports.ga4, options),
    sourceSummary('google_ads', reports.googleAds, options),
    sourceSummary('search_console', reports.searchConsole?.search_console || reports.searchConsole, options)
  ];
  const comparability = classifyComparability(sources);
  const warnings = [];
  const failures = [];

  for (const source of sources) {
    if (!source.available) failures.push(`${source.source}: missing`);
    if (source.status === 'failed' || String(source.status).startsWith('blocked')) failures.push(`${source.source}: ${source.status}`);
    if (source.freshness.status === 'stale') warnings.push(`${source.source}: stale`);
    for (const warning of source.warnings || []) warnings.push(`${source.source}: ${warning}`);
  }

  if (comparability.status !== 'directly_comparable') {
    warnings.push(`source_comparability: ${comparability.status}`);
  }

  return {
    status: failures.length
      ? (sources.some((source) => source.available && !String(source.status).startsWith('blocked') && source.status !== 'failed') ? 'partial' : 'failed')
      : (warnings.length ? 'success_with_warnings' : 'success'),
    sources,
    comparability,
    warnings,
    failures
  };
}

module.exports = {
  sourceSummary,
  validateSourceAlignment
};
