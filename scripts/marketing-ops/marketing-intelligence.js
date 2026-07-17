'use strict';

const { loadMarketingSources } = require('./intelligence/sources/artifact-sources');
const { runIntelligenceEngine } = require('./intelligence/engine');
const { buildProfileReport, writeProfileReport } = require('./intelligence/reporting/writer');

function runMarketingIntelligence(root, options = {}) {
  const profileId = options.profileId || 'executive_daily';
  const sourceBundle = loadMarketingSources(root);
  const intelligence = runIntelligenceEngine(sourceBundle);
  const report = buildProfileReport({ sourceBundle, intelligence, profileId });
  const paths = writeProfileReport(root, report);

  return {
    sourceBundle,
    intelligence,
    report,
    paths
  };
}

function summaryLines(result) {
  return [
    `Marketing intelligence status: ${result.report.overallHealth}`,
    `Profile: ${result.report.profile.id}`,
    `Source findings: ${result.intelligence.findingCounts.sourceFindings}`,
    `Unified findings: ${result.intelligence.findingCounts.unifiedFindings}`,
    `Total findings: ${result.intelligence.findingCounts.total}`,
    `Top priority: ${result.report.prioritizedFindings[0]?.title || 'none'}`,
    `Latest JSON: ${result.paths.latestJson}`,
    `Latest Markdown: ${result.paths.latestMarkdown}`,
    `Dated JSON: ${result.paths.datedJson}`,
    `Dated Markdown: ${result.paths.datedMarkdown}`,
    'Mutation statement: no Search Console, Google Ads, GA4, GTM, website, production, or credential changes were performed.'
  ];
}

module.exports = {
  runMarketingIntelligence,
  summaryLines
};
