'use strict';

const fs = require('fs');
const path = require('path');

const SOURCE_ARTIFACTS = Object.freeze([
  'docs/marketing-ops-paid-media-conversion-map.json',
  'docs/marketing-ops-google-ads-import-planning.json',
  'docs/marketing-ops-google-ads-import-payload-review.json',
  'docs/marketing-ops-google-ads-account-preflight.json',
  'docs/marketing-ops-ga4-monitoring-readiness.json',
  'docs/marketing-ops-ga4-event-processing-validation.json',
  'docs/marketing-ops-ga4-monitoring-dashboard.json',
  'docs/marketing-ops-gtm-publish-result.json',
  'docs/marketing-ops-gtm-post-publish-smoke-test.json'
]);

const REQUIRED_JSON_ARTIFACTS = SOURCE_ARTIFACTS;

const PLANNED_ACTIONS = Object.freeze([
  {
    eventName: 'quote_request_submit_success',
    conversionActionName: 'CRBOX - Quote Request Submitted',
    group: 'primary',
    eligibleForFutureApply: true,
    categoryRecommendation: 'REQUEST_QUOTE',
    includeInConversionsRecommendation: true,
    biddingUse: 'primary_bidding',
    conversionValueRecommendation: 'no_fake_value_initially',
    countingRecommendation: 'ONE_PER_CLICK preferred for lead form submissions; review against existing GA4 imported action settings before apply.',
    attributionRecommendation: 'Use Google Ads data-driven attribution if available; document any inherited GA4 import behavior.',
    ownerRequirements: ['Confirm this is the canonical quote lead action.', 'Map existing same-event GA4 import instead of creating a duplicate if appropriate.']
  },
  {
    eventName: 'signup_success',
    conversionActionName: 'CRBOX - Signup Completed',
    group: 'primary_quality_dependent',
    eligibleForFutureApply: true,
    categoryRecommendation: 'SIGNUP',
    includeInConversionsRecommendation: 'quality_dependent',
    biddingUse: 'secondary_observation_until_quality_confirmed',
    conversionValueRecommendation: 'no_fake_value_initially',
    countingRecommendation: 'ONE_PER_CLICK preferred if used for acquisition optimization; confirm quality before primary bidding.',
    attributionRecommendation: 'Use Google Ads data-driven attribution if available; keep quality caveat attached.',
    ownerRequirements: ['Decide whether signup is primary immediately, secondary observation first, or excluded until quality validation.']
  },
  {
    eventName: 'contact_form_submit_success',
    conversionActionName: 'CRBOX - Contact Form Submitted',
    group: 'secondary_observation',
    eligibleForFutureApply: true,
    categoryRecommendation: 'CONTACT',
    includeInConversionsRecommendation: false,
    biddingUse: 'secondary_observation',
    conversionValueRecommendation: 'no_fake_value_initially',
    countingRecommendation: 'ONE_PER_CLICK preferred for contact form submissions.',
    attributionRecommendation: 'Use reporting attribution only until commercial intent is confirmed.',
    ownerRequirements: ['Confirm contact form submissions are commercial before any bidding use.']
  },
  {
    eventName: 'calculator_result',
    conversionActionName: 'CRBOX - Calculator Result Generated',
    group: 'secondary_observation',
    eligibleForFutureApply: true,
    categoryRecommendation: 'DEFAULT',
    includeInConversionsRecommendation: false,
    biddingUse: 'remarketing_signal_or_secondary_observation',
    conversionValueRecommendation: 'no_fake_value_initially',
    countingRecommendation: 'MANY_PER_CLICK acceptable for engagement analysis; do not use for primary bidding initially.',
    attributionRecommendation: 'Use as diagnostic/remarketing signal only.',
    ownerRequirements: ['Confirm it remains secondary because it is not a confirmed lead.']
  },
  {
    eventName: 'whatsapp_click',
    conversionActionName: 'CRBOX - WhatsApp Click',
    group: 'secondary_observation',
    eligibleForFutureApply: true,
    categoryRecommendation: 'CONTACT',
    includeInConversionsRecommendation: false,
    biddingUse: 'secondary_observation',
    conversionValueRecommendation: 'no_fake_value_initially',
    countingRecommendation: 'ONE_PER_CLICK preferred; click does not confirm conversation.',
    attributionRecommendation: 'Use as secondary contact-intent signal.',
    ownerRequirements: ['Confirm no duplicate WhatsApp tracking source exists before apply.']
  },
  {
    eventName: 'email_click',
    conversionActionName: 'CRBOX - Email Click',
    group: 'secondary_observation',
    eligibleForFutureApply: true,
    categoryRecommendation: 'CONTACT',
    includeInConversionsRecommendation: false,
    biddingUse: 'secondary_observation',
    conversionValueRecommendation: 'no_fake_value_initially',
    countingRecommendation: 'ONE_PER_CLICK preferred; click does not confirm email sent.',
    attributionRecommendation: 'Use as secondary contact-intent signal.',
    ownerRequirements: ['Confirm email click remains observation-only.']
  },
  {
    eventName: 'phone_click',
    conversionActionName: 'CRBOX - Phone Click',
    group: 'blocked',
    eligibleForFutureApply: false,
    categoryRecommendation: 'PHONE_CALL_LEAD',
    includeInConversionsRecommendation: false,
    biddingUse: 'blocked_until_call_tracking',
    conversionValueRecommendation: 'no_fake_value_initially',
    countingRecommendation: 'Do not import until call tracking verifies completed and qualified calls.',
    attributionRecommendation: 'Not applicable until call tracking exists.',
    ownerRequirements: ['Keep blocked until call tracking exists.']
  }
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
    requiredForStatus: REQUIRED_JSON_ARTIFACTS.includes(relativePath)
  }));
}

function sourceStatus({ conversionMap, planning, payloadReview, accountPreflight, readiness, processing, dashboard, publish, smoke }) {
  return {
    phase3A1Readiness: readiness?.readinessStatus || 'not_available',
    phase3A2Validation: processing?.validationStatus || 'not_available',
    phase3A3Dashboard: dashboard?.overallStatus || 'not_available',
    phase3BConversionMap: conversionMap?.overallStatus || 'not_available',
    phase3CGoogleAdsImportPlanning: planning?.overallStatus || 'not_available',
    phase3DPayloadReview: payloadReview?.overallStatus || 'not_available',
    phase3DApplyAllowed: payloadReview?.payloadScope?.applyAllowed ?? 'not_available',
    phase3DExecuteNow: payloadReview?.futureApplyPayload?.executeNow ?? 'not_available',
    phase3EAccountPreflight: accountPreflight?.overallStatus || 'not_available',
    phase3EImportReadiness: accountPreflight?.importReadinessClassification || 'not_available',
    gtmPublishedVersion: publish?.publishedVersion?.versionId || 'not_available',
    postPublishSmokeTest: smoke?.finalStatus || smoke?.status || 'not_available'
  };
}

function sourceStatusReady(status) {
  return status.phase3A1Readiness === 'pass'
    && status.phase3A2Validation === 'pass_with_limitations'
    && status.phase3A3Dashboard === 'ready_with_limitations'
    && status.phase3BConversionMap === 'ready_for_import_planning_with_limitations'
    && status.phase3CGoogleAdsImportPlanning === 'ready_for_google_ads_import_planning_with_limitations'
    && status.phase3DPayloadReview === 'ready_for_payload_review_with_manual_prerequisites'
    && status.phase3DApplyAllowed === false
    && status.phase3DExecuteNow === false
    && status.phase3EAccountPreflight === 'read_only_preflight_pass_with_findings'
    && status.phase3EImportReadiness === 'manual_confirmation_required'
    && status.gtmPublishedVersion === '4'
    && status.postPublishSmokeTest === 'pass';
}

function lower(value) {
  return String(value || '').toLowerCase();
}

function existingActionMatches(existingActions, planned) {
  const plannedName = lower(planned.conversionActionName);
  const eventName = lower(planned.eventName);
  return existingActions.filter((action) => {
    const name = lower(action.name);
    return name === plannedName || name.includes(eventName);
  });
}

function duplicateClassification(matches, planned) {
  if (!matches.length) return 'no_existing_match';
  if (matches.some((action) => lower(action.name) === lower(planned.conversionActionName))) {
    return 'exact_planned_name_match_requires_mapping';
  }
  if (matches.some((action) => lower(action.name).includes(lower(planned.eventName)))) {
    return 'same_event_existing_action_requires_mapping';
  }
  return 'possible_duplicate_requires_review';
}

function actionDecision(planned, existingActions) {
  const matches = existingActionMatches(existingActions, planned);
  const duplicateStatus = duplicateClassification(matches, planned);
  const isBlocked = !planned.eligibleForFutureApply;
  const requiresManualMapping = duplicateStatus !== 'no_existing_match';
  const manualConfirmations = [
    ...planned.ownerRequirements,
    'Confirm GA4-Google Ads link state.',
    'Confirm no fake values will be assigned.',
    'Confirm no campaigns will be created during import apply.'
  ];
  if (requiresManualMapping) {
    manualConfirmations.push('Review existing same-event Google Ads conversion action and map it instead of creating a duplicate if it is canonical.');
  }
  if (planned.eventName === 'signup_success') {
    manualConfirmations.push('Approve signup quality handling before including in the conversions column.');
  }

  return {
    eventName: planned.eventName,
    conversionActionName: planned.conversionActionName,
    group: planned.group,
    eligibleForFutureApply: planned.eligibleForFutureApply,
    finalGoNoGo: isBlocked
      ? 'no_go_blocked'
      : requiresManualMapping
        ? 'go_for_human_mapping_review_no_apply'
        : 'go_for_final_review_no_apply',
    conflictStatus: duplicateStatus,
    existingActionMatches: matches.map((action) => ({
      id: action.id,
      name: action.name,
      status: action.status,
      type: action.type,
      category: action.category,
      includeInConversionsMetric: action.includeInConversionsMetric,
      primaryForGoal: action.primaryForGoal,
      ownerCustomer: action.ownerCustomer
    })),
    includeInConversionsRecommendation: planned.includeInConversionsRecommendation,
    conversionValueRecommendation: planned.conversionValueRecommendation,
    categoryRecommendation: planned.categoryRecommendation,
    attributionRecommendation: planned.attributionRecommendation,
    countingRecommendation: planned.countingRecommendation,
    biddingUse: planned.biddingUse,
    ownerManualConfirmationRequirements: manualConfirmations,
    applyAllowed: false,
    executeNow: false
  };
}

function buildManualConfirmations(decisions, accountPreflight) {
  const confirmations = [
    'Approve Google Ads account ID and MCC/login account.',
    'Confirm GA4-Google Ads link status manually.',
    'Review conversion goals state manually.',
    'Confirm include-in-conversions-column settings before any apply.',
    'Confirm no fake conversion values.',
    'Confirm no campaigns, audiences, or remarketing lists are created in the future import apply phase.'
  ];
  if (accountPreflight?.ga4LinkStatus?.status === 'requires_manual_confirmation') {
    confirmations.push('GA4 link status remains requires_manual_confirmation.');
  }
  for (const decision of decisions) {
    if (decision.conflictStatus !== 'no_existing_match') {
      confirmations.push(`Map or explicitly approve handling for existing action match on ${decision.eventName}.`);
    }
  }
  return Array.from(new Set(confirmations));
}

function buildReport(root) {
  const conversionMap = readJson(root, 'docs/marketing-ops-paid-media-conversion-map.json');
  const planning = readJson(root, 'docs/marketing-ops-google-ads-import-planning.json');
  const payloadReview = readJson(root, 'docs/marketing-ops-google-ads-import-payload-review.json');
  const accountPreflight = readJson(root, 'docs/marketing-ops-google-ads-account-preflight.json');
  const readiness = readJson(root, 'docs/marketing-ops-ga4-monitoring-readiness.json');
  const processing = readJson(root, 'docs/marketing-ops-ga4-event-processing-validation.json');
  const dashboard = readJson(root, 'docs/marketing-ops-ga4-monitoring-dashboard.json');
  const publish = readJson(root, 'docs/marketing-ops-gtm-publish-result.json');
  const smoke = readJson(root, 'docs/marketing-ops-gtm-post-publish-smoke-test.json');
  const availability = sourceArtifactAvailability(root);
  const missingRequired = availability.some((artifact) => artifact.requiredForStatus && !artifact.available);
  const status = sourceStatus({ conversionMap, planning, payloadReview, accountPreflight, readiness, processing, dashboard, publish, smoke });
  const existingActions = accountPreflight?.existingConversionActions?.actions || [];
  const decisions = PLANNED_ACTIONS.map((planned) => actionDecision(planned, existingActions));
  const eligibleActions = decisions.filter((decision) => decision.eligibleForFutureApply);
  const blockedManualActions = decisions.filter((decision) =>
    decision.finalGoNoGo === 'no_go_blocked' || decision.conflictStatus !== 'no_existing_match'
  );
  const conflictStatuses = decisions.map((decision) => decision.conflictStatus);
  const hasDuplicateConflict = conflictStatuses.some((value) =>
    value === 'exact_planned_name_match_requires_mapping' || value === 'same_event_existing_action_requires_mapping'
  );
  const sourceReady = sourceStatusReady(status);
  const manualConfirmations = buildManualConfirmations(decisions, accountPreflight);
  const overallStatus = missingRequired || !sourceReady
    ? 'blocked_missing_source_artifact'
    : hasDuplicateConflict
      ? 'ready_for_apply_payload_final_review_with_mapping_required'
      : 'ready_for_apply_payload_final_review';

  return {
    generatedAt: new Date().toISOString(),
    phase: '3F',
    mode: 'google_ads_apply_payload_final_review_only',
    sourceArtifacts: SOURCE_ARTIFACTS,
    sourceArtifactAvailability: availability,
    overallStatus,
    sourceStatus: status,
    accountContext: {
      descriptiveName: accountPreflight?.accountIdentity?.descriptiveName || 'not_available',
      accountIdentityStatus: accountPreflight?.accountIdentity?.status || 'not_available',
      apiReadAccess: accountPreflight?.permissionAccessStatus?.sanitizedMessage || 'not_available',
      existingConversionActionsCount: existingActions.length,
      phase3EDuplicateRisk: accountPreflight?.duplicateRiskReview?.result || 'not_available',
      ga4LinkStatus: accountPreflight?.ga4LinkStatus?.status || 'not_available',
      autoTaggingStatus: accountPreflight?.autoTaggingStatus?.status || 'not_available',
      importReadinessClassification: accountPreflight?.importReadinessClassification || 'not_available'
    },
    payloadScope: {
      mode: 'final_review_only_no_apply',
      applyAllowed: false,
      executeNow: false,
      requiresExplicitApprovalBeforeApply: true,
      requiresGA4GoogleAdsLinkConfirmation: true,
      requiresConversionGoalReview: true,
      requiresExistingActionMappingReview: hasDuplicateConflict,
      requiresNoFakeValuesConfirmation: true
    },
    actionDecisions: decisions,
    summary: {
      eligibleActionsCount: eligibleActions.length,
      blockedOrManualActionsCount: blockedManualActions.length,
      duplicateConflictStatus: hasDuplicateConflict
        ? 'same_event_existing_actions_require_mapping_review'
        : 'no_conflicts_detected',
      existingConversionActionsCount: existingActions.length,
      applyAllowed: false,
      executeNow: false
    },
    manualConfirmationsRequired: manualConfirmations,
    finalGoNoGoClassification: {
      execution: 'no_go_review_only',
      rationale: 'Phase 3F is final review only. Existing same-event actions and GA4 link state require human confirmation before any future apply.',
      canProceedToApplyAfterApproval: false
    },
    recommendedNextPhase: 'Phase 3G - Google Ads Controlled Import Apply Approval',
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
  const rows = report.actionDecisions.map((decision) => [
    decision.eventName,
    decision.group,
    decision.finalGoNoGo,
    decision.conflictStatus,
    decision.includeInConversionsRecommendation,
    decision.categoryRecommendation,
    decision.conversionValueRecommendation
  ]);

  return [
    '# CRBOX Google Ads Apply Payload Final Review',
    '',
    '## Executive summary',
    '',
    `- Phase: ${report.phase}`,
    `- Mode: ${report.mode}`,
    `- Generated: ${report.generatedAt}`,
    `- Overall status: ${report.overallStatus}`,
    `- Apply allowed: ${report.payloadScope.applyAllowed}`,
    `- Execute now: ${report.payloadScope.executeNow}`,
    `- Account: ${report.accountContext.descriptiveName}`,
    `- Existing conversion actions: ${report.accountContext.existingConversionActionsCount}`,
    `- Duplicate/conflict status: ${report.summary.duplicateConflictStatus}`,
    '',
    'This artifact is review-only. It does not modify Google Ads, import conversions, create conversion actions, create campaigns, or modify GA4/GTM/Meta/runtime files.',
    '',
    '## Final action decisions',
    '',
    markdownTable(
      ['Event', 'Group', 'Go/no-go', 'Conflict status', 'Conversions column', 'Category', 'Value strategy'],
      rows
    ),
    '',
    '## Manual confirmations required',
    '',
    ...report.manualConfirmationsRequired.map((item) => `- ${item}`),
    '',
    '## Existing action handling',
    '',
    ...report.actionDecisions
      .filter((decision) => decision.existingActionMatches.length)
      .map((decision) => `- ${decision.eventName}: existing match found (${decision.existingActionMatches.map((item) => item.name).join(', ')}). Map/review before any apply.`),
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
  if (text.includes('blocked') || text.includes('no_go')) return 'bad';
  if (text.includes('manual') || text.includes('mapping') || text.includes('required') || text.includes('quality')) return 'warn';
  if (text.includes('ready') || text.includes('go_for') || text === 'true') return 'good';
  return 'neutral';
}

function buildHtml(report) {
  const cards = report.actionDecisions.map((decision) => `
    <article class="card">
      <div class="card-head">
        <h3>${escapeHtml(decision.eventName)}</h3>
        <span class="chip ${chipClass(decision.finalGoNoGo)}">${escapeHtml(decision.finalGoNoGo)}</span>
      </div>
      <dl>
        <dt>Conversion action</dt><dd>${escapeHtml(decision.conversionActionName)}</dd>
        <dt>Conflict</dt><dd>${escapeHtml(decision.conflictStatus)}</dd>
        <dt>Conversions column</dt><dd>${escapeHtml(decision.includeInConversionsRecommendation)}</dd>
        <dt>Category</dt><dd>${escapeHtml(decision.categoryRecommendation)}</dd>
        <dt>Value</dt><dd>${escapeHtml(decision.conversionValueRecommendation)}</dd>
      </dl>
    </article>`).join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>CRBOX Google Ads Apply Payload Final Review</title>
  <style>
    :root { color-scheme: light; --ink:#1f2933; --muted:#5b6675; --line:#d8dee8; --bg:#f7f8fa; --panel:#fff; --good:#0f766e; --warn:#a16207; --bad:#b42318; --neutral:#475569; }
    body { margin:0; font-family: Inter, Arial, sans-serif; background:var(--bg); color:var(--ink); }
    header { padding:32px 40px; background:#111827; color:#fff; }
    header p { color:#d1d5db; max-width:980px; }
    main { max-width:1180px; margin:0 auto; padding:28px 24px 48px; }
    section { margin:0 0 28px; }
    h1,h2,h3 { margin:0 0 10px; }
    .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(260px,1fr)); gap:16px; }
    .card,.note { background:var(--panel); border:1px solid var(--line); border-radius:8px; padding:16px; }
    .card-head { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; }
    .chip { display:inline-block; border-radius:999px; padding:4px 8px; font-size:12px; font-weight:700; text-transform:uppercase; white-space:nowrap; }
    .good { background:#ccfbf1; color:var(--good); }
    .warn { background:#fef3c7; color:var(--warn); }
    .bad { background:#fee2e2; color:var(--bad); }
    .neutral { background:#e2e8f0; color:var(--neutral); }
    dl { display:grid; grid-template-columns:130px 1fr; gap:8px 12px; margin:12px 0 0; }
    dt { color:var(--muted); font-size:13px; }
    dd { margin:0; }
    ul { margin:8px 0 0; padding-left:20px; }
    footer { padding:24px 40px; color:var(--muted); border-top:1px solid var(--line); }
  </style>
</head>
<body>
  <header>
    <h1>CRBOX Google Ads Apply Payload Final Review</h1>
    <p>Phase 3F review-only artifact. No Google Ads changes are made. applyAllowed=false and executeNow=false.</p>
    <span class="chip ${chipClass(report.overallStatus)}">${escapeHtml(report.overallStatus)}</span>
  </header>
  <main>
    <section class="grid">
      <div class="card"><h2>Account</h2><p>${escapeHtml(report.accountContext.descriptiveName)}</p><p>${escapeHtml(report.accountContext.accountIdentityStatus)}</p></div>
      <div class="card"><h2>Existing Actions</h2><p>${report.accountContext.existingConversionActionsCount}</p><p>${escapeHtml(report.accountContext.phase3EDuplicateRisk)}</p></div>
      <div class="card"><h2>Execution</h2><p>applyAllowed: false</p><p>executeNow: false</p></div>
    </section>
    <section>
      <h2>Action Decisions</h2>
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
        <li>No conversion actions created or imported.</li>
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
    jsonPath: path.join(root, 'docs/marketing-ops-google-ads-apply-payload-final-review.json'),
    markdownPath: path.join(root, 'docs/marketing-ops-google-ads-apply-payload-final-review.md'),
    htmlPath: path.join(root, 'docs/marketing-ops-google-ads-apply-payload-final-review.html')
  };
  writeJson(paths.jsonPath, report);
  writeText(paths.markdownPath, buildMarkdown(report));
  writeText(paths.htmlPath, buildHtml(report));
  return paths;
}

function runGoogleAdsApplyPayloadFinalReview(root) {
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
    `Google Ads apply payload final review: ${statusLabel(report.overallStatus)}`,
    `- Apply allowed: ${report.payloadScope.applyAllowed}`,
    `- Execute now: ${report.payloadScope.executeNow}`,
    `- Eligible actions: ${report.summary.eligibleActionsCount}`,
    `- Blocked/manual actions: ${report.summary.blockedOrManualActionsCount}`,
    `- Duplicate/conflict status: ${statusLabel(report.summary.duplicateConflictStatus)}`,
    `- Manual confirmations required: ${report.manualConfirmationsRequired.length}`,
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
  runGoogleAdsApplyPayloadFinalReview,
  summaryLines
};
