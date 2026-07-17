'use strict';

const SEVERITY_SCORE = Object.freeze({
  critical: 100,
  high: 80,
  medium: 55,
  low: 30,
  info: 15,
  positive: 20
});

const CONFIDENCE_SCORE = Object.freeze({
  high: 1,
  medium: 0.75,
  low: 0.45
});

const CATEGORY_WEIGHTS = Object.freeze({
  conversion_health: 1.25,
  tracking_quality: 1.2,
  paid_media: 1.1,
  organic_search: 1,
  website_behavior: 1,
  data_quality: 1.15,
  opportunity: 0.9,
  operational: 0.8
});

function normalizeSeverity(value) {
  const normalized = String(value || 'info').toLowerCase();
  return Object.prototype.hasOwnProperty.call(SEVERITY_SCORE, normalized) ? normalized : 'info';
}

function normalizeConfidence(value) {
  const normalized = String(value || 'medium').toLowerCase();
  return Object.prototype.hasOwnProperty.call(CONFIDENCE_SCORE, normalized) ? normalized : 'medium';
}

function normalizeCategory(value) {
  return String(value || 'operational').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function array(value) {
  if (Array.isArray(value)) return value;
  if (value === undefined || value === null || value === '') return [];
  return [value];
}

function stableId(parts) {
  return array(parts)
    .join('|')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120);
}

function scoreFinding(input) {
  const severity = normalizeSeverity(input.severity);
  const confidence = normalizeConfidence(input.confidence);
  const category = normalizeCategory(input.category);
  const impact = Number.isFinite(Number(input.impactScore)) ? Number(input.impactScore) : SEVERITY_SCORE[severity];
  const actionability = Number.isFinite(Number(input.actionabilityScore)) ? Number(input.actionabilityScore) : 50;
  const urgency = Number.isFinite(Number(input.urgencyScore)) ? Number(input.urgencyScore) : SEVERITY_SCORE[severity] / 2;
  const persistence = Number.isFinite(Number(input.persistenceScore)) ? Number(input.persistenceScore) : 35;
  const categoryWeight = CATEGORY_WEIGHTS[category] || 1;

  return Math.round((
    impact * 0.38
    + actionability * 0.22
    + urgency * 0.2
    + persistence * 0.1
    + SEVERITY_SCORE[severity] * 0.1
  ) * CONFIDENCE_SCORE[confidence] * categoryWeight);
}

function createFinding(input) {
  const sourceSystems = array(input.sourceSystems);
  const category = normalizeCategory(input.category);
  const severity = normalizeSeverity(input.severity);
  const confidence = normalizeConfidence(input.confidence);
  const id = input.id || stableId([
    sourceSystems.join('-') || 'unknown',
    category,
    input.title || 'finding'
  ]);

  const finding = {
    id,
    title: input.title || 'Untitled finding',
    category,
    severity,
    confidence,
    priorityScore: 0,
    impactScore: Number.isFinite(Number(input.impactScore)) ? Number(input.impactScore) : SEVERITY_SCORE[severity],
    actionabilityScore: Number.isFinite(Number(input.actionabilityScore)) ? Number(input.actionabilityScore) : 50,
    urgencyScore: Number.isFinite(Number(input.urgencyScore)) ? Number(input.urgencyScore) : SEVERITY_SCORE[severity] / 2,
    persistenceScore: Number.isFinite(Number(input.persistenceScore)) ? Number(input.persistenceScore) : 35,
    sourceSystems,
    metricsUsed: array(input.metricsUsed),
    dimensions: array(input.dimensions),
    dateRanges: array(input.dateRanges),
    evidence: input.evidence || {},
    likelyExplanation: input.likelyExplanation || '',
    recommendation: input.recommendation || '',
    ownerSuggestion: input.ownerSuggestion || 'Marketing Ops',
    relatedKpis: array(input.relatedKpis),
    supportingData: input.supportingData || {},
    observedOrInferred: input.observedOrInferred || 'observed',
    limitations: array(input.limitations)
  };
  finding.priorityScore = scoreFinding(finding);
  return finding;
}

function sortFindings(findings) {
  return [...findings].sort((a, b) => (
    (b.priorityScore - a.priorityScore)
    || String(a.severity).localeCompare(String(b.severity))
    || String(a.title).localeCompare(String(b.title))
  ));
}

function dedupeFindings(findings) {
  const byId = new Map();
  for (const finding of findings) {
    const existing = byId.get(finding.id);
    if (!existing || finding.priorityScore > existing.priorityScore) {
      byId.set(finding.id, finding);
    }
  }
  return sortFindings(Array.from(byId.values()));
}

module.exports = {
  CATEGORY_WEIGHTS,
  CONFIDENCE_SCORE,
  SEVERITY_SCORE,
  createFinding,
  dedupeFindings,
  scoreFinding,
  sortFindings,
  stableId
};
