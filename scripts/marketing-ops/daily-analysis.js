'use strict';

const fs = require('fs');
const path = require('path');
const { runGa4DailyAnalysis } = require('./ga4-analysis');
const { runGoogleAdsDailyAnalysis } = require('./google-ads-analysis');
const { runSearchConsoleReport } = require('./search-console-report');
const { runMarketingIntelligence } = require('./marketing-intelligence');
const { validateSourceAlignment } = require('./intelligence/daily/source-alignment');
const { dateInCostaRica } = require('./intelligence/reporting/writer');

function parseArgs(argv = []) {
  const options = { profileId: 'executive_daily' };
  for (const arg of argv) {
    if (arg.startsWith('--profile=')) options.profileId = arg.slice('--profile='.length);
    if (arg.startsWith('--date=')) options.date = arg.slice('--date='.length);
    if (arg === '--fail-on-partial') options.failOnPartial = true;
  }
  return options;
}

function nowMs() {
  return Date.now();
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function writeJson(filePath, data) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

function copyIfExists(sourcePath, targetPath) {
  if (!sourcePath || !fs.existsSync(sourcePath)) return false;
  ensureDir(path.dirname(targetPath));
  fs.copyFileSync(sourcePath, targetPath);
  return true;
}

function buildRunId(startIso) {
  return `marketing-daily-${startIso.replace(/[^0-9]/g, '').slice(0, 14)}`;
}

function githubMetadata(env = process.env) {
  const refName = env.GITHUB_REF_NAME || (env.GITHUB_REF ? env.GITHUB_REF.replace(/^refs\/heads\//, '') : null);
  return {
    github_actions: env.GITHUB_ACTIONS === 'true',
    github_run_id: env.GITHUB_RUN_ID || null,
    github_run_attempt: env.GITHUB_RUN_ATTEMPT || null,
    git_commit_sha: env.GITHUB_SHA || null,
    branch: refName || null,
    trigger_type: env.GITHUB_EVENT_NAME || 'local'
  };
}

function statusFromSteps(stepStatuses, alignment, failOnPartial = false) {
  if (stepStatuses.every((status) => status === 'success' || status === 'success_with_warnings')) {
    return alignment.status === 'success' ? 'success' : 'success_with_warnings';
  }
  if (stepStatuses.some((status) => status === 'success' || status === 'success_with_warnings')) {
    return failOnPartial ? 'failed' : 'partial';
  }
  return 'failed';
}

function sourceStatus(result) {
  const status = result?.report?.status || result?.report?.search_console?.overall_status || 'failed';
  if (status === 'search_console_report_ready') return 'success';
  return status;
}

function writeInsightArtifacts(root, date, intelligenceRun) {
  const latestDir = path.join(root, 'docs/marketing-ops-daily/latest');
  const datedDir = path.join(root, `docs/marketing-ops-daily/${date}`);
  const sourceFindings = intelligenceRun.intelligence.sourceFindings || [];
  const bySource = {
    ga4: sourceFindings.filter((finding) => finding.sourceSystems.includes('ga4')),
    google_ads: sourceFindings.filter((finding) => finding.sourceSystems.includes('google_ads')),
    search_console: sourceFindings.filter((finding) => finding.sourceSystems.includes('search_console'))
  };
  const paths = {};
  for (const [source, findings] of Object.entries(bySource)) {
    const fileName = `${source.replace('_', '-')}-insights.json`;
    const payload = {
      source,
      generated_at: new Date().toISOString(),
      finding_count: findings.length,
      findings
    };
    const latestPath = path.join(latestDir, fileName);
    const datedPath = path.join(datedDir, fileName);
    writeJson(latestPath, payload);
    writeJson(datedPath, payload);
    paths[source] = { latest: latestPath, dated: datedPath };
  }
  return paths;
}

async function runStep(name, fn) {
  const start = nowMs();
  try {
    const result = await fn();
    return {
      name,
      status: sourceStatus(result),
      durationMs: nowMs() - start,
      result,
      error: null
    };
  } catch (error) {
    return {
      name,
      status: 'failed',
      durationMs: nowMs() - start,
      result: null,
      error: error && error.message ? error.message : String(error)
    };
  }
}

async function runDailyAnalysis(root, argv = []) {
  const options = parseArgs(argv);
  const startTime = new Date();
  const startIso = startTime.toISOString();
  const runId = buildRunId(startIso);
  const reportDate = options.date || dateInCostaRica(startTime);
  const latestDir = path.join(root, 'docs/marketing-ops-daily/latest');
  const datedDir = path.join(root, `docs/marketing-ops-daily/${reportDate}`);
  ensureDir(latestDir);
  ensureDir(datedDir);

  const ga4Step = await runStep('ga4', () => runGa4DailyAnalysis(root, { date: options.date }));
  const adsStep = await runStep('google_ads', () => runGoogleAdsDailyAnalysis(root, { date: options.date }));
  const searchConsoleStep = await runStep('search_console', () => runSearchConsoleReport(root));

  const searchConsoleLatest = searchConsoleStep.result?.paths?.json;
  copyIfExists(searchConsoleLatest, path.join(latestDir, 'search-console-report.json'));
  copyIfExists(searchConsoleLatest, path.join(datedDir, 'search-console-report.json'));

  const alignment = validateSourceAlignment({
    ga4: ga4Step.result?.report || null,
    googleAds: adsStep.result?.report || null,
    searchConsole: searchConsoleStep.result?.report || null
  });

  const intelligenceRun = runMarketingIntelligence(root, { profileId: options.profileId });
  const insightPaths = writeInsightArtifacts(root, reportDate, intelligenceRun);
  const endIso = new Date().toISOString();
  const stepStatuses = [ga4Step.status, adsStep.status, searchConsoleStep.status];
  const finalStatus = statusFromSteps(stepStatuses, alignment, options.failOnPartial);

  const manifest = {
    run_id: runId,
    github: githubMetadata(),
    start_time: startIso,
    end_time: endIso,
    duration_ms: new Date(endIso).getTime() - startTime.getTime(),
    timezone: 'America/Costa_Rica',
    profile: options.profileId,
    final_platform_status: finalStatus,
    source_statuses: {
      ga4: ga4Step.status,
      google_ads: adsStep.status,
      search_console: searchConsoleStep.status
    },
    source_durations_ms: {
      ga4: ga4Step.durationMs,
      google_ads: adsStep.durationMs,
      search_console: searchConsoleStep.durationMs
    },
    artifact_paths: {
      ga4_report: ga4Step.result?.paths || null,
      google_ads_report: adsStep.result?.paths || null,
      search_console_report: searchConsoleStep.result?.paths || null,
      daily_search_console_copy: {
        latest: path.join(latestDir, 'search-console-report.json'),
        dated: path.join(datedDir, 'search-console-report.json')
      },
      intelligence_report: intelligenceRun.paths,
      insights: insightPaths
    },
    reporting_periods: {
      ga4: ga4Step.result?.report?.reporting_period || null,
      google_ads: adsStep.result?.report?.reporting_period || null,
      search_console: searchConsoleStep.result?.report?.search_console?.actual_date_range || null
    },
    freshness: alignment.sources,
    comparability: alignment.comparability,
    warnings: [
      ...alignment.warnings,
      ...[ga4Step, adsStep, searchConsoleStep].filter((step) => step.error).map((step) => `${step.name}: ${step.error}`)
    ],
    failures: alignment.failures,
    safety: {
      schedulerActivated: false,
      searchConsoleWritesMade: false,
      googleAdsWritesMade: false,
      ga4WritesMade: false,
      gtmWritesMade: false,
      productionChangesMade: false,
      credentialsModified: false,
      secretsPrinted: false
    }
  };

  const manifestPaths = {
    latest: path.join(latestDir, 'execution-manifest.json'),
    dated: path.join(datedDir, 'execution-manifest.json')
  };
  writeJson(manifestPaths.latest, manifest);
  writeJson(manifestPaths.dated, manifest);

  return {
    manifest,
    manifestPaths,
    steps: { ga4: ga4Step, googleAds: adsStep, searchConsole: searchConsoleStep },
    intelligenceRun,
    alignment
  };
}

function summaryLines(result) {
  return [
    `Daily analysis status: ${result.manifest.final_platform_status}`,
    `Profile: ${result.manifest.profile}`,
    `GA4: ${result.manifest.source_statuses.ga4}`,
    `Google Ads: ${result.manifest.source_statuses.google_ads}`,
    `Search Console: ${result.manifest.source_statuses.search_console}`,
    `Comparability: ${result.manifest.comparability.status}`,
    `Warnings: ${result.manifest.warnings.length ? result.manifest.warnings.slice(0, 5).join('; ') : 'none'}`,
    `Manifest: ${result.manifestPaths.latest}`,
    `Executive report: ${result.intelligenceRun.paths.latestMarkdown}`,
    'Mutation statement: no Search Console, Google Ads, GA4, GTM, website, production, credential, scheduler, or deployment changes were performed.'
  ];
}

module.exports = {
  githubMetadata,
  parseArgs,
  runDailyAnalysis,
  statusFromSteps,
  summaryLines
};
