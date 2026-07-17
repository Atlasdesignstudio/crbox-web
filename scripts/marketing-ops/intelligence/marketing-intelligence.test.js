'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { createFinding, dedupeFindings, scoreFinding } = require('./schema');
const { loadMarketingSources } = require('./sources/artifact-sources');
const { runIntelligenceEngine } = require('./engine');
const { prioritizeForProfile } = require('./reporting/profiles');
const { runMarketingIntelligence } = require('../marketing-intelligence');

function makeRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'crbox-intelligence-test-'));
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  return root;
}

function writeJson(root, relativePath, data) {
  const filePath = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

function seedArtifacts(root) {
  writeJson(root, 'docs/marketing-ops-ga4-event-processing-validation.json', {
    generatedAt: '2026-07-17T00:00:00.000Z',
    validationStatus: 'pass_with_limitations',
    dateRanges: [{ startDate: '2026-07-10', endDate: '2026-07-16' }],
    eventVolumeValidation: [
      { eventName: 'signup_success', last7DaysCount: 0, status: 'zero_volume_warning' },
      { eventName: 'quote_request_submit_success', last7DaysCount: 0, status: 'zero_volume_warning' },
      { eventName: 'calculator_result', last7DaysCount: 4, status: 'observed_recently' }
    ],
    attributionQuality: { status: 'pass_with_limitations' }
  });
  writeJson(root, 'docs/marketing-ops-ga4-monitoring-dashboard.json', {
    generatedAt: '2026-07-17T00:00:00.000Z',
    overallStatus: 'ready_with_limitations'
  });
  writeJson(root, 'docs/marketing-ops-ga4-monitoring-readiness.json', {
    generatedAt: '2026-07-17T00:00:00.000Z',
    readinessStatus: 'pass'
  });
  writeJson(root, 'docs/marketing-ops-google-ads-account-preflight.json', {
    generatedAt: '2026-07-17T00:00:00.000Z',
    overallStatus: 'read_only_preflight_pass_with_findings',
    permissionAccessStatus: { sanitizedMessage: 'read_only_access_succeeded' },
    accountIdentity: { descriptiveName: 'CRBOX' },
    existingConversionActions: [
      { name: 'CRBOX Website (web) quote_request_submit_success', includeInConversionsMetric: true },
      { name: 'CRBOX Website (web) signup_success', includeInConversionsMetric: false }
    ],
    ga4LinkStatus: { status: 'requires_manual_confirmation' },
    autoTaggingStatus: { status: 'checked' }
  });
  writeJson(root, 'docs/marketing-ops-paid-media-conversion-map.json', {
    generatedAt: '2026-07-17T00:00:00.000Z',
    primaryConversions: [{ eventName: 'quote_request_submit_success' }, { eventName: 'signup_success' }],
    secondaryConversions: [{ eventName: 'calculator_result' }],
    doNotOptimizeEvents: [{ eventName: 'scroll_depth' }]
  });
  writeJson(root, 'docs/marketing-ops-search-console-report.json', {
    search_console: {
      generated_at: '2026-07-17T00:00:00.000Z',
      property: 'sc-domain:crbox.cr',
      overall_status: 'search_console_report_ready',
      actual_date_range: { start_date: '2026-07-09', end_date: '2026-07-15' },
      comparison_date_range: { start_date: '2026-07-02', end_date: '2026-07-08' },
      latest_available_date: '2026-07-15',
      complete_days: 7,
      summary: {
        current: { clicks: 100, impressions: 2000, ctr: 0.05, average_position: 6 },
        previous: { clicks: 150, impressions: 1800, ctr: 0.083333, average_position: 5 }
      },
      comparison: {
        ctr: { direction: 'declining' }
      },
      opportunities: [
        { type: 'ranking_position_4_to_15_query', label: 'casillero costa rica', evidence: { impressions: 30 } },
        { type: 'http_url_in_search_console', label: 'http://crbox.cr/tarifas.html', evidence: { impressions: 10 } }
      ],
      warnings: []
    }
  });
}

test('common finding schema scores and normalizes findings', () => {
  const finding = createFinding({
    sourceSystems: ['ga4'],
    category: 'Conversion Health',
    severity: 'high',
    confidence: 'high',
    title: 'Signup dropped',
    relatedKpis: ['signup_success']
  });
  assert.equal(finding.category, 'conversion_health');
  assert.equal(finding.severity, 'high');
  assert.ok(finding.priorityScore > 0);
  assert.equal(scoreFinding(finding), finding.priorityScore);
});

test('dedupe keeps the highest-priority finding by id', () => {
  const low = createFinding({ id: 'same', title: 'Low', severity: 'low' });
  const high = createFinding({ id: 'same', title: 'High', severity: 'high' });
  const deduped = dedupeFindings([low, high]);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].title, 'High');
});

test('artifact sources normalize available GA4, Ads, and Search Console data', () => {
  const root = makeRoot();
  seedArtifacts(root);
  const bundle = loadMarketingSources(root);
  assert.equal(bundle.mode, 'artifact_backed_read_only');
  assert.equal(bundle.sources.ga4.available, true);
  assert.equal(bundle.sources.google_ads.conversionActionCount, 2);
  assert.equal(bundle.sources.search_console.completeDays, 7);
});

test('engine creates source and unified findings without LLM use', () => {
  const root = makeRoot();
  seedArtifacts(root);
  const intelligence = runIntelligenceEngine(loadMarketingSources(root));
  assert.ok(intelligence.findingCounts.sourceFindings > 0);
  assert.ok(intelligence.findingCounts.unifiedFindings > 0);
  assert.equal(intelligence.safety.llmInterpretationUsed, false);
  assert.ok(intelligence.allFindings.some((finding) => finding.sourceSystems.includes('search_console')));
});

test('profile prioritization adapts finding order', () => {
  const findings = [
    createFinding({ title: 'SEO', category: 'organic_search', severity: 'medium', sourceSystems: ['search_console'] }),
    createFinding({ title: 'Conversion', category: 'conversion_health', severity: 'medium', sourceSystems: ['ga4'] })
  ];
  const seo = prioritizeForProfile(findings, 'seo_weekly');
  const conversion = prioritizeForProfile(findings, 'conversion_health');
  assert.equal(seo[0].title, 'SEO');
  assert.equal(conversion[0].title, 'Conversion');
});

test('marketing intelligence command writes latest and dated artifacts', () => {
  const root = makeRoot();
  seedArtifacts(root);
  const result = runMarketingIntelligence(root);
  assert.ok(fs.existsSync(result.paths.latestJson));
  assert.ok(fs.existsSync(result.paths.latestMarkdown));
  assert.ok(fs.existsSync(result.paths.datedJson));
  assert.ok(fs.existsSync(result.paths.datedMarkdown));
  assert.equal(result.report.safety.googleAdsWritesMade, false);
});

test('missing sources become data-quality findings instead of hard failures', () => {
  const root = makeRoot();
  const intelligence = runIntelligenceEngine(loadMarketingSources(root));
  assert.ok(intelligence.allFindings.some((finding) => finding.title.includes('artifact is unavailable')));
});
