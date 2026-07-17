'use strict';

const { createFinding, dedupeFindings, sortFindings } = require('./schema');
const { analyzeGa4 } = require('./analysts/ga4-analyst');
const { analyzeGoogleAds } = require('./analysts/google-ads-analyst');
const { analyzeSearchConsole } = require('./analysts/search-console-analyst');

function sourceDateRange(source) {
  if (!source) return null;
  if (source.actualDateRange?.start_date || source.actualDateRange?.end_date) return source.actualDateRange;
  if (Array.isArray(source.dateRanges) && source.dateRanges.length) return source.dateRanges[0];
  return null;
}

function rangeLabel(range) {
  if (!range) return 'not_available';
  return `${range.start_date || range.startDate || 'not_available'}:${range.end_date || range.endDate || 'not_available'}`;
}

function buildFreshnessMatrix(sources) {
  return Object.entries(sources).map(([source, data]) => ({
    source,
    generatedAt: data.generatedAt || null,
    requestedDateRange: data.requestedDateRange || null,
    analyzedDateRange: sourceDateRange(data),
    latestAvailableDate: data.latestAvailableDate || null,
    freshnessStatus: data.available ? 'available' : 'missing'
  }));
}

function sourceAnalystFindings(sources) {
  return [
    ...analyzeGa4(sources.ga4),
    ...analyzeGoogleAds(sources.google_ads),
    ...analyzeSearchConsole(sources.search_console)
  ];
}

function crossChannelFindings(sources, findings) {
  const unified = [];
  const ga4Range = rangeLabel(sourceDateRange(sources.ga4));
  const adsRange = rangeLabel(sourceDateRange(sources.google_ads));
  const scRange = rangeLabel(sourceDateRange(sources.search_console));
  const distinctRanges = new Set([ga4Range, adsRange, scRange].filter((value) => value !== 'not_available'));

  if (distinctRanges.size > 1) {
    unified.push(createFinding({
      sourceSystems: ['ga4', 'google_ads', 'search_console'],
      category: 'data_quality',
      severity: 'medium',
      confidence: 'high',
      title: 'Source date ranges differ across marketing intelligence inputs',
      metricsUsed: ['dateRange'],
      evidence: {
        ga4: ga4Range,
        google_ads: adsRange,
        search_console: scRange
      },
      likelyExplanation: 'Search Console has reporting lag, while GA4 and Google Ads can use different freshness windows.',
      recommendation: 'Use date freshness warnings before drawing direct cross-channel conclusions.',
      ownerSuggestion: 'Marketing Ops',
      relatedKpis: ['signup_success', 'completed_quotation', 'organic_visibility']
    }));
  }

  const trackingFindings = findings.filter((finding) => finding.category === 'tracking_quality');
  const hasAdsTrackingConcern = trackingFindings.some((finding) => finding.sourceSystems.includes('google_ads'));
  const hasGa4TrackingConcern = trackingFindings.some((finding) => finding.sourceSystems.includes('ga4'));
  if (hasAdsTrackingConcern && hasGa4TrackingConcern) {
    unified.push(createFinding({
      sourceSystems: ['ga4', 'google_ads'],
      category: 'tracking_quality',
      severity: 'high',
      confidence: 'medium',
      title: 'GA4 and Google Ads both show tracking-quality prerequisites',
      metricsUsed: ['eventCount', 'conversionActionInventory', 'linkStatus'],
      evidence: {
        ga4TrackingFindings: trackingFindings.filter((finding) => finding.sourceSystems.includes('ga4')).map((finding) => finding.id),
        googleAdsTrackingFindings: trackingFindings.filter((finding) => finding.sourceSystems.includes('google_ads')).map((finding) => finding.id)
      },
      likelyExplanation: 'Conversion interpretation depends on both event reliability and ad-platform mapping/readiness.',
      recommendation: 'Prioritize tracking-quality resolution before changing bidding or campaign strategy.',
      ownerSuggestion: 'Analytics / Paid Media',
      relatedKpis: ['signup_success', 'completed_quotation']
    }));
  }

  const seoOpportunities = findings.filter((finding) =>
    finding.sourceSystems.includes('search_console')
    && (finding.category === 'opportunity' || finding.category === 'organic_search')
  );
  const paidConversionRisk = findings.some((finding) =>
    finding.sourceSystems.includes('google_ads')
    && ['conversion_health', 'tracking_quality'].includes(finding.category)
  );
  if (seoOpportunities.length && paidConversionRisk) {
    unified.push(createFinding({
      sourceSystems: ['search_console', 'google_ads'],
      category: 'opportunity',
      severity: 'medium',
      confidence: 'medium',
      title: 'Organic query evidence can inform paid-search decisions, but conversion safeguards remain active',
      metricsUsed: ['query', 'clicks', 'impressions', 'conversionActionInventory'],
      dimensions: ['query', 'conversionActionName'],
      dateRanges: [sourceDateRange(sources.search_console), sourceDateRange(sources.google_ads)],
      evidence: {
        seoFindingCount: seoOpportunities.length,
        paidConversionRisk
      },
      likelyExplanation: 'Search Console exposes non-brand demand, but paid-media optimization still depends on trusted conversion measurement.',
      recommendation: 'Use SEO query evidence for intent review, not automatic keyword expansion, until Ads and GA4 daily performance agree.',
      ownerSuggestion: 'SEO / Paid Media',
      relatedKpis: ['qualified_sessions', 'signup_success', 'completed_quotation'],
      observedOrInferred: 'inferred'
    }));
  }

  const legacySignals = findings.filter((finding) =>
    finding.sourceSystems.includes('search_console')
    && finding.title.includes('investigation URL signal')
  );
  if (legacySignals.length) {
    unified.push(createFinding({
      sourceSystems: ['search_console', 'ga4'],
      category: 'data_quality',
      severity: 'medium',
      confidence: 'medium',
      title: 'Search visibility includes URLs that may complicate traffic interpretation',
      metricsUsed: ['page', 'clicks', 'impressions'],
      dimensions: ['page'],
      dateRanges: [sourceDateRange(sources.search_console)],
      evidence: { urlSignalCount: legacySignals.length },
      likelyExplanation: 'Legacy, admin, portal, or HTTP URLs can fragment organic traffic and make GA4 landing-page analysis harder to interpret.',
      recommendation: 'Investigate indexability and canonical behavior before making SEO or tracking changes.',
      ownerSuggestion: 'SEO / Engineering',
      relatedKpis: ['organic_visibility', 'qualified_sessions'],
      observedOrInferred: 'inferred'
    }));
  }

  return unified;
}

function runIntelligenceEngine(sourceBundle) {
  const sources = sourceBundle.sources || {};
  const findings = dedupeFindings(sourceAnalystFindings(sources));
  const unifiedFindings = dedupeFindings(crossChannelFindings(sources, findings));
  const allFindings = sortFindings([...findings, ...unifiedFindings]);
  const freshnessMatrix = buildFreshnessMatrix(sources);

  return {
    generatedAt: new Date().toISOString(),
    mode: 'deterministic_marketing_intelligence',
    sourceFindings: findings,
    unifiedFindings,
    allFindings,
    freshnessMatrix,
    findingCounts: {
      sourceFindings: findings.length,
      unifiedFindings: unifiedFindings.length,
      total: allFindings.length
    },
    safety: {
      deterministicRulesFirst: true,
      llmInterpretationUsed: false,
      searchConsoleWritesMade: false,
      googleAdsWritesMade: false,
      ga4WritesMade: false,
      gtmWritesMade: false,
      productionChangesMade: false,
      secretsPrinted: false
    }
  };
}

module.exports = {
  buildFreshnessMatrix,
  crossChannelFindings,
  runIntelligenceEngine,
  sourceAnalystFindings
};
