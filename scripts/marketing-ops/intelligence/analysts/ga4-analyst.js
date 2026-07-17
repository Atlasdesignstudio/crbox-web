'use strict';

const { createFinding } = require('../schema');

const PRIMARY_KPIS = Object.freeze(['signup_success', 'quote_request_submit_success']);
const QUOTE_DIAGNOSTICS = Object.freeze([
  'calculator_result',
  'calculator_query',
  'quote_form_start',
  'quote_validation_error',
  'quote_api_attempt',
  'quote_api_success',
  'quote_api_error',
  'quote_step'
]);

function countFor(source, eventName) {
  return Number(source.eventVolumes?.[eventName]?.last7DaysCount || 0);
}

function statusFor(source, eventName) {
  return source.eventVolumes?.[eventName]?.status || 'not_available';
}

function analyzeGa4(source) {
  const findings = [];
  if (!source?.available) {
    return [createFinding({
      sourceSystems: ['ga4'],
      category: 'data_quality',
      severity: 'high',
      confidence: 'high',
      title: 'GA4 source artifact is unavailable',
      evidence: { artifacts: source?.artifacts || [] },
      recommendation: 'Run the GA4 analysis source before relying on cross-channel intelligence.',
      ownerSuggestion: 'Marketing Ops',
      relatedKpis: PRIMARY_KPIS
    })];
  }

  const signupCount = countFor(source, 'signup_success');
  const quoteCount = countFor(source, 'quote_request_submit_success');
  const calculatorCount = countFor(source, 'calculator_result');

  if (signupCount === 0) {
    findings.push(createFinding({
      sourceSystems: ['ga4'],
      category: 'conversion_health',
      severity: 'high',
      confidence: 'medium',
      title: 'GA4 shows no recent signup_success volume in the available artifact window',
      metricsUsed: ['eventCount'],
      dimensions: ['eventName'],
      dateRanges: source.dateRanges,
      evidence: { eventName: 'signup_success', last7DaysCount: signupCount, status: statusFor(source, 'signup_success') },
      likelyExplanation: 'Either acquisition volume is low, the signup journey is not converting, or the current artifact window is stale.',
      recommendation: 'Validate the newest GA4 daily analysis before making budget or campaign decisions.',
      ownerSuggestion: 'Growth',
      relatedKpis: ['signup_success'],
      limitations: source.limitations
    }));
  }

  if (quoteCount === 0 && calculatorCount > 0) {
    findings.push(createFinding({
      sourceSystems: ['ga4'],
      category: 'tracking_quality',
      severity: 'high',
      confidence: 'medium',
      title: 'Calculator activity exists while completed quotation signal is absent',
      metricsUsed: ['eventCount'],
      dimensions: ['eventName'],
      dateRanges: source.dateRanges,
      evidence: {
        quote_request_submit_success: quoteCount,
        calculator_result: calculatorCount
      },
      likelyExplanation: 'Users may be using the calculator without completing a quote, or quotation completion tracking may still be inconsistent across surfaces.',
      recommendation: 'Treat calculator_result as provisional and prioritize direct completed-quotation validation.',
      ownerSuggestion: 'Analytics / CRO',
      relatedKpis: ['quote_request_submit_success', 'completed_quotation'],
      limitations: source.limitations
    }));
  }

  for (const eventName of QUOTE_DIAGNOSTICS) {
    if (statusFor(source, eventName) === 'not_available') {
      findings.push(createFinding({
        sourceSystems: ['ga4'],
        category: 'tracking_quality',
        severity: 'medium',
        confidence: 'medium',
        title: `GA4 diagnostic event is not available: ${eventName}`,
        metricsUsed: ['eventCount'],
        dimensions: ['eventName'],
        dateRanges: source.dateRanges,
        evidence: { eventName, status: statusFor(source, eventName) },
        likelyExplanation: 'The current artifact does not confirm this diagnostic step, limiting quote-funnel diagnosis.',
        recommendation: 'Keep this as a tracking gap for future instrumentation review; do not treat it as a conversion KPI.',
        ownerSuggestion: 'Analytics',
        relatedKpis: ['completed_quotation'],
        actionabilityScore: 40
      }));
    }
  }

  if (source.attributionQuality?.status && source.attributionQuality.status !== 'pass') {
    findings.push(createFinding({
      sourceSystems: ['ga4'],
      category: 'data_quality',
      severity: 'medium',
      confidence: 'medium',
      title: 'GA4 attribution quality has limitations',
      metricsUsed: ['source', 'medium', 'campaign', 'utm_content', 'utm_term'],
      evidence: source.attributionQuality,
      likelyExplanation: 'Attribution depends on browser/session behavior and may not preserve downstream operational milestones.',
      recommendation: 'Use GA4 acquisition data directionally and preserve source/date freshness warnings in cross-channel reports.',
      ownerSuggestion: 'Marketing Ops',
      relatedKpis: PRIMARY_KPIS,
      limitations: source.limitations
    }));
  }

  if (!findings.length) {
    findings.push(createFinding({
      sourceSystems: ['ga4'],
      category: 'conversion_health',
      severity: 'positive',
      confidence: 'medium',
      title: 'GA4 artifact is available for intelligence processing',
      metricsUsed: ['eventCount'],
      evidence: {
        signup_success: signupCount,
        quote_request_submit_success: quoteCount,
        calculator_result: calculatorCount
      },
      recommendation: 'Use this source as one input to daily intelligence, with date freshness checks.',
      ownerSuggestion: 'Marketing Ops',
      relatedKpis: PRIMARY_KPIS
    }));
  }

  return findings;
}

module.exports = {
  PRIMARY_KPIS,
  QUOTE_DIAGNOSTICS,
  analyzeGa4
};
