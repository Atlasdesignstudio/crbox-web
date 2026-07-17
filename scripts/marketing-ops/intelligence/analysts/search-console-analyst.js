'use strict';

const { createFinding } = require('../schema');

function percent(value) {
  return Number((Number(value || 0) * 100).toFixed(2));
}

function analyzeSearchConsole(source) {
  const findings = [];
  if (!source?.available) {
    return [createFinding({
      sourceSystems: ['search_console'],
      category: 'data_quality',
      severity: 'high',
      confidence: 'high',
      title: 'Search Console source artifact is unavailable',
      evidence: { artifacts: source?.artifacts || [] },
      recommendation: 'Run the standalone Search Console command before SEO intelligence is generated.',
      ownerSuggestion: 'Marketing Ops',
      relatedKpis: ['organic_visibility']
    })];
  }

  const current = source.summary?.current || {};
  const previous = source.summary?.previous || {};
  const comparison = source.comparison || {};

  if (comparison.ctr?.direction === 'declining') {
    findings.push(createFinding({
      sourceSystems: ['search_console'],
      category: 'organic_search',
      severity: 'medium',
      confidence: 'high',
      title: 'Organic CTR declined in the latest Search Console period',
      metricsUsed: ['clicks', 'impressions', 'ctr', 'average_position'],
      dimensions: ['query', 'page'],
      dateRanges: [source.actualDateRange, source.comparisonDateRange],
      evidence: {
        currentCtrPercent: percent(current.ctr),
        previousCtrPercent: percent(previous.ctr),
        clicks: current.clicks,
        impressions: current.impressions,
        comparison: comparison.ctr
      },
      likelyExplanation: 'Organic impressions rose or shifted while clicks did not keep pace, possibly from query mix, snippets, or page message mismatch.',
      recommendation: 'Review high-impression low-CTR queries and pages before changing paid campaigns.',
      ownerSuggestion: 'SEO / Content',
      relatedKpis: ['organic_clicks', 'qualified_sessions']
    }));
  }

  for (const opportunity of source.opportunities || []) {
    const type = String(opportunity.type || '');
    if (type.includes('legacy') || type.includes('admin') || type.includes('client_portal') || type.includes('http_url')) {
      findings.push(createFinding({
        sourceSystems: ['search_console'],
        category: 'data_quality',
        severity: 'medium',
        confidence: 'medium',
        title: `Search Console exposed an investigation URL signal: ${opportunity.label}`,
        metricsUsed: ['clicks', 'impressions', 'ctr', 'average_position'],
        dimensions: ['page'],
        dateRanges: [source.actualDateRange],
        evidence: opportunity.evidence || {},
        likelyExplanation: 'Search Console visibility for operational, legacy, or HTTP URLs can fragment intent or indicate indexability cleanup opportunities.',
        recommendation: 'Investigate the URL before making SEO or technical changes; appearance alone is not proof of an issue.',
        ownerSuggestion: 'SEO / Engineering',
        relatedKpis: ['organic_visibility', 'qualified_sessions'],
        observedOrInferred: 'inferred'
      }));
    } else if (type === 'ranking_position_4_to_15_query') {
      findings.push(createFinding({
        sourceSystems: ['search_console'],
        category: 'opportunity',
        severity: 'low',
        confidence: 'medium',
        title: `SEO query is within striking distance: ${opportunity.label}`,
        metricsUsed: ['clicks', 'impressions', 'ctr', 'average_position'],
        dimensions: ['query'],
        dateRanges: [source.actualDateRange],
        evidence: opportunity.evidence || {},
        recommendation: 'Consider content improvements only after validating business intent and landing-page fit.',
        ownerSuggestion: 'SEO / Content',
        relatedKpis: ['organic_clicks']
      }));
    } else if (type === 'non_brand_query_with_clicks') {
      findings.push(createFinding({
        sourceSystems: ['search_console'],
        category: 'opportunity',
        severity: 'positive',
        confidence: 'medium',
        title: `Non-brand organic query is already producing clicks: ${opportunity.label}`,
        metricsUsed: ['clicks', 'impressions', 'ctr', 'average_position'],
        dimensions: ['query'],
        dateRanges: [source.actualDateRange],
        evidence: opportunity.evidence || {},
        recommendation: 'Use this as a seed for SEO content and paid-search intent review; do not assume paid expansion without performance validation.',
        ownerSuggestion: 'SEO / Paid Media',
        relatedKpis: ['organic_clicks', 'qualified_sessions']
      }));
    }
  }

  if (!findings.length) {
    findings.push(createFinding({
      sourceSystems: ['search_console'],
      category: 'organic_search',
      severity: 'positive',
      confidence: 'medium',
      title: 'Search Console artifact is available for intelligence processing',
      metricsUsed: ['clicks', 'impressions', 'ctr', 'average_position'],
      dateRanges: [source.actualDateRange],
      evidence: {
        clicks: current.clicks,
        impressions: current.impressions,
        ctr: current.ctr,
        averagePosition: current.average_position
      },
      recommendation: 'Use this source as one input to daily intelligence with Search Console lag handling.',
      ownerSuggestion: 'Marketing Ops',
      relatedKpis: ['organic_visibility']
    }));
  }

  return findings;
}

module.exports = {
  analyzeSearchConsole
};
