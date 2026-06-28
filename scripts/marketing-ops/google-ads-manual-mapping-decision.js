'use strict';

const fs = require('fs');
const path = require('path');

const SOURCE_ARTIFACTS = Object.freeze([
  'docs/marketing-ops-google-ads-controlled-import-approval.json',
  'docs/marketing-ops-google-ads-apply-payload-final-review.json',
  'docs/marketing-ops-google-ads-account-preflight.json'
]);

const OWNER_DECISIONS = Object.freeze({
  quote_request_submit_success: {
    decision: 'APPROVE_REUSE_EXISTING_AS_PRIMARY',
    approvedDisposition: 'reuse_existing_as_primary',
    approvedAction: 'CRBOX Website (web) quote_request_submit_success',
    createDuplicate: false,
    conversionColumn: true,
    ownerDecisionSummary: 'Use/map the existing action as the canonical quote lead conversion. Do not create a duplicate.'
  },
  signup_success: {
    decision: 'APPROVE_REUSE_EXISTING_QUALITY_PENDING',
    approvedDisposition: 'reuse_existing_quality_pending',
    approvedAction: 'CRBOX Website (web) signup_success',
    createDuplicate: false,
    conversionColumn: 'quality_dependent_not_primary_bidding_until_quality_confirmed',
    ownerDecisionSummary: 'Use/map the existing action. Do not create a duplicate. Keep conversions-column inclusion quality-dependent and avoid primary bidding until signup quality is confirmed.'
  },
  contact_form_submit_success: {
    decision: 'APPROVE_CREATE_SECONDARY_EXCLUDED',
    approvedDisposition: 'create_secondary_excluded',
    approvedAction: 'CRBOX - Contact Form Submitted',
    createDuplicate: false,
    conversionColumn: false,
    ownerDecisionSummary: 'Create/import only as secondary observation and exclude from conversions column initially.'
  },
  calculator_result: {
    decision: 'APPROVE_CREATE_SECONDARY_EXCLUDED',
    approvedDisposition: 'create_secondary_excluded',
    approvedAction: 'CRBOX - Calculator Result Generated',
    createDuplicate: false,
    conversionColumn: false,
    ownerDecisionSummary: 'Create/import only as secondary observation and exclude from conversions column initially.'
  },
  whatsapp_click: {
    decision: 'APPROVE_CREATE_SECONDARY_EXCLUDED',
    approvedDisposition: 'create_secondary_excluded',
    approvedAction: 'CRBOX - WhatsApp Click',
    createDuplicate: false,
    conversionColumn: false,
    ownerDecisionSummary: 'Create/import only as secondary observation and exclude from conversions column initially.'
  },
  email_click: {
    decision: 'APPROVE_CREATE_SECONDARY_EXCLUDED',
    approvedDisposition: 'create_secondary_excluded',
    approvedAction: 'CRBOX - Email Click',
    createDuplicate: false,
    conversionColumn: false,
    ownerDecisionSummary: 'Create/import only as secondary observation and exclude from conversions column initially.'
  },
  phone_click: {
    decision: 'KEEP_BLOCKED',
    approvedDisposition: 'blocked_until_call_tracking',
    approvedAction: 'CRBOX - Phone Click',
    createDuplicate: false,
    conversionColumn: false,
    ownerDecisionSummary: 'Keep blocked until call tracking confirms completed and qualified calls.'
  }
});

function readJson(root, relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) return null;
  return JSON.parse(fs.readFileSync(absolutePath, 'utf8'));
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

function writeText(filePath, content) {
  fs.writeFileSync(filePath, `${content.replace(/\s+$/u, '')}\n`);
}

function sourceArtifactAvailability(root) {
  return SOURCE_ARTIFACTS.map((relativePath) => ({
    path: relativePath,
    available: fs.existsSync(path.join(root, relativePath)),
    requiredForStatus: true
  }));
}

function manualDecisionNeeded(row) {
  if (row.eventName === 'quote_request_submit_success') {
    return 'Owner must decide whether to reuse/map the existing hidden GA4 imported action "CRBOX Website (web) quote_request_submit_success" as the canonical quote lead conversion, or explicitly approve a separate new action. Do not create a duplicate by default.';
  }
  if (row.eventName === 'signup_success') {
    return 'Owner must decide whether to reuse/map the existing hidden GA4 imported action "CRBOX Website (web) signup_success" and whether signup quality is strong enough for conversions-column inclusion. Do not create a duplicate by default.';
  }
  if (row.eventName === 'phone_click') {
    return 'Owner must keep blocked until call tracking confirms completed and qualified calls.';
  }
  if (row.futureApplyDisposition === 'create_or_import_as_secondary_observation_after_approval') {
    return 'Owner must approve future secondary-observation creation/import and confirm it remains excluded from primary bidding and the conversions column initially.';
  }
  return 'Owner must approve before any future apply execution.';
}

function recommendationFor(row) {
  if (row.eventName === 'phone_click') return 'block';
  if (row.futureApplyDisposition === 'map_existing_action_before_apply') return 'reuse_or_map_existing';
  return 'create_new_after_approval';
}

function roleFor(row) {
  if (row.recommendation === 'primary' || row.recommendation === 'primary_quality_dependent') return row.recommendation;
  if (row.recommendation === 'secondary_observation') return 'secondary';
  if (row.recommendation === 'blocked') return 'blocked';
  return row.recommendation || 'not_available';
}

function buildDecisionRows(approval) {
  return (approval?.plannedConversionActionApprovals || []).map((row) => ({
    eventName: row.eventName,
    proposedGoogleAdsActionName: row.proposedActionName,
    role: roleFor(row),
    eventSource: row.eventSource,
    existingMatchingConversionAction: row.existingActionMatches?.length
      ? row.existingActionMatches.map((item) => ({
        id: item.id,
        name: item.name,
        status: item.status,
        type: item.type,
        category: item.category,
        includeInConversionsMetric: item.includeInConversionsMetric
      }))
      : [],
    conflictMappingStatus: row.existingConflictOrMappingRequirement,
    recommendation: recommendationFor(row),
    includeInConversionsRecommendation: row.includeInConversionsRecommendation,
    riskLevel: row.riskLevel,
    exactManualDecisionNeededFromOwner: manualDecisionNeeded(row),
    ownerApprovedDecision: OWNER_DECISIONS[row.eventName] || null,
    ownerDecisionRecorded: Boolean(OWNER_DECISIONS[row.eventName]),
    finalGoNoGoStatus: row.finalGoNoGoStatus,
    applyAllowed: false,
    executeNow: false
  }));
}

function buildReport(root) {
  const approval = readJson(root, 'docs/marketing-ops-google-ads-controlled-import-approval.json');
  const finalReview = readJson(root, 'docs/marketing-ops-google-ads-apply-payload-final-review.json');
  const preflight = readJson(root, 'docs/marketing-ops-google-ads-account-preflight.json');
  const availability = sourceArtifactAvailability(root);
  const missingRequired = availability.some((artifact) => !artifact.available);
  const rows = buildDecisionRows(approval);
  const reuseMapRows = rows.filter((row) => row.recommendation === 'reuse_or_map_existing');
  const createRows = rows.filter((row) => row.recommendation === 'create_new_after_approval');
  const blockedRows = rows.filter((row) => row.recommendation === 'block');
  const remainingManualDecisions = rows.filter((row) => !row.ownerDecisionRecorded);
  const approvedReuseMapRows = rows.filter((row) => row.ownerApprovedDecision?.decision?.startsWith('APPROVE_REUSE_EXISTING'));
  const approvedSecondaryCreateRows = rows.filter((row) => row.ownerApprovedDecision?.decision === 'APPROVE_CREATE_SECONDARY_EXCLUDED');
  const ownerBlockedRows = rows.filter((row) => row.ownerApprovedDecision?.decision === 'KEEP_BLOCKED');
  const sourceReady = approval?.overallStatus === 'approval_gate_ready_mapping_review_required'
    && approval?.applyAllowed === false
    && approval?.executeNow === false
    && finalReview?.overallStatus === 'ready_for_apply_payload_final_review_with_mapping_required'
    && preflight?.overallStatus === 'read_only_preflight_pass_with_findings';

  return {
    generatedAt: new Date().toISOString(),
    phase: '3G-Review',
    mode: 'google_ads_manual_mapping_decision_review_only',
    sourceArtifacts: SOURCE_ARTIFACTS,
    sourceArtifactAvailability: availability,
    overallStatus: missingRequired || !sourceReady
      ? 'blocked_missing_or_unready_source_artifact'
      : 'owner_mapping_decisions_recorded_pre_execution',
    applyAllowed: false,
    executeNow: false,
    accountContext: {
      descriptiveName: preflight?.accountIdentity?.descriptiveName || 'not_available',
      existingConversionActionsCount: preflight?.existingConversionActions?.count ?? 'not_available',
      ga4LinkStatus: preflight?.ga4LinkStatus?.status || 'not_available',
      importReadinessClassification: preflight?.importReadinessClassification || 'not_available'
    },
    manualDecisionSummary: {
      actionsRecommendedToReuseOrMap: reuseMapRows.length,
      actionsRecommendedToCreate: createRows.length,
      actionsBlocked: blockedRows.length,
      approvedReuseOrMapCount: approvedReuseMapRows.length,
      approvedCreateSecondaryExcludedCount: approvedSecondaryCreateRows.length,
      approvedBlockedCount: ownerBlockedRows.length,
      manualDecisionsStillRequired: remainingManualDecisions.length,
      mappingReviewRequiredFor: reuseMapRows.map((row) => row.eventName),
      ownerDecisionsRecordedFor: rows.filter((row) => row.ownerDecisionRecorded).map((row) => row.eventName)
    },
    decisionTable: rows,
    ownerApprovedDecisions: OWNER_DECISIONS,
    preExecutionDecisionSummary: {
      phase3HExecuted: false,
      phase3HCanProceedToDryRunApplyPlanOnly: remainingManualDecisions.length === 0,
      phase3HCanExecuteWritesNow: false,
      reason: 'Owner decisions are recorded, but Phase 3H execution still requires a separate explicit approval and controlled apply workflow.'
    },
    specificMappingDecisions: {
      quote_request_submit_success: manualDecisionNeeded({ eventName: 'quote_request_submit_success' }),
      signup_success: manualDecisionNeeded({ eventName: 'signup_success' })
    },
    recommendedNextStep: 'Proceed to Phase 3H dry-run/apply-plan review only. Do not execute Google Ads writes until separately approved.',
    safety: {
      ga4WritesMade: false,
      gtmWritesMade: false,
      gtmPublished: false,
      googleAdsTouched: false,
      googleAdsWritesMade: false,
      googleAdsConversionActionsCreated: false,
      googleAdsConversionsImported: false,
      googleAdsCampaignsCreated: false,
      metaTouched: false,
      runtimeFilesTouched: false,
      websiteRuntimeFilesTouched: false,
      secretsPrinted: false,
      tokensPrinted: false,
      piiPrinted: false,
      rawClickIdsPrinted: false,
      applyAllowed: false,
      executeNow: false
    }
  };
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function markdownTable(headers, rows) {
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.map((cell) => String(cell ?? 'not_available').replace(/\|/g, '/')).join(' | ')} |`)
  ].join('\n');
}

function buildMarkdown(report) {
  return [
    '# CRBOX Google Ads Manual Mapping Decision Review',
    '',
    '## Executive summary',
    '',
    `- Phase: ${report.phase}`,
    `- Overall status: ${report.overallStatus}`,
    `- applyAllowed: ${report.applyAllowed}`,
    `- executeNow: ${report.executeNow}`,
    `- Actions recommended to reuse/map: ${report.manualDecisionSummary.actionsRecommendedToReuseOrMap}`,
    `- Actions recommended to create: ${report.manualDecisionSummary.actionsRecommendedToCreate}`,
    `- Actions blocked: ${report.manualDecisionSummary.actionsBlocked}`,
    `- Approved reuse/map count: ${report.manualDecisionSummary.approvedReuseOrMapCount}`,
    `- Approved create-secondary count: ${report.manualDecisionSummary.approvedCreateSecondaryExcludedCount}`,
    `- Approved blocked count: ${report.manualDecisionSummary.approvedBlockedCount}`,
    `- Manual decisions still required: ${report.manualDecisionSummary.manualDecisionsStillRequired}`,
    `- Phase 3H executed: ${report.preExecutionDecisionSummary.phase3HExecuted}`,
    `- Phase 3H can proceed to dry-run/apply-plan only: ${report.preExecutionDecisionSummary.phase3HCanProceedToDryRunApplyPlanOnly}`,
    '',
    'This artifact is human review only. It performs no Google Ads writes and does not create/import conversions or campaigns.',
    '',
    '## Decision table',
    '',
    markdownTable(
      ['Event', 'Proposed action', 'Role', 'Existing match', 'Recommendation', 'Owner-approved decision', 'Conversions column', 'Risk', 'Owner decision'],
      report.decisionTable.map((row) => [
        row.eventName,
        row.proposedGoogleAdsActionName,
        row.role,
        row.existingMatchingConversionAction.map((item) => item.name).join('; ') || 'none',
        row.recommendation,
        row.ownerApprovedDecision?.decision || 'not_recorded',
        row.includeInConversionsRecommendation,
        row.riskLevel,
        row.ownerApprovedDecision?.ownerDecisionSummary || row.exactManualDecisionNeededFromOwner
      ])
    ),
    '',
    '## Required mapping decisions',
    '',
    `- quote_request_submit_success: ${report.specificMappingDecisions.quote_request_submit_success}`,
    `- signup_success: ${report.specificMappingDecisions.signup_success}`,
    '',
    '## Recommended next step',
    '',
    report.recommendedNextStep,
    '',
    '## Safety confirmations',
    '',
    '- Google Ads writes made: false',
    '- Google Ads conversion actions created: false',
    '- Google Ads conversions imported: false',
    '- Google Ads campaigns created: false',
    '- GA4/GTM/Meta/runtime changes made: false',
    '- Secrets/tokens/PII/raw click IDs printed: false',
    '- applyAllowed: false',
    '- executeNow: false'
  ].join('\n');
}

function chipClass(value) {
  const text = String(value || '').toLowerCase();
  if (text.includes('block') || text.includes('no_go')) return 'bad';
  if (text.includes('map') || text.includes('manual') || text.includes('quality') || text.includes('secondary')) return 'warn';
  if (text.includes('create') || text.includes('approval')) return 'good';
  return 'neutral';
}

function buildHtml(report) {
  const cards = report.decisionTable.map((row) => `
    <article class="card">
      <div class="card-head">
        <h3>${escapeHtml(row.eventName)}</h3>
        <span class="chip ${chipClass(row.recommendation)}">${escapeHtml(row.recommendation)}</span>
      </div>
      <dl>
        <dt>Action</dt><dd>${escapeHtml(row.proposedGoogleAdsActionName)}</dd>
        <dt>Existing</dt><dd>${escapeHtml(row.existingMatchingConversionAction.map((item) => item.name).join('; ') || 'none')}</dd>
        <dt>Risk</dt><dd>${escapeHtml(row.riskLevel)}</dd>
        <dt>Approved</dt><dd>${escapeHtml(row.ownerApprovedDecision?.decision || 'not_recorded')}</dd>
        <dt>Decision</dt><dd>${escapeHtml(row.ownerApprovedDecision?.ownerDecisionSummary || row.exactManualDecisionNeededFromOwner)}</dd>
      </dl>
    </article>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>CRBOX Google Ads Manual Mapping Decision Review</title>
  <style>
    :root { --ink:#17202a; --muted:#5f6b7a; --line:#d9e0ea; --bg:#f6f8fb; --panel:#fff; --good:#0f766e; --warn:#a16207; --bad:#b42318; --neutral:#475569; }
    body { margin:0; font-family: Inter, Arial, sans-serif; background:var(--bg); color:var(--ink); }
    header { padding:32px 40px; background:#101827; color:#fff; }
    header p { color:#d5dbe5; max-width:960px; }
    main { max-width:1180px; margin:0 auto; padding:28px 24px 48px; }
    section { margin-bottom:28px; }
    h1,h2,h3 { margin:0 0 10px; }
    .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(280px,1fr)); gap:16px; }
    .card,.note { background:var(--panel); border:1px solid var(--line); border-radius:8px; padding:16px; }
    .card-head { display:flex; justify-content:space-between; gap:12px; align-items:flex-start; }
    .chip { display:inline-block; border-radius:999px; padding:4px 8px; font-size:12px; font-weight:700; text-transform:uppercase; white-space:nowrap; }
    .good { background:#ccfbf1; color:var(--good); }
    .warn { background:#fef3c7; color:var(--warn); }
    .bad { background:#fee2e2; color:var(--bad); }
    .neutral { background:#e2e8f0; color:var(--neutral); }
    dl { display:grid; grid-template-columns:90px 1fr; gap:8px 12px; margin:12px 0 0; }
    dt { color:var(--muted); font-size:13px; }
    dd { margin:0; }
    ul { margin:8px 0 0; padding-left:20px; }
    footer { padding:24px 40px; border-top:1px solid var(--line); color:var(--muted); }
  </style>
</head>
<body>
  <header>
    <h1>CRBOX Google Ads Manual Mapping Decision Review</h1>
    <p>Phase 3G-Review human decision artifact. No Google Ads writes are performed. applyAllowed=false and executeNow=false.</p>
    <span class="chip ${chipClass(report.overallStatus)}">${escapeHtml(report.overallStatus)}</span>
  </header>
  <main>
    <section class="grid">
      <div class="card"><h2>Reuse / Map Approved</h2><p>${report.manualDecisionSummary.approvedReuseOrMapCount}</p></div>
      <div class="card"><h2>Secondary Creates Approved</h2><p>${report.manualDecisionSummary.approvedCreateSecondaryExcludedCount}</p></div>
      <div class="card"><h2>Blocked</h2><p>${report.manualDecisionSummary.approvedBlockedCount}</p></div>
    </section>
    <section>
      <h2>Manual Decision Table</h2>
      <div class="grid">${cards}</div>
    </section>
    <section>
      <h2>Required Mapping Decisions</h2>
      <div class="note"><ul>
        <li>${escapeHtml(report.specificMappingDecisions.quote_request_submit_success)}</li>
        <li>${escapeHtml(report.specificMappingDecisions.signup_success)}</li>
      </ul></div>
    </section>
    <section>
      <h2>Safety</h2>
      <div class="note"><ul>
        <li>No Google Ads writes.</li>
        <li>No conversions created/imported.</li>
        <li>No campaigns created.</li>
        <li>No GA4, GTM, Meta, or runtime changes.</li>
        <li>No secrets, tokens, PII, or raw click IDs printed.</li>
      </ul></div>
    </section>
  </main>
  <footer>Generated ${escapeHtml(report.generatedAt)}. ${escapeHtml(report.recommendedNextStep)}</footer>
</body>
</html>`;
}

function writeReport(root, report) {
  const paths = {
    jsonPath: path.join(root, 'docs/marketing-ops-google-ads-manual-mapping-decision.json'),
    markdownPath: path.join(root, 'docs/marketing-ops-google-ads-manual-mapping-decision.md'),
    htmlPath: path.join(root, 'docs/marketing-ops-google-ads-manual-mapping-decision.html')
  };
  writeJson(paths.jsonPath, report);
  writeText(paths.markdownPath, buildMarkdown(report));
  writeText(paths.htmlPath, buildHtml(report));
  return paths;
}

function runGoogleAdsManualMappingDecision(root) {
  const report = buildReport(root);
  const paths = writeReport(root, report);
  return { report, paths };
}

function statusLabel(value) {
  return String(value || 'not_available').replace(/_/g, ' ').toUpperCase();
}

function summaryLines(result) {
  const { report, paths } = result;
  return [
    `Google Ads manual mapping decision: ${statusLabel(report.overallStatus)}`,
    `- Apply allowed: ${report.applyAllowed}`,
    `- Execute now: ${report.executeNow}`,
    `- Approved reuse/map count: ${report.manualDecisionSummary.approvedReuseOrMapCount}`,
    `- Approved create-secondary count: ${report.manualDecisionSummary.approvedCreateSecondaryExcludedCount}`,
    `- Blocked count: ${report.manualDecisionSummary.approvedBlockedCount}`,
    `- Manual decisions still required: ${report.manualDecisionSummary.manualDecisionsStillRequired}`,
    `- Recommended next step: ${report.recommendedNextStep}`,
    '- Google Ads writes made: false',
    '- Google Ads conversion actions created: false',
    '- Google Ads conversions imported: false',
    '- Google Ads campaigns created: false',
    `- JSON: ${paths.jsonPath}`,
    `- Markdown: ${paths.markdownPath}`,
    `- HTML: ${paths.htmlPath}`
  ];
}

module.exports = {
  buildReport,
  runGoogleAdsManualMappingDecision,
  summaryLines
};
