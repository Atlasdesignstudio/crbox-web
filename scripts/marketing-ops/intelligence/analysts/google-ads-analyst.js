'use strict';

const { createFinding } = require('../schema');

function analyzeGoogleAds(source) {
  const findings = [];
  if (!source?.available) {
    return [createFinding({
      sourceSystems: ['google_ads'],
      category: 'data_quality',
      severity: 'high',
      confidence: 'high',
      title: 'Google Ads source artifact is unavailable',
      evidence: { artifacts: source?.artifacts || [] },
      recommendation: 'Run the Google Ads source analysis before relying on paid-media intelligence.',
      ownerSuggestion: 'Marketing Ops',
      relatedKpis: ['signup_success', 'completed_quotation']
    })];
  }

  if (source.permissionAccessStatus?.sanitizedMessage !== 'read_only_access_succeeded') {
    findings.push(createFinding({
      sourceSystems: ['google_ads'],
      category: 'data_quality',
      severity: 'high',
      confidence: 'high',
      title: 'Google Ads read-only access is not confirmed in the current artifact',
      evidence: source.permissionAccessStatus,
      recommendation: 'Refresh Google Ads account preflight before generating paid-media intelligence.',
      ownerSuggestion: 'Marketing Ops',
      relatedKpis: ['signup_success', 'completed_quotation']
    }));
  }

  if (source.ga4LinkStatus?.status === 'requires_manual_confirmation') {
    findings.push(createFinding({
      sourceSystems: ['google_ads'],
      category: 'tracking_quality',
      severity: 'medium',
      confidence: 'high',
      title: 'Google Ads to GA4 link status still requires explicit confirmation in artifacts',
      evidence: source.ga4LinkStatus,
      likelyExplanation: 'Current artifact-backed intelligence sees conversion actions but does not independently prove account-link health.',
      recommendation: 'Keep link status in the data-quality warning layer until a daily Ads source can verify it directly.',
      ownerSuggestion: 'Marketing Ops',
      relatedKpis: ['signup_success', 'quote_request_submit_success']
    }));
  }

  for (const opportunity of source.opportunities || []) {
    findings.push(createFinding({
      sourceSystems: ['google_ads'],
      category: 'paid_media',
      severity: opportunity.severity || 'medium',
      confidence: 'medium',
      title: `Google Ads opportunity: ${opportunity.type}`,
      metricsUsed: ['cost', 'clicks', 'conversions', 'impressions'],
      dimensions: ['campaign', 'search_term', 'keyword'],
      dateRanges: [source.reporting_period],
      evidence: opportunity.evidence || {},
      likelyExplanation: 'The daily read-only performance report detected a paid-media efficiency or traffic-quality signal.',
      recommendation: opportunity.recommendation || 'Review before making campaign changes.',
      ownerSuggestion: 'Paid Media',
      relatedKpis: ['signup_success', 'completed_quotation']
    }));
  }

  if (source.importReadinessClassification === 'daily_performance_report') {
    if (!findings.length) {
      findings.push(createFinding({
        sourceSystems: ['google_ads'],
        category: 'paid_media',
        severity: 'positive',
        confidence: 'medium',
        title: 'Google Ads daily performance report is available for intelligence processing',
        evidence: {
          account: source.accountIdentity?.descriptiveName || 'not_available',
          spend: source.metrics?.summary?.cost ?? 'not_available',
          clicks: source.metrics?.summary?.clicks ?? 'not_available',
          conversions: source.metrics?.summary?.conversions ?? 'not_available'
        },
        recommendation: 'Use this source as one input to daily intelligence; recommendations remain review-only.',
        ownerSuggestion: 'Marketing Ops',
        relatedKpis: ['signup_success', 'completed_quotation']
      }));
    }
    return findings;
  }

  const quoteAction = source.existingConversionActions.find((action) =>
    String(action.name || '').includes('quote_request_submit_success')
  );
  const signupAction = source.existingConversionActions.find((action) =>
    String(action.name || '').includes('signup_success')
  );

  if (!quoteAction) {
    findings.push(createFinding({
      sourceSystems: ['google_ads'],
      category: 'conversion_health',
      severity: 'high',
      confidence: 'medium',
      title: 'Google Ads artifact does not show a quote_request_submit_success conversion action',
      evidence: { conversionActionCount: source.conversionActionCount },
      recommendation: 'Do not evaluate paid conversion performance until the quote conversion action inventory is refreshed.',
      ownerSuggestion: 'Paid Media',
      relatedKpis: ['completed_quotation', 'quote_request_submit_success']
    }));
  }

  if (signupAction && signupAction.includeInConversionsMetric !== false) {
    findings.push(createFinding({
      sourceSystems: ['google_ads'],
      category: 'conversion_health',
      severity: 'medium',
      confidence: 'medium',
      title: 'signup_success may need quality-dependent handling in Google Ads',
      evidence: {
        actionName: signupAction.name,
        includeInConversionsMetric: signupAction.includeInConversionsMetric,
        primaryForGoal: signupAction.primaryForGoal
      },
      likelyExplanation: 'Signup is a primary business KPI, but prior planning requires quality validation before aggressive bidding.',
      recommendation: 'Keep signup in reporting and quality review; do not optimize toward it aggressively until activation quality is proven.',
      ownerSuggestion: 'Growth',
      relatedKpis: ['signup_success']
    }));
  }

  if (source.autoTaggingStatus?.status !== 'checked') {
    findings.push(createFinding({
      sourceSystems: ['google_ads'],
      category: 'tracking_quality',
      severity: 'medium',
      confidence: 'medium',
      title: 'Google Ads auto-tagging is not checked in the current artifact',
      evidence: source.autoTaggingStatus,
      recommendation: 'Confirm auto-tagging in the daily Google Ads analysis before reconciling clicks to GA4 sessions.',
      ownerSuggestion: 'Marketing Ops',
      relatedKpis: ['signup_success', 'completed_quotation']
    }));
  }

  if (!findings.length) {
    findings.push(createFinding({
      sourceSystems: ['google_ads'],
      category: 'paid_media',
      severity: 'positive',
      confidence: 'medium',
      title: 'Google Ads artifact is available for intelligence processing',
      evidence: {
        account: source.accountIdentity?.descriptiveName || 'not_available',
        conversionActionCount: source.conversionActionCount
      },
      recommendation: 'Use this source as one input to daily intelligence; add daily campaign/search-term metrics in the next implementation layer.',
      ownerSuggestion: 'Marketing Ops',
      relatedKpis: ['signup_success', 'completed_quotation']
    }));
  }

  return findings;
}

module.exports = {
  analyzeGoogleAds
};
