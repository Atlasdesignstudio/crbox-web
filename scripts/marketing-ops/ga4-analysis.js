'use strict';

const fs = require('fs');
const path = require('path');
const { EXPECTED } = require('./config');
const { envValue, missingEnv } = require('./utils');
const { getGoogleAccessToken, googleApiGet, googleApiPost, readableGoogleError } = require('./google-auth');
const { addDays, completeDayPeriods, freshnessStatus, latestCompleteDay, TIMEZONE } = require('./intelligence/daily/date-utils');

const DATA_BASE = 'https://analyticsdata.googleapis.com/v1beta';
const ADMIN_BASE = 'https://analyticsadmin.googleapis.com/v1beta';
const SCHEMA_VERSION = '1.0';

const KPI_EVENTS = Object.freeze([
  'signup_success',
  'quote_request_submit_success',
  'quote_completed',
  'calculator_result',
  'quote_request_start',
  'calculator_query',
  'quote_form_start',
  'quote_product_added',
  'quote_validation_error',
  'quote_api_attempt',
  'quote_api_success',
  'quote_api_error',
  'quote_step',
  'contact_form_submit_success',
  'whatsapp_click',
  'email_click'
]);

function propertyResourceName(propertyId) {
  const value = String(propertyId || '').trim();
  return value.startsWith('properties/') ? value : `properties/${value}`;
}

function propertyPath(propertyId) {
  return encodeURI(propertyResourceName(propertyId));
}

function metricValue(row, index = 0) {
  return Number(row.metricValues?.[index]?.value || 0);
}

function dimensionValue(row, index = 0) {
  return row.dimensionValues?.[index]?.value || '';
}

function rowObjects(response, dimensions, metrics) {
  return (response.rows || []).map((row) => {
    const item = {};
    dimensions.forEach((dimension, index) => {
      item[dimension] = dimensionValue(row, index);
    });
    metrics.forEach((metric, index) => {
      item[metric] = metricValue(row, index);
    });
    return item;
  });
}

function inListFilter(fieldName, values) {
  return {
    filter: {
      fieldName,
      inListFilter: {
        values,
        caseSensitive: true
      }
    }
  };
}

async function runDataReport(accessToken, propertyId, request) {
  return googleApiPost(`${DATA_BASE}/${propertyPath(propertyId)}:runReport`, accessToken, request);
}

async function runReportSafe(accessToken, propertyId, request, warnings, label) {
  try {
    return await runDataReport(accessToken, propertyId, request);
  } catch (error) {
    warnings.push(`${label}: ${readableGoogleError(error).replace(/\s+Details:.*$/s, '')}`);
    return { rows: [], rowCount: 0 };
  }
}

async function readMetricSummary(accessToken, propertyId, dateRange, warnings, label) {
  const metrics = [
    'totalUsers',
    'newUsers',
    'sessions',
    'engagedSessions',
    'engagementRate',
    'averageSessionDuration',
    'screenPageViews',
    'eventCount',
    'keyEvents',
    'sessionKeyEventRate',
    'userKeyEventRate',
    'bounceRate'
  ];
  const summary = {};
  for (let index = 0; index < metrics.length; index += 10) {
    const chunk = metrics.slice(index, index + 10);
    const response = await runReportSafe(accessToken, propertyId, {
      dateRanges: [{ startDate: dateRange.start_date, endDate: dateRange.end_date }],
      metrics: chunk.map((name) => ({ name })),
      limit: '1',
      returnPropertyQuota: false
    }, warnings, `${label}_${index / 10 + 1}`);
    const row = response.rows?.[0];
    for (const [chunkIndex, metric] of chunk.entries()) {
      summary[metric] = row ? metricValue(row, chunkIndex) : null;
    }
  }
  return summary;
}

async function readBreakdown(accessToken, propertyId, dateRange, dimension, metrics, warnings, label, limit = 100) {
  const response = await runReportSafe(accessToken, propertyId, {
    dateRanges: [{ startDate: dateRange.start_date, endDate: dateRange.end_date }],
    dimensions: [{ name: dimension }],
    metrics: metrics.map((name) => ({ name })),
    limit: String(limit),
    keepEmptyRows: false,
    returnPropertyQuota: false
  }, warnings, label);
  return rowObjects(response, [dimension], metrics);
}

async function readEvents(accessToken, propertyId, dateRange, warnings) {
  const metrics = ['eventCount', 'totalUsers', 'sessions'];
  const response = await runReportSafe(accessToken, propertyId, {
    dateRanges: [{ startDate: dateRange.start_date, endDate: dateRange.end_date }],
    dimensions: [{ name: 'eventName' }],
    metrics: metrics.map((name) => ({ name })),
    dimensionFilter: inListFilter('eventName', KPI_EVENTS),
    limit: '250',
    keepEmptyRows: false,
    returnPropertyQuota: false
  }, warnings, 'events');
  const rows = rowObjects(response, ['eventName'], metrics);
  const present = new Set(rows.map((row) => row.eventName));
  return KPI_EVENTS.map((eventName) => {
    const row = rows.find((item) => item.eventName === eventName);
    return {
      eventName,
      eventCount: row?.eventCount ?? 0,
      users: row?.totalUsers ?? 0,
      sessions: row?.sessions ?? 0,
      status: present.has(eventName) ? 'observed' : 'missing'
    };
  });
}

async function readPaidSearch(accessToken, propertyId, dateRange, warnings) {
  const metrics = ['sessions', 'engagedSessions', 'engagementRate', 'averageSessionDuration', 'keyEvents', 'eventCount'];
  const response = await runReportSafe(accessToken, propertyId, {
    dateRanges: [{ startDate: dateRange.start_date, endDate: dateRange.end_date }],
    dimensions: [{ name: 'sessionSourceMedium' }, { name: 'sessionCampaignName' }, { name: 'landingPagePlusQueryString' }, { name: 'deviceCategory' }],
    metrics: metrics.map((name) => ({ name })),
    dimensionFilter: {
      filter: {
        fieldName: 'sessionSourceMedium',
        stringFilter: {
          matchType: 'EXACT',
          value: 'google / cpc',
          caseSensitive: false
        }
      }
    },
    limit: '500',
    keepEmptyRows: false,
    returnPropertyQuota: false
  }, warnings, 'paid_search');
  return rowObjects(response, ['sessionSourceMedium', 'sessionCampaignName', 'landingPagePlusQueryString', 'deviceCategory'], metrics);
}

async function readKeyEvents(accessToken, propertyId, warnings) {
  try {
    const data = await googleApiGet(`${ADMIN_BASE}/${propertyPath(propertyId)}/keyEvents?pageSize=200`, accessToken);
    return (data.keyEvents || []).map((item) => ({ eventName: item.eventName, name: item.name }));
  } catch (error) {
    warnings.push(`key_events: ${readableGoogleError(error).replace(/\s+Details:.*$/s, '')}`);
    return [];
  }
}

function eventMap(events) {
  return Object.fromEntries(events.map((event) => [event.eventName, event]));
}

function comparison(current, previous) {
  if (current === null || previous === null || current === undefined || previous === undefined) {
    return { current, previous, absolute_difference: null, percent_difference: null, status: 'not_available' };
  }
  const diff = Number((Number(current) - Number(previous)).toFixed(4));
  return {
    current,
    previous,
    absolute_difference: diff,
    percent_difference: Number(previous) === 0 ? null : Number((diff / Number(previous)).toFixed(4)),
    status: diff === 0 ? 'stable' : (diff > 0 ? 'increased' : 'decreased')
  };
}

function buildComparisons(current, previousDay, previousWeek, baseline7, baseline28) {
  const fields = ['sessions', 'engagedSessions', 'engagementRate', 'keyEvents', 'eventCount'];
  return Object.fromEntries(fields.map((field) => [field, {
    previous_day: comparison(current[field], previousDay[field]),
    same_weekday_previous_week: comparison(current[field], previousWeek[field]),
    rolling_7_day_baseline: comparison(current[field], baseline7[field]),
    rolling_28_day_baseline: comparison(current[field], baseline28[field])
  }]));
}

function dataQuality({ warnings, keyEvents, events }) {
  const keyEventNames = new Set(keyEvents.map((event) => event.eventName));
  const eventRows = eventMap(events);
  return {
    status: warnings.length ? 'warning' : 'pass',
    keyEventsConfigured: {
      signup_success: keyEventNames.has('signup_success'),
      quote_request_submit_success: keyEventNames.has('quote_request_submit_success'),
      calculator_result: keyEventNames.has('calculator_result')
    },
    missingExpectedEvents: KPI_EVENTS.filter((eventName) => eventRows[eventName]?.status === 'missing'),
    calculatorResultProvisional: true,
    completedQuotationPreferredEvent: keyEventNames.has('quote_completed') ? 'quote_completed' : 'quote_request_submit_success',
    limitations: [
      'calculator_result is provisional and does not equal a completed quotation.',
      'Diagnostic funnel events are not primary conversions.',
      'Attribution currently relies heavily on browser/session data.',
      'Downstream operational milestones may not retain campaign attribution.'
    ]
  };
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

function writeMarkdown(filePath, report) {
  const lines = [
    '# CRBOX GA4 Daily Analysis',
    '',
    `Generated: ${report.generated_at}`,
    `Status: **${report.status}**`,
    `Reporting period: ${report.reporting_period.start_date} to ${report.reporting_period.end_date}`,
    '',
    '## Summary',
    '',
    `- Users: ${report.metrics.summary.totalUsers}`,
    `- Sessions: ${report.metrics.summary.sessions}`,
    `- Engaged sessions: ${report.metrics.summary.engagedSessions}`,
    `- Engagement rate: ${report.metrics.summary.engagementRate}`,
    `- Key events: ${report.metrics.summary.keyEvents}`,
    '',
    '## Primary KPIs',
    '',
    `- signup_success: ${report.metrics.events.signup_success?.eventCount ?? 0}`,
    `- quote_request_submit_success: ${report.metrics.events.quote_request_submit_success?.eventCount ?? 0}`,
    `- quote_completed: ${report.metrics.events.quote_completed?.eventCount ?? 0}`,
    '',
    '## Warnings',
    '',
    report.warnings.length ? report.warnings.map((warning) => `- ${warning}`).join('\n') : '- None',
    '',
    '## Safety',
    '',
    '- GA4 writes made: false',
    '- Google Ads writes made: false',
    '- GTM writes made: false',
    '- Website or production changes made: false'
  ];
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${lines.join('\n')}\n`);
}

function outputPaths(root, date) {
  return {
    latestJson: path.join(root, 'docs/marketing-ops-daily/latest/ga4-report.json'),
    latestMarkdown: path.join(root, 'docs/marketing-ops-daily/latest/ga4-report.md'),
    datedJson: path.join(root, `docs/marketing-ops-daily/${date}/ga4-report.json`),
    datedMarkdown: path.join(root, `docs/marketing-ops-daily/${date}/ga4-report.md`)
  };
}

async function runGa4DailyAnalysis(root, options = {}) {
  const startedAt = new Date().toISOString();
  const warnings = [];
  const propertyId = envValue('GA4_PROPERTY_ID');
  const measurementId = envValue('GA4_MEASUREMENT_ID') || EXPECTED.ga4MeasurementId;
  const missing = missingEnv(['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN', 'GA4_PROPERTY_ID']);
  const periods = completeDayPeriods({ now: options.now || new Date(), endDate: options.date || null });
  const reportDate = periods.latest_complete_day.end_date;

  let report;
  if (missing.length) {
    report = {
      source: 'ga4',
      schema_version: SCHEMA_VERSION,
      generated_at: startedAt,
      timezone: TIMEZONE,
      status: 'blocked_missing_credentials',
      reporting_period: periods.latest_complete_day,
      comparison_periods: periods,
      freshness: { status: 'not_available', latest_available_date: null },
      completeness: { status: 'not_available' },
      metrics: { summary: {}, events: {}, paidSearch: [] },
      dimensions: {},
      comparisons: {},
      anomalies: [],
      opportunities: [],
      warnings: [`Missing GA4 credential/config variable(s): ${missing.join(', ')}`],
      data_quality: { status: 'blocked_missing_credentials' },
      raw_evidence: { retained: false },
      safety: { ga4WritesMade: false, secretsPrinted: false }
    };
  } else {
    try {
      const accessToken = await getGoogleAccessToken();
      const summary = await readMetricSummary(accessToken, propertyId, periods.latest_complete_day, warnings, 'summary_latest_complete_day');
      const previousDay = await readMetricSummary(accessToken, propertyId, periods.previous_day, warnings, 'summary_previous_day');
      const previousWeek = await readMetricSummary(accessToken, propertyId, periods.same_weekday_previous_week, warnings, 'summary_same_weekday_previous_week');
      const baseline7 = await readMetricSummary(accessToken, propertyId, periods.rolling_7_day_baseline, warnings, 'summary_rolling_7_day_baseline');
      const baseline28 = await readMetricSummary(accessToken, propertyId, periods.rolling_28_day_baseline, warnings, 'summary_rolling_28_day_baseline');
      const events = await readEvents(accessToken, propertyId, periods.latest_complete_day, warnings);
      const keyEvents = await readKeyEvents(accessToken, propertyId, warnings);
      const breakdownMetrics = ['sessions', 'engagedSessions', 'engagementRate', 'averageSessionDuration', 'keyEvents', 'eventCount'];
      const dimensions = {
        sourceMedium: await readBreakdown(accessToken, propertyId, periods.latest_complete_day, 'sessionSourceMedium', breakdownMetrics, warnings, 'source_medium'),
        defaultChannelGroup: await readBreakdown(accessToken, propertyId, periods.latest_complete_day, 'sessionDefaultChannelGroup', breakdownMetrics, warnings, 'channel_group'),
        campaign: await readBreakdown(accessToken, propertyId, periods.latest_complete_day, 'sessionCampaignName', breakdownMetrics, warnings, 'campaign'),
        landingPage: await readBreakdown(accessToken, propertyId, periods.latest_complete_day, 'landingPagePlusQueryString', breakdownMetrics, warnings, 'landing_page'),
        device: await readBreakdown(accessToken, propertyId, periods.latest_complete_day, 'deviceCategory', breakdownMetrics, warnings, 'device'),
        country: await readBreakdown(accessToken, propertyId, periods.latest_complete_day, 'country', breakdownMetrics, warnings, 'country'),
        region: await readBreakdown(accessToken, propertyId, periods.latest_complete_day, 'region', breakdownMetrics, warnings, 'region'),
        city: await readBreakdown(accessToken, propertyId, periods.latest_complete_day, 'city', breakdownMetrics, warnings, 'city')
      };
      const paidSearch = await readPaidSearch(accessToken, propertyId, periods.latest_complete_day, warnings);
      const freshness = {
        latest_available_date: reportDate,
        status: freshnessStatus({
          source: 'ga4',
          latestAvailableDate: reportDate,
          expectedLatestDate: latestCompleteDay(TIMEZONE, options.now || new Date())
        }),
        complete: true
      };
      report = {
        source: 'ga4',
        schema_version: SCHEMA_VERSION,
        generated_at: startedAt,
        timezone: TIMEZONE,
        property: { propertyId, measurementId },
        status: warnings.length ? 'success_with_warnings' : 'success',
        reporting_period: periods.latest_complete_day,
        comparison_periods: periods,
        freshness,
        completeness: { status: 'complete', partialCurrentDayExcluded: true },
        metrics: {
          summary,
          events: eventMap(events),
          keyEvents,
          paidSearch
        },
        dimensions,
        comparisons: buildComparisons(summary, previousDay, previousWeek, baseline7, baseline28),
        anomalies: [],
        opportunities: [],
        warnings,
        data_quality: dataQuality({ warnings, keyEvents, events }),
        raw_evidence: { retained: false, reason: 'Only normalized aggregate rows are stored.' },
        safety: { ga4WritesMade: false, secretsPrinted: false }
      };
    } catch (error) {
      report = {
        source: 'ga4',
        schema_version: SCHEMA_VERSION,
        generated_at: startedAt,
        timezone: TIMEZONE,
        status: 'failed',
        reporting_period: periods.latest_complete_day,
        comparison_periods: periods,
        freshness: { status: 'not_available', latest_available_date: null },
        completeness: { status: 'failed' },
        metrics: { summary: {}, events: {}, paidSearch: [] },
        dimensions: {},
        comparisons: {},
        anomalies: [],
        opportunities: [],
        warnings: [readableGoogleError(error).replace(/\s+Details:.*$/s, '')],
        data_quality: { status: 'failed' },
        raw_evidence: { retained: false },
        safety: { ga4WritesMade: false, secretsPrinted: false }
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
    `GA4 daily analysis status: ${result.report.status}`,
    `Reporting period: ${result.report.reporting_period.start_date} to ${result.report.reporting_period.end_date}`,
    `Sessions: ${result.report.metrics.summary.sessions ?? 'not_available'}`,
    `signup_success: ${result.report.metrics.events.signup_success?.eventCount ?? 'not_available'}`,
    `quote_request_submit_success: ${result.report.metrics.events.quote_request_submit_success?.eventCount ?? 'not_available'}`,
    `Warnings: ${result.report.warnings.length ? result.report.warnings.join('; ') : 'none'}`,
    `JSON: ${result.paths.latestJson}`,
    `Markdown: ${result.paths.latestMarkdown}`,
    'Mutation statement: no GA4, Google Ads, GTM, Search Console, website, or production changes were performed.'
  ];
}

module.exports = {
  KPI_EVENTS,
  runGa4DailyAnalysis,
  summaryLines
};
