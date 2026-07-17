#!/usr/bin/env node
'use strict';

const { repoRoot } = require('./config');
const { loadDotEnv } = require('./env-loader');
const { formatStatus, maskSecretsInText } = require('./utils');
const { runRepoCheck } = require('./checks/repo-check');
const { runGa4Check } = require('./checks/ga4-check');
const { runGtmCheck } = require('./checks/gtm-check');
const { runGoogleAdsCheck } = require('./checks/google-ads-check');
const { runMetaCheck } = require('./checks/meta-check');
const { writeMarkdownReport } = require('./report/markdown-report');
const { buildDryRunPlan, mergeDryRunPlan } = require('./planner/dry-run-plan');
const { readDryRunPlan, writeDryRunPlan } = require('./planner/plan-writer');
const { runApply } = require('./apply/apply-runner');
const { runGtmPreflight, printPreflightSummary } = require('./gtm-preflight');
const { runGtmPayloadReview, printPayloadReviewSummary } = require('./gtm-payload-review');
const { runGtmPreviewQaReport, printSummary: printGtmPreviewQaSummary } = require('./gtm-preview-qa-report');
const { runGtmGa4TagsPayloadReview, printSummary: printGtmGa4TagsPayloadReviewSummary } = require('./gtm-ga4-tags-payload-review');
const { runGtmGa4TagsPreviewQa, printSummary: printGtmGa4TagsPreviewQaSummary } = require('./gtm-ga4-tags-preview-qa');
const { runGtmPublishReadinessReview, printSummary: printGtmPublishReadinessSummary } = require('./gtm-publish-readiness-review');
const { runGtmControlledPublish, outputLines: gtmPublishOutputLines } = require('./gtm-publish-execution');
const {
  runGa4MonitoringReadiness,
  summaryLines: ga4MonitoringReadinessSummary
} = require('./ga4-monitoring-readiness');
const {
  runGa4EventProcessingValidation,
  summaryLines: ga4EventProcessingValidationSummary
} = require('./ga4-event-processing-validation');
const {
  runGa4MonitoringDashboard,
  summaryLines: ga4MonitoringDashboardSummary
} = require('./ga4-monitoring-dashboard');
const {
  runPaidMediaConversionMap,
  summaryLines: paidMediaConversionMapSummary
} = require('./paid-media-conversion-map');
const {
  runGoogleAdsImportPlanning,
  summaryLines: googleAdsImportPlanningSummary
} = require('./google-ads-import-planning');
const {
  runGoogleAdsImportPayloadReview,
  summaryLines: googleAdsImportPayloadReviewSummary
} = require('./google-ads-import-payload-review');
const {
  runGoogleAdsAccountPreflight,
  summaryLines: googleAdsAccountPreflightSummary
} = require('./google-ads-account-preflight');
const {
  runGoogleAdsManualMappingDecision,
  summaryLines: googleAdsManualMappingDecisionSummary
} = require('./google-ads-manual-mapping-decision');
const {
  runGoogleAdsApplyPayloadFinalReview,
  summaryLines: googleAdsApplyPayloadFinalReviewSummary
} = require('./google-ads-apply-payload-final-review');
const {
  runGoogleAdsControlledImportApproval,
  summaryLines: googleAdsControlledImportApprovalSummary
} = require('./google-ads-controlled-import-approval');
const {
  runGoogleAdsControlledImportDryRun,
  summaryLines: googleAdsControlledImportDryRunSummary
} = require('./google-ads-controlled-import-dry-run');
const {
  runGoogleAdsApplyExecutionApproval,
  summaryLines: googleAdsApplyExecutionApprovalSummary
} = require('./google-ads-apply-execution-approval');
const {
  runGoogleAdsControlledImportApplyExecution,
  summaryLines: googleAdsControlledImportApplyExecutionSummary
} = require('./google-ads-controlled-import-apply-execution');
const {
  runGoogleAdsGa4ImportDiagnostic,
  summaryLines: googleAdsGa4ImportDiagnosticSummary
} = require('./google-ads-ga4-import-diagnostic');
const {
  runGoogleAdsPostApplyMonitoring,
  summaryLines: googleAdsPostApplyMonitoringSummary
} = require('./google-ads-post-apply-monitoring');
const {
  runGoogleAdsConversionMonitoringWindow,
  summaryLines: googleAdsConversionMonitoringWindowSummary
} = require('./google-ads-conversion-monitoring-window');
const {
  runSearchConsoleReport,
  summaryLines: searchConsoleSummary
} = require('./search-console-report');
const {
  runMarketingIntelligence,
  summaryLines: marketingIntelligenceSummary
} = require('./marketing-intelligence');
const {
  runGa4DailyAnalysis,
  summaryLines: ga4DailyAnalysisSummary
} = require('./ga4-analysis');
const {
  runGoogleAdsDailyAnalysis,
  summaryLines: googleAdsDailyAnalysisSummary
} = require('./google-ads-analysis');
const {
  runDailyAnalysis,
  summaryLines: dailyAnalysisSummary
} = require('./daily-analysis');
const {
  runCiPreflight,
  summaryLines: ciPreflightSummary
} = require('./ci-preflight');
const {
  validateManifest,
  summaryLines: dailyAnalysisValidationSummary
} = require('./daily-analysis-validate');
const { runGtmGa4TagsControlledCreate, outputLines: gtmGa4TagsCreateOutputLines } = require('./apply/gtm-ga4-tags-create');
const {
  safeOutputLines: gtmEditOauthOutputLines,
  writeGtmEditAuthorizationUrl
} = require('./oauth-gtm-edit-url');
const {
  safeOutputLines: gtmPublishOauthOutputLines,
  writeGtmPublishAuthorizationUrl
} = require('./oauth-gtm-publish-url');

const root = repoRoot();
loadDotEnv(root);

function printResult(result) {
  console.log(`${result.name}: ${formatStatus(result.status)}`);
  for (const check of result.checks || []) {
    console.log(`- [${formatStatus(check.status)}] ${check.label}`);
    if (check.details) {
      console.log(`  ${maskSecretsInText(check.details)}`);
    }
  }
}

async function runAll() {
  return [
    runRepoCheck(root),
    await runGa4Check(),
    await runGtmCheck(),
    runGoogleAdsCheck(),
    runMetaCheck()
  ];
}

function printPlanSummary(plan, paths) {
  console.log(`Dry-run plan: ${plan.mode}`);
  console.log(`- Proposed GA4 actions: ${plan.summary.totalProposedGa4Actions}`);
  console.log(`- Proposed GTM actions: ${plan.summary.totalProposedGtmActions}`);
  console.log(`- Blocked actions: ${plan.summary.totalBlockedActions}`);
  console.log(`- Mutation performed: ${plan.mutationPerformed}`);
  if (paths) {
    console.log(`- Markdown: ${paths.markdownPath}`);
    console.log(`- JSON: ${paths.jsonPath}`);
  }
}

async function runPlan(scope) {
  let ga4Result = null;
  let gtmResult = null;
  let reportResults = null;

  if (scope === 'all') {
    reportResults = [
      runRepoCheck(root),
      await runGa4Check(),
      await runGtmCheck(),
      runGoogleAdsCheck(),
      runMetaCheck()
    ];
    ga4Result = reportResults.find((result) => result.name === 'GA4 checks');
    gtmResult = reportResults.find((result) => result.name === 'GTM checks');
  } else if (scope === 'ga4') {
    ga4Result = await runGa4Check();
  } else if (scope === 'gtm') {
    gtmResult = await runGtmCheck();
  }

  const partialPlan = buildDryRunPlan({ ga4Result, gtmResult, scope });
  const existingPlan = readDryRunPlan(root);
  const plan = mergeDryRunPlan(existingPlan, partialPlan, scope);
  const paths = writeDryRunPlan(root, plan);

  if (reportResults) {
    writeMarkdownReport(root, reportResults, { plan });
  }

  printPlanSummary(plan, paths);
  console.log('Mutation statement: No GA4 or GTM mutations were performed. This is a dry-run plan only.');
}

async function runApplyCommand(scope, validateOnly, argv, requestedMode) {
  const applyResult = await runApply(root, { scope, validateOnly, argv, requestedMode });
  const results = await runAll();
  const reportPath = writeMarkdownReport(root, results, { apply: applyResult.summary });

  for (const line of applyResult.outputLines) {
    console.log(maskSecretsInText(line));
  }
  console.log(`Report written: ${reportPath}`);
  console.log(applyResult.summary.mutationStatement);

  if (applyResult.exitCode) {
    process.exitCode = applyResult.exitCode;
  }
}

async function main() {
  const command = process.argv[2] || 'check';
  let results;
  let reportPath = null;

  switch (command) {
    case 'check':
      results = await runAll();
      reportPath = writeMarkdownReport(root, results);
      break;
    case 'report':
      results = await runAll();
      reportPath = writeMarkdownReport(root, results);
      break;
    case 'plan':
      await runPlan('all');
      return;
    case 'plan:ga4':
      await runPlan('ga4');
      return;
    case 'plan:gtm':
      await runPlan('gtm');
      return;
    case 'apply:validate':
      await runApplyCommand('all', true, process.argv.slice(3));
      return;
    case 'gtm:preflight': {
      const preflight = await runGtmPreflight(root);
      for (const line of printPreflightSummary(preflight.report, preflight.paths)) {
        console.log(line);
      }
      return;
    }
    case 'gtm:payload-review': {
      const payloadReview = runGtmPayloadReview(root);
      for (const line of printPayloadReviewSummary(payloadReview.review, payloadReview.paths)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'gtm:preview-qa-report': {
      const qaReport = runGtmPreviewQaReport(root);
      for (const line of printGtmPreviewQaSummary(qaReport.report, qaReport.paths)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'gtm:ga4-tags-payload-review': {
      const tagReview = await runGtmGa4TagsPayloadReview(root);
      for (const line of printGtmGa4TagsPayloadReviewSummary(tagReview.review, tagReview.paths)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'gtm:ga4-tags-preview-qa': {
      const previewQa = runGtmGa4TagsPreviewQa(root);
      for (const line of printGtmGa4TagsPreviewQaSummary(previewQa.report, previewQa.paths)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'gtm:publish-readiness-review': {
      const publishReview = await runGtmPublishReadinessReview(root);
      for (const line of printGtmPublishReadinessSummary(publishReview.review, publishReview.paths)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'ga4:monitoring-readiness': {
      const monitoringReadiness = await runGa4MonitoringReadiness(root);
      for (const line of ga4MonitoringReadinessSummary(monitoringReadiness)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'ga4:event-processing-validation': {
      const eventProcessingValidation = await runGa4EventProcessingValidation(root);
      for (const line of ga4EventProcessingValidationSummary(eventProcessingValidation)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'ga4:monitoring-dashboard': {
      const monitoringDashboard = runGa4MonitoringDashboard(root);
      for (const line of ga4MonitoringDashboardSummary(monitoringDashboard)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'paid-media:conversion-map': {
      const conversionMap = runPaidMediaConversionMap(root);
      for (const line of paidMediaConversionMapSummary(conversionMap)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'google-ads:import-planning': {
      const importPlanning = runGoogleAdsImportPlanning(root);
      for (const line of googleAdsImportPlanningSummary(importPlanning)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'google-ads:payload-review': {
      const payloadReview = runGoogleAdsImportPayloadReview(root);
      for (const line of googleAdsImportPayloadReviewSummary(payloadReview)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'google-ads:account-preflight': {
      const accountPreflight = await runGoogleAdsAccountPreflight(root);
      for (const line of googleAdsAccountPreflightSummary(accountPreflight)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'google-ads:apply-payload-final-review': {
      const finalReview = runGoogleAdsApplyPayloadFinalReview(root);
      for (const line of googleAdsApplyPayloadFinalReviewSummary(finalReview)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'google-ads:controlled-import-approval': {
      const approval = runGoogleAdsControlledImportApproval(root);
      for (const line of googleAdsControlledImportApprovalSummary(approval)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'google-ads:mapping-decision': {
      const mappingDecision = runGoogleAdsManualMappingDecision(root);
      for (const line of googleAdsManualMappingDecisionSummary(mappingDecision)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'google-ads:controlled-import-dry-run': {
      const dryRun = runGoogleAdsControlledImportDryRun(root);
      for (const line of googleAdsControlledImportDryRunSummary(dryRun)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'google-ads:apply-execution-approval': {
      const approval = runGoogleAdsApplyExecutionApproval(root);
      for (const line of googleAdsApplyExecutionApprovalSummary(approval)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'google-ads:controlled-import-apply': {
      const execution = await runGoogleAdsControlledImportApplyExecution(root, process.argv.slice(3));
      for (const line of googleAdsControlledImportApplyExecutionSummary(execution)) {
        console.log(maskSecretsInText(line));
      }
      if (execution.report.exitCode) process.exitCode = execution.report.exitCode;
      return;
    }
    case 'google-ads:ga4-import-diagnostic': {
      const diagnostic = await runGoogleAdsGa4ImportDiagnostic(root);
      for (const line of googleAdsGa4ImportDiagnosticSummary(diagnostic)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'google-ads:post-apply-monitoring': {
      const monitoring = await runGoogleAdsPostApplyMonitoring(root);
      for (const line of googleAdsPostApplyMonitoringSummary(monitoring)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'google-ads:conversion-monitoring-window': {
      const monitoringWindow = await runGoogleAdsConversionMonitoringWindow(root);
      for (const line of googleAdsConversionMonitoringWindowSummary(monitoringWindow)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'search-console': {
      const searchConsoleReport = await runSearchConsoleReport(root);
      for (const line of searchConsoleSummary(searchConsoleReport)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'intelligence': {
      const intelligenceRun = runMarketingIntelligence(root);
      for (const line of marketingIntelligenceSummary(intelligenceRun)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'ga4-analysis': {
      const ga4Analysis = await runGa4DailyAnalysis(root);
      for (const line of ga4DailyAnalysisSummary(ga4Analysis)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'google-ads-analysis': {
      const googleAdsAnalysis = await runGoogleAdsDailyAnalysis(root);
      for (const line of googleAdsDailyAnalysisSummary(googleAdsAnalysis)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'daily-analysis': {
      const dailyAnalysis = await runDailyAnalysis(root, process.argv.slice(3));
      for (const line of dailyAnalysisSummary(dailyAnalysis)) {
        console.log(maskSecretsInText(line));
      }
      return;
    }
    case 'ci-preflight': {
      const ciPreflight = runCiPreflight(root);
      for (const line of ciPreflightSummary(ciPreflight.preflight, ciPreflight.filePath)) {
        console.log(maskSecretsInText(line));
      }
      if (ciPreflight.preflight.status !== 'pass') process.exitCode = 1;
      return;
    }
    case 'daily-analysis:validate': {
      const validation = validateManifest(root);
      for (const line of dailyAnalysisValidationSummary(validation)) {
        console.log(maskSecretsInText(line));
      }
      if (validation.status !== 'pass' || validation.workflowOutcome !== 'success') process.exitCode = 1;
      return;
    }
    case 'oauth:gtm-edit-url': {
      try {
        const oauthUrl = writeGtmEditAuthorizationUrl(root);
        for (const line of gtmEditOauthOutputLines(oauthUrl)) {
          console.log(maskSecretsInText(line));
        }
      } catch (error) {
        console.error(maskSecretsInText(error && error.message ? error.message : String(error)));
        process.exitCode = 1;
      }
      return;
    }
    case 'oauth:gtm-publish-url': {
      try {
        const oauthUrl = writeGtmPublishAuthorizationUrl(root);
        for (const line of gtmPublishOauthOutputLines(oauthUrl)) {
          console.log(maskSecretsInText(line));
        }
      } catch (error) {
        console.error(maskSecretsInText(error && error.message ? error.message : String(error)));
        process.exitCode = 1;
      }
      return;
    }
    case 'apply':
      await runApplyCommand('all', false, process.argv.slice(3));
      return;
    case 'apply:ga4':
      await runApplyCommand('ga4', false, process.argv.slice(3), 'preview');
      return;
    case 'apply:ga4:create':
      await runApplyCommand('ga4', false, process.argv.slice(3), 'ga4_controlled_create');
      return;
    case 'apply:gtm':
      await runApplyCommand('gtm', false, process.argv.slice(3));
      return;
    case 'apply:gtm:create':
      await runApplyCommand('gtm', false, process.argv.slice(3), 'gtm_controlled_create');
      return;
    case 'apply:gtm:ga4-tags:create': {
      const createRun = await runGtmGa4TagsControlledCreate(root, process.argv.slice(3));
      for (const line of gtmGa4TagsCreateOutputLines(createRun)) {
        console.log(maskSecretsInText(line));
      }
      if (createRun.exitCode) process.exitCode = createRun.exitCode;
      return;
    }
    case 'apply:gtm:publish': {
      const publishRun = await runGtmControlledPublish(root, process.argv.slice(3));
      for (const line of gtmPublishOutputLines(publishRun)) {
        console.log(maskSecretsInText(line));
      }
      if (publishRun.exitCode) process.exitCode = publishRun.exitCode;
      return;
    }
    case 'repo':
      results = [runRepoCheck(root)];
      break;
    case 'ga4':
      results = [await runGa4Check()];
      break;
    case 'gtm':
      results = [await runGtmCheck()];
      break;
    case 'ads':
    case 'google-ads':
      results = [runGoogleAdsCheck()];
      break;
    case 'meta':
      results = [runMetaCheck()];
      break;
    default:
      console.error(`Unknown command: ${command}`);
      console.error('Usage: node scripts/marketing-ops/index.js [check|report|repo|ga4|ga4:monitoring-readiness|ga4:event-processing-validation|ga4:monitoring-dashboard|paid-media:conversion-map|google-ads:import-planning|google-ads:payload-review|google-ads:account-preflight|google-ads:apply-payload-final-review|google-ads:controlled-import-approval|google-ads:mapping-decision|google-ads:controlled-import-dry-run|google-ads:apply-execution-approval|google-ads:controlled-import-apply|google-ads:ga4-import-diagnostic|google-ads:post-apply-monitoring|google-ads:conversion-monitoring-window|search-console|intelligence|ga4-analysis|google-ads-analysis|daily-analysis|ci-preflight|daily-analysis:validate|gtm|gtm:preflight|gtm:payload-review|gtm:preview-qa-report|gtm:ga4-tags-payload-review|gtm:ga4-tags-preview-qa|gtm:publish-readiness-review|oauth:gtm-edit-url|oauth:gtm-publish-url|ads|meta|plan|plan:ga4|plan:gtm|apply|apply:ga4|apply:ga4:create|apply:gtm|apply:gtm:create|apply:gtm:ga4-tags:create|apply:gtm:publish|apply:validate]');
      process.exitCode = 1;
      return;
  }

  for (const result of results) {
    printResult(result);
  }

  if (reportPath) {
    console.log(`Report written: ${reportPath}`);
  }

  console.log('Mutation statement: no GA4, GTM, Google Ads, or Meta platform mutations were performed.');
}

try {
  main().catch((error) => {
    console.error(maskSecretsInText(error && error.stack ? error.stack : String(error)));
    process.exitCode = 1;
  });
} catch (error) {
  console.error(maskSecretsInText(error && error.stack ? error.stack : String(error)));
  process.exitCode = 1;
}
