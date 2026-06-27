'use strict';

const fs = require('fs');
const path = require('path');

const SOURCE_ARTIFACTS = Object.freeze([
  'docs/marketing-ops-google-ads-apply-payload-final-review.json',
  'docs/marketing-ops-google-ads-account-preflight.json',
  'docs/marketing-ops-google-ads-import-payload-review.json',
  'docs/marketing-ops-google-ads-import-planning.json',
  'docs/marketing-ops-paid-media-conversion-map.json'
]);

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

function approvalStatusFor(decision) {
  if (decision.eventName === 'phone_click') return 'blocked_until_call_tracking';
  if (decision.conflictStatus !== 'no_existing_match') return 'requires_mapping_review_approval';
  if (decision.group === 'secondary_observation') return 'requires_secondary_observation_approval';
  return 'requires_manual_approval';
}

function applyDispositionFor(decision) {
  if (decision.eventName === 'phone_click') return 'block';
  if (decision.conflictStatus !== 'no_existing_match') return 'map_existing_action_before_apply';
  if (decision.group === 'secondary_observation') return 'create_or_import_as_secondary_observation_after_approval';
  return 'create_or_import_after_approval';
}

function riskLevelFor(decision) {
  if (decision.eventName === 'phone_click') return 'high_if_unblocked_without_call_tracking';
  if (decision.conflictStatus !== 'no_existing_match') return 'medium_duplicate_risk_until_mapped';
  if (decision.group === 'secondary_observation') return 'medium_if_used_for_bidding';
  if (decision.eventName === 'signup_success') return 'medium_quality_dependent';
  return 'low_with_approval';
}

function finalGoNoGoFor(decision) {
  if (decision.eventName === 'phone_click') return 'no_go_blocked';
  if (decision.conflictStatus !== 'no_existing_match') return 'no_go_until_mapping_review_approved';
  return 'go_after_manual_approval_no_apply_now';
}

function buildApprovalRows(finalReview) {
  return (finalReview?.actionDecisions || []).map((decision) => ({
    eventName: decision.eventName,
    proposedActionName: decision.conversionActionName,
    eventSource: 'GA4',
    recommendation: decision.group,
    includeInConversionsRecommendation: decision.includeInConversionsRecommendation,
    existingConflictOrMappingRequirement: decision.conflictStatus,
    existingActionMatches: decision.existingActionMatches || [],
    futureApplyDisposition: applyDispositionFor(decision),
    manualApprovalStatusRequired: approvalStatusFor(decision),
    riskLevel: riskLevelFor(decision),
    finalGoNoGoStatus: finalGoNoGoFor(decision),
    applyAllowed: false,
    executeNow: false
  }));
}

function buildManualConfirmations(finalReview, approvalRows, accountPreflight) {
  const confirmations = [
    'Business owner must approve Phase 3G before any later controlled apply phase.',
    'GA4-Google Ads link status must be manually confirmed.',
    'Conversion goals state must be reviewed manually.',
    'Existing quote_request_submit_success action must be mapped/reused or explicitly approved before any creation/import.',
    'Existing signup_success action must be mapped/reused or explicitly approved before any creation/import.',
    'signup_success quality handling must be approved before inclusion in the conversions column.',
    'Secondary conversions must remain observation-only unless explicitly approved otherwise.',
    'phone_click must remain blocked until call tracking exists.',
    'No fake conversion values may be assigned.'
  ];
  if (accountPreflight?.autoTaggingStatus?.status === 'checked') {
    confirmations.push('Auto-tagging state has been checked and should be preserved.');
  }
  if (finalReview?.manualConfirmationsRequired?.length) {
    confirmations.push(...finalReview.manualConfirmationsRequired);
  }
  for (const row of approvalRows) {
    if (row.existingActionMatches.length) {
      confirmations.push(`${row.eventName} requires explicit mapping decision for existing action: ${row.existingActionMatches.map((item) => item.name).join(', ')}.`);
    }
  }
  return Array.from(new Set(confirmations));
}

function sourceStatus(finalReview, accountPreflight, payloadReview, planning, conversionMap) {
  return {
    phase3FApplyPayloadFinalReview: finalReview?.overallStatus || 'not_available',
    phase3FApplyAllowed: finalReview?.payloadScope?.applyAllowed ?? 'not_available',
    phase3FExecuteNow: finalReview?.payloadScope?.executeNow ?? 'not_available',
    phase3EAccountPreflight: accountPreflight?.overallStatus || 'not_available',
    phase3EImportReadiness: accountPreflight?.importReadinessClassification || 'not_available',
    phase3DPayloadReview: payloadReview?.overallStatus || 'not_available',
    phase3CGoogleAdsImportPlanning: planning?.overallStatus || 'not_available',
    phase3BConversionMap: conversionMap?.overallStatus || 'not_available'
  };
}

function buildReport(root) {
  const finalReview = readJson(root, 'docs/marketing-ops-google-ads-apply-payload-final-review.json');
  const accountPreflight = readJson(root, 'docs/marketing-ops-google-ads-account-preflight.json');
  const payloadReview = readJson(root, 'docs/marketing-ops-google-ads-import-payload-review.json');
  const planning = readJson(root, 'docs/marketing-ops-google-ads-import-planning.json');
  const conversionMap = readJson(root, 'docs/marketing-ops-paid-media-conversion-map.json');
  const availability = sourceArtifactAvailability(root);
  const missingRequired = availability.some((artifact) => !artifact.available);
  const rows = buildApprovalRows(finalReview);
  const mappingReviewCount = rows.filter((row) => row.futureApplyDisposition === 'map_existing_action_before_apply').length;
  const blockedCount = rows.filter((row) => row.futureApplyDisposition === 'block').length;
  const approvedForFutureApplyCount = rows.filter((row) =>
    row.futureApplyDisposition === 'create_or_import_after_approval'
    || row.futureApplyDisposition === 'create_or_import_as_secondary_observation_after_approval'
  ).length;
  const manualConfirmations = buildManualConfirmations(finalReview, rows, accountPreflight);
  const status = sourceStatus(finalReview, accountPreflight, payloadReview, planning, conversionMap);
  const sourceReady = status.phase3FApplyPayloadFinalReview === 'ready_for_apply_payload_final_review_with_mapping_required'
    && status.phase3FApplyAllowed === false
    && status.phase3FExecuteNow === false
    && status.phase3EAccountPreflight === 'read_only_preflight_pass_with_findings'
    && status.phase3EImportReadiness === 'manual_confirmation_required';
  const overallStatus = missingRequired || !sourceReady
    ? 'blocked_missing_or_unready_source_artifact'
    : 'approval_gate_ready_mapping_review_required';

  return {
    generatedAt: new Date().toISOString(),
    phase: '3G',
    mode: 'google_ads_controlled_import_apply_approval_only',
    sourceArtifacts: SOURCE_ARTIFACTS,
    sourceArtifactAvailability: availability,
    sourceStatus: status,
    overallStatus,
    applyAllowed: false,
    executeNow: false,
    accountContext: {
      descriptiveName: accountPreflight?.accountIdentity?.descriptiveName || 'not_available',
      existingConversionActionsCount: accountPreflight?.existingConversionActions?.count ?? 'not_available',
      duplicateRisk: finalReview?.summary?.duplicateConflictStatus || accountPreflight?.duplicateRiskReview?.result || 'not_available',
      ga4LinkStatus: accountPreflight?.ga4LinkStatus?.status || 'not_available',
      autoTaggingStatus: accountPreflight?.autoTaggingStatus?.status || 'not_available',
      importReadinessClassification: accountPreflight?.importReadinessClassification || 'not_available'
    },
    approvalGateSummary: {
      actionsApprovedForFutureApply: approvedForFutureApplyCount,
      actionsBlocked: blockedCount,
      actionsRequiringMappingReview: mappingReviewCount,
      duplicateConflictStatus: mappingReviewCount
        ? 'same_event_existing_actions_require_mapping_review'
        : 'no_existing_action_mapping_required',
      manualConfirmationsRequired: manualConfirmations.length
    },
    plannedConversionActionApprovals: rows,
    manualConfirmationsRequired: manualConfirmations,
    keyBlockingFindings: [
      'quote_request_submit_success has an existing same-event Google Ads/GA4 action and requires mapping review before any create/import.',
      'signup_success has an existing same-event Google Ads/GA4 action and requires mapping review before any create/import.',
      'phone_click remains blocked until call tracking exists.',
      'GA4 link status remains requires_manual_confirmation.'
    ],
    finalApprovalBoundary: {
      applyAllowed: false,
      executeNow: false,
      approvalOnly: true,
      futureApplyRequiresSeparateExplicitApproval: true
    },
    recommendedNextPhase: 'Phase 3H - Google Ads Controlled Import Apply Execution',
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
  const rows = report.plannedConversionActionApprovals.map((item) => [
    item.eventName,
    item.proposedActionName,
    item.recommendation,
    item.includeInConversionsRecommendation,
    item.futureApplyDisposition,
    item.manualApprovalStatusRequired,
    item.riskLevel,
    item.finalGoNoGoStatus
  ]);
  return [
    '# CRBOX Google Ads Controlled Import Apply Approval',
    '',
    '## Executive summary',
    '',
    `- Phase: ${report.phase}`,
    `- Mode: ${report.mode}`,
    `- Generated: ${report.generatedAt}`,
    `- Overall status: ${report.overallStatus}`,
    `- applyAllowed: ${report.applyAllowed}`,
    `- executeNow: ${report.executeNow}`,
    `- Actions approved for future apply: ${report.approvalGateSummary.actionsApprovedForFutureApply}`,
    `- Actions blocked: ${report.approvalGateSummary.actionsBlocked}`,
    `- Actions requiring mapping review: ${report.approvalGateSummary.actionsRequiringMappingReview}`,
    '',
    'This phase is approval-only. It does not modify Google Ads, import conversions, create conversion actions, create campaigns, or modify GA4/GTM/Meta/runtime files.',
    '',
    '## Planned conversion action approval table',
    '',
    markdownTable(
      ['Event', 'Proposed action', 'Recommendation', 'Conversions column', 'Disposition', 'Approval status', 'Risk', 'Go/no-go'],
      rows
    ),
    '',
    '## Key blocking findings',
    '',
    ...report.keyBlockingFindings.map((item) => `- ${item}`),
    '',
    '## Manual confirmations required',
    '',
    ...report.manualConfirmationsRequired.map((item) => `- ${item}`),
    '',
    '## Recommended next phase',
    '',
    report.recommendedNextPhase,
    '',
    '## Safety confirmations',
    '',
    '- GA4 writes made: false',
    '- GTM writes made: false',
    '- GTM published: false',
    '- Google Ads writes made: false',
    '- Google Ads conversion actions created: false',
    '- Google Ads conversions imported: false',
    '- Google Ads campaigns created: false',
    '- Meta touched: false',
    '- Runtime files touched: false',
    '- Secrets/tokens/PII/raw click IDs printed: false',
    '- applyAllowed: false',
    '- executeNow: false'
  ].join('\n');
}

function chipClass(value) {
  const text = String(value || '').toLowerCase();
  if (text.includes('blocked') || text.includes('no_go') || text === 'block') return 'bad';
  if (text.includes('mapping') || text.includes('manual') || text.includes('required') || text.includes('secondary')) return 'warn';
  if (text.includes('approval_gate_ready') || text.includes('go_after')) return 'good';
  return 'neutral';
}

function buildHtml(report) {
  const cards = report.plannedConversionActionApprovals.map((item) => `
    <article class="card">
      <div class="card-head">
        <h3>${escapeHtml(item.eventName)}</h3>
        <span class="chip ${chipClass(item.finalGoNoGoStatus)}">${escapeHtml(item.finalGoNoGoStatus)}</span>
      </div>
      <dl>
        <dt>Action</dt><dd>${escapeHtml(item.proposedActionName)}</dd>
        <dt>Disposition</dt><dd>${escapeHtml(item.futureApplyDisposition)}</dd>
        <dt>Mapping</dt><dd>${escapeHtml(item.existingConflictOrMappingRequirement)}</dd>
        <dt>Risk</dt><dd>${escapeHtml(item.riskLevel)}</dd>
      </dl>
    </article>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>CRBOX Google Ads Controlled Import Apply Approval</title>
  <style>
    :root { --ink:#17202a; --muted:#5f6b7a; --line:#d9e0ea; --bg:#f6f8fb; --panel:#fff; --good:#0f766e; --warn:#a16207; --bad:#b42318; --neutral:#475569; }
    body { margin:0; font-family: Inter, Arial, sans-serif; background:var(--bg); color:var(--ink); }
    header { padding:32px 40px; background:#101827; color:#fff; }
    header p { max-width:960px; color:#d5dbe5; }
    main { max-width:1180px; margin:0 auto; padding:28px 24px 48px; }
    section { margin-bottom:28px; }
    h1,h2,h3 { margin:0 0 10px; }
    .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(260px,1fr)); gap:16px; }
    .card,.note { background:var(--panel); border:1px solid var(--line); border-radius:8px; padding:16px; }
    .card-head { display:flex; justify-content:space-between; gap:12px; align-items:flex-start; }
    .chip { display:inline-block; border-radius:999px; padding:4px 8px; font-size:12px; font-weight:700; text-transform:uppercase; white-space:nowrap; }
    .good { background:#ccfbf1; color:var(--good); }
    .warn { background:#fef3c7; color:var(--warn); }
    .bad { background:#fee2e2; color:var(--bad); }
    .neutral { background:#e2e8f0; color:var(--neutral); }
    dl { display:grid; grid-template-columns:110px 1fr; gap:8px 12px; margin:12px 0 0; }
    dt { color:var(--muted); font-size:13px; }
    dd { margin:0; }
    ul { margin:8px 0 0; padding-left:20px; }
    footer { padding:24px 40px; border-top:1px solid var(--line); color:var(--muted); }
  </style>
</head>
<body>
  <header>
    <h1>CRBOX Google Ads Controlled Import Apply Approval</h1>
    <p>Phase 3G approval-only gate. No Google Ads writes are performed. applyAllowed=false and executeNow=false.</p>
    <span class="chip ${chipClass(report.overallStatus)}">${escapeHtml(report.overallStatus)}</span>
  </header>
  <main>
    <section class="grid">
      <div class="card"><h2>Approved for Future Apply</h2><p>${report.approvalGateSummary.actionsApprovedForFutureApply}</p></div>
      <div class="card"><h2>Mapping Review</h2><p>${report.approvalGateSummary.actionsRequiringMappingReview}</p></div>
      <div class="card"><h2>Blocked</h2><p>${report.approvalGateSummary.actionsBlocked}</p></div>
    </section>
    <section>
      <h2>Approval Decisions</h2>
      <div class="grid">${cards}</div>
    </section>
    <section>
      <h2>Manual Confirmations</h2>
      <div class="note"><ul>${report.manualConfirmationsRequired.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></div>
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
  <footer>Generated ${escapeHtml(report.generatedAt)}. Recommended next phase: ${escapeHtml(report.recommendedNextPhase)}.</footer>
</body>
</html>`;
}

function writeReport(root, report) {
  const paths = {
    jsonPath: path.join(root, 'docs/marketing-ops-google-ads-controlled-import-approval.json'),
    markdownPath: path.join(root, 'docs/marketing-ops-google-ads-controlled-import-approval.md'),
    htmlPath: path.join(root, 'docs/marketing-ops-google-ads-controlled-import-approval.html')
  };
  writeJson(paths.jsonPath, report);
  writeText(paths.markdownPath, buildMarkdown(report));
  writeText(paths.htmlPath, buildHtml(report));
  return paths;
}

function runGoogleAdsControlledImportApproval(root) {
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
    `Google Ads controlled import approval: ${statusLabel(report.overallStatus)}`,
    `- Apply allowed: ${report.applyAllowed}`,
    `- Execute now: ${report.executeNow}`,
    `- Actions approved for future apply: ${report.approvalGateSummary.actionsApprovedForFutureApply}`,
    `- Actions blocked: ${report.approvalGateSummary.actionsBlocked}`,
    `- Actions requiring mapping review: ${report.approvalGateSummary.actionsRequiringMappingReview}`,
    `- Manual confirmations required: ${report.approvalGateSummary.manualConfirmationsRequired}`,
    `- Duplicate/conflict status: ${statusLabel(report.approvalGateSummary.duplicateConflictStatus)}`,
    `- Recommended next phase: ${report.recommendedNextPhase}`,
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
  runGoogleAdsControlledImportApproval,
  summaryLines
};
