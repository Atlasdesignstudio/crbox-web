'use strict';

const fs = require('fs');
const path = require('path');
const { getProfile, prioritizeForProfile } = require('./profiles');

const OUTPUT_ROOT = 'docs/marketing-ops-daily';

function dateInCostaRica(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Costa_Rica',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const lookup = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${lookup.year}-${lookup.month}-${lookup.day}`;
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

function writeText(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${String(content).replace(/\s+$/u, '')}\n`);
}

function statusFromFindings(findings) {
  if (findings.some((finding) => finding.severity === 'critical')) return 'critical_attention_required';
  if (findings.some((finding) => finding.severity === 'high')) return 'attention_required';
  if (findings.some((finding) => finding.severity === 'medium')) return 'watch';
  return 'stable';
}

function buildExecutiveMarkdown(report) {
  const lines = [
    `# ${report.profile.title}`,
    '',
    `Generated: ${report.generatedAt}`,
    '',
    `Overall health: **${report.overallHealth}**`,
    '',
    '## Top Priorities',
    ''
  ];

  if (!report.prioritizedFindings.length) {
    lines.push('- No findings generated.');
  } else {
    for (const finding of report.prioritizedFindings.slice(0, 3)) {
      lines.push(`- **${finding.title}** (${finding.severity}, ${finding.confidence}, score ${finding.profilePriorityScore})`);
      if (finding.recommendation) lines.push(`  Recommendation: ${finding.recommendation}`);
    }
  }

  lines.push(
    '',
    '## Findings',
    ''
  );

  for (const finding of report.prioritizedFindings) {
    lines.push(
      `### ${finding.title}`,
      '',
      `- Category: ${finding.category}`,
      `- Severity: ${finding.severity}`,
      `- Confidence: ${finding.confidence}`,
      `- Priority score: ${finding.profilePriorityScore}`,
      `- Source systems: ${finding.sourceSystems.join(', ') || 'not_available'}`,
      `- Related KPIs: ${finding.relatedKpis.join(', ') || 'not_available'}`,
      `- Observed/inferred: ${finding.observedOrInferred}`,
      `- Likely explanation: ${finding.likelyExplanation || 'not_available'}`,
      `- Recommended next action: ${finding.recommendation || 'not_available'}`,
      `- Owner suggestion: ${finding.ownerSuggestion || 'Marketing Ops'}`,
      ''
    );
  }

  lines.push(
    '## Data Freshness',
    '',
    '| Source | Generated | Analyzed Range | Latest Available | Status |',
    '| --- | --- | --- | --- | --- |'
  );
  for (const item of report.freshnessMatrix) {
    const range = item.analyzedDateRange
      ? `${item.analyzedDateRange.start_date || item.analyzedDateRange.startDate || 'not_available'} to ${item.analyzedDateRange.end_date || item.analyzedDateRange.endDate || 'not_available'}`
      : 'not_available';
    lines.push(`| ${item.source} | ${item.generatedAt || 'not_available'} | ${range} | ${item.latestAvailableDate || 'not_available'} | ${item.freshnessStatus} |`);
  }

  lines.push(
    '',
    '## Safety',
    '',
    '- Deterministic rules first: true',
    '- LLM interpretation used: false',
    '- Search Console writes made: false',
    '- Google Ads writes made: false',
    '- GA4 writes made: false',
    '- GTM writes made: false',
    '- Production changes made: false',
    '- Secrets printed: false'
  );

  return lines.join('\n');
}

function buildProfileReport({ sourceBundle, intelligence, profileId = 'executive_daily' }) {
  const profile = getProfile(profileId);
  const prioritizedFindings = prioritizeForProfile(intelligence.allFindings, profileId);
  return {
    generatedAt: new Date().toISOString(),
    timezone: 'America/Costa_Rica',
    profile,
    overallHealth: statusFromFindings(prioritizedFindings),
    sourceMode: sourceBundle.mode,
    sourceAvailability: sourceBundle.artifactAvailability,
    findingCounts: intelligence.findingCounts,
    prioritizedFindings,
    sourceFindings: intelligence.sourceFindings,
    unifiedFindings: intelligence.unifiedFindings,
    freshnessMatrix: intelligence.freshnessMatrix,
    safety: intelligence.safety
  };
}

function writeProfileReport(root, report) {
  const today = dateInCostaRica();
  const latestDir = path.join(root, OUTPUT_ROOT, 'latest');
  const datedDir = path.join(root, OUTPUT_ROOT, today);
  const jsonName = 'marketing-intelligence-report.json';
  const mdName = 'executive-daily-report.md';
  const latestJson = path.join(latestDir, jsonName);
  const latestMd = path.join(latestDir, mdName);
  const datedJson = path.join(datedDir, jsonName);
  const datedMd = path.join(datedDir, mdName);

  writeJson(latestJson, report);
  writeText(latestMd, buildExecutiveMarkdown(report));
  writeJson(datedJson, report);
  writeText(datedMd, buildExecutiveMarkdown(report));

  return {
    latestJson,
    latestMarkdown: latestMd,
    datedJson,
    datedMarkdown: datedMd
  };
}

module.exports = {
  OUTPUT_ROOT,
  buildExecutiveMarkdown,
  buildProfileReport,
  dateInCostaRica,
  writeProfileReport
};
