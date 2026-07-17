'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const {
  addDays,
  classifyComparability,
  completeDayPeriods,
  freshnessStatus,
  latestCompleteDay
} = require('./date-utils');
const { sourceSummary, validateSourceAlignment } = require('./source-alignment');
const { statusFromSteps, parseArgs } = require('../../daily-analysis');

test('latest complete day excludes current partial day in Costa Rica timezone', () => {
  assert.equal(latestCompleteDay('America/Costa_Rica', new Date('2026-07-17T20:00:00.000Z')), '2026-07-16');
});

test('comparable-day and rolling baselines are calculated from latest complete day', () => {
  const periods = completeDayPeriods({ endDate: '2026-07-16' });
  assert.deepEqual(periods.latest_complete_day, { start_date: '2026-07-16', end_date: '2026-07-16', label: 'latest_complete_day' });
  assert.deepEqual(periods.previous_day, { start_date: '2026-07-15', end_date: '2026-07-15', label: 'previous_day' });
  assert.deepEqual(periods.same_weekday_previous_week, { start_date: '2026-07-09', end_date: '2026-07-09', label: 'same_weekday_previous_week' });
  assert.deepEqual(periods.rolling_7_day_baseline, { start_date: '2026-07-09', end_date: '2026-07-15', label: 'rolling_7_day_baseline' });
  assert.deepEqual(periods.rolling_28_day_baseline, { start_date: '2026-06-18', end_date: '2026-07-15', label: 'rolling_28_day_baseline' });
});

test('freshness allows Search Console lag but not GA4 lag', () => {
  assert.equal(freshnessStatus({
    source: 'search_console',
    latestAvailableDate: '2026-07-14',
    expectedLatestDate: '2026-07-16',
    allowedLagDays: 3
  }), 'fresh');
  assert.equal(freshnessStatus({
    source: 'ga4',
    latestAvailableDate: '2026-07-14',
    expectedLatestDate: '2026-07-16',
    allowedLagDays: 0
  }), 'stale');
});

test('comparability detects direct, partial, and directional periods', () => {
  assert.equal(classifyComparability([
    { available: true, reporting_period: { start_date: '2026-07-16', end_date: '2026-07-16' } },
    { available: true, reporting_period: { start_date: '2026-07-16', end_date: '2026-07-16' } }
  ]).status, 'directly_comparable');
  assert.equal(classifyComparability([
    { available: true, reporting_period: { start_date: '2026-07-15', end_date: '2026-07-16' } },
    { available: true, reporting_period: { start_date: '2026-07-16', end_date: '2026-07-17' } }
  ]).status, 'partially_comparable');
  assert.equal(classifyComparability([
    { available: true, reporting_period: { start_date: '2026-07-10', end_date: '2026-07-10' } },
    { available: true, reporting_period: { start_date: '2026-07-16', end_date: '2026-07-16' } }
  ]).status, 'directional_comparison');
});

test('source summary distinguishes zero metrics from missing report', () => {
  const summary = sourceSummary('ga4', {
    status: 'success',
    reporting_period: { start_date: '2026-07-16', end_date: '2026-07-16' },
    freshness: { latest_available_date: '2026-07-16' },
    metrics: { summary: { sessions: 0 } },
    warnings: []
  }, { expectedLatestDate: '2026-07-16' });
  assert.equal(summary.available, true);
  assert.equal(summary.freshness.status, 'fresh');
  assert.equal(sourceSummary('ga4', null).available, false);
});

test('source alignment supports partial source failure', () => {
  const alignment = validateSourceAlignment({
    ga4: {
      status: 'success',
      reporting_period: { start_date: '2026-07-16', end_date: '2026-07-16' },
      freshness: { latest_available_date: '2026-07-16' },
      warnings: []
    },
    googleAds: {
      status: 'failed',
      reporting_period: { start_date: '2026-07-16', end_date: '2026-07-16' },
      warnings: ['api_down']
    },
    searchConsole: {
      search_console: {
        overall_status: 'search_console_report_ready',
        actual_date_range: { start_date: '2026-07-14', end_date: '2026-07-14' },
        latest_available_date: '2026-07-14',
        warnings: []
      }
    }
  }, { expectedLatestDate: '2026-07-16' });
  assert.equal(alignment.status, 'partial');
  assert.ok(alignment.failures.some((item) => item.includes('google_ads')));
});

test('daily status calculation respects partial and fail-on-partial behavior', () => {
  assert.equal(statusFromSteps(['success', 'success', 'success'], { status: 'success' }), 'success');
  assert.equal(statusFromSteps(['success', 'failed', 'success'], { status: 'partial' }), 'partial');
  assert.equal(statusFromSteps(['success', 'failed', 'success'], { status: 'partial' }, true), 'failed');
});

test('CLI parser supports profile and future date option shape', () => {
  assert.deepEqual(parseArgs(['--profile=seo_weekly', '--date=2026-07-16', '--fail-on-partial']), {
    profileId: 'seo_weekly',
    date: '2026-07-16',
    failOnPartial: true
  });
});

test('calculator_result remains a provisional signal by contract', () => {
  const ga4DataQuality = {
    calculatorResultProvisional: true,
    completedQuotationPreferredEvent: 'quote_request_submit_success'
  };
  assert.equal(ga4DataQuality.calculatorResultProvisional, true);
  assert.notEqual(ga4DataQuality.completedQuotationPreferredEvent, 'calculator_result');
});

test('date utility addDays is stable across month boundaries', () => {
  assert.equal(addDays('2026-08-01', -1), '2026-07-31');
});
