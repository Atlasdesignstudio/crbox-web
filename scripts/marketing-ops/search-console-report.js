'use strict';

const fs = require('fs');
const path = require('path');

const {
  SEARCH_CONSOLE_PROPERTY,
  SEARCH_CONSOLE_ENV_VARS,
  SearchConsoleClient,
  sanitizeError
} = require('./search-console-client');
const {
  DEFAULT_LAG_DAYS,
  DEFAULT_TARGET_DAYS,
  DEFAULT_TIMEZONE,
  buildDateAvailability,
  classifyQuery,
  compareSummaries,
  detectOpportunities,
  rowsToCsv,
  summarizeRows
} = require('./search-console-transforms');

const OUTPUTS = Object.freeze({
  json: 'docs/marketing-ops-search-console-report.json',
  markdown: 'docs/marketing-ops-search-console-report.md',
  dailyCsv: 'docs/marketing-ops-search-console-daily.csv',
  queriesCsv: 'docs/marketing-ops-search-console-queries.csv',
  pagesCsv: 'docs/marketing-ops-search-console-pages.csv'
});

function ensureDocs(root) {
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

function writeText(filePath, content) {
  fs.writeFileSync(filePath, `${String(content).replace(/\s+$/u, '')}\n`);
}

function formatPercent(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '0.00%';
  return `${(numeric * 100).toFixed(2)}%`;
}

function formatMetric(value, decimals = 2) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '0';
  return decimals === 0 ? String(Math.round(numeric)) : numeric.toFixed(decimals);
}

function rowToObject(row, dimensions) {
  const values = Array.isArray(row.keys) ? row.keys : [];
  const base = {
    clicks: Number(row.clicks || 0),
    impressions: Number(row.impressions || 0),
    ctr: Number(row.ctr || 0),
    average_position: Number(row.position || 0)
  };
  dimensions.forEach((dimension, index) => {
    base[dimension] = values[index] || '';
  });
  if (base.query) base.classification = classifyQuery(base.query);
  return base;
}

function rowsToObjects(rows, dimensions) {
  return rows.map((row) => rowToObject(row, dimensions));
}

function topRows(rows, limit = 20) {
  return [...rows]
    .sort((a, b) => (b.clicks - a.clicks) || (b.impressions - a.impressions) || String(a.query || a.page || '').localeCompare(String(b.query || b.page || '')))
    .slice(0, limit);
}

function periodRequest(startDate, endDate, dimensions = [], rowLimit = 25000) {
  return {
    startDate,
    endDate,
    dimensions,
    rowLimit
  };
}

async function querySafe(client, property, request, warnings, label) {
  try {
    return await client.querySearchAnalytics(property, request);
  } catch (error) {
    const sanitized = sanitizeError(error);
    warnings.push(`${label}: ${sanitized.code}`);
    return [];
  }
}

function buildMarkdown(report) {
  const sc = report.search_console;
  const current = sc.summary.current;
  const previous = sc.summary.previous;
  const comparison = sc.comparison;
  const warnings = sc.warnings.length ? sc.warnings.map((warning) => `- ${warning}`).join('\n') : '- None';
  const opportunities = sc.opportunities.length
    ? sc.opportunities.slice(0, 12).map((item) => `- **${item.type}**: ${item.label} — ${item.recommendation}`).join('\n')
    : '- None detected in the current window.';

  const queryRows = sc.queries.slice(0, 20).map((row) => (
    `| ${row.query} | ${row.classification} | ${row.clicks} | ${row.impressions} | ${formatPercent(row.ctr)} | ${formatMetric(row.average_position)} |`
  )).join('\n');
  const pageRows = sc.pages.slice(0, 20).map((row) => (
    `| ${row.page} | ${row.clicks} | ${row.impressions} | ${formatPercent(row.ctr)} | ${formatMetric(row.average_position)} |`
  )).join('\n');

  return `# CRBOX Search Console Report

Generated: ${sc.generated_at} (${sc.timezone})

## Executive Summary

Search Console read-only reporting is active for \`${sc.property}\`. The current period contains ${sc.complete_days} complete available day(s), from ${sc.actual_date_range.start_date || 'not_available'} to ${sc.actual_date_range.end_date || 'not_available'}.

## Property Access

- Property: \`${sc.property}\`
- Permission level: ${sc.property_access.permission_level}
- Accessible properties checked: ${sc.property_access.accessible_property_count}

## Reporting Period

- Requested current range: ${sc.requested_date_range.start_date} to ${sc.requested_date_range.end_date}
- Actual current range: ${sc.actual_date_range.start_date || 'not_available'} to ${sc.actual_date_range.end_date || 'not_available'}
- Latest available date: ${sc.latest_available_date || 'not_available'}
- Complete days: ${sc.complete_days}
- Missing days: ${sc.missing_days.length ? sc.missing_days.join(', ') : 'none'}
- Previous comparison range: ${sc.comparison_date_range.start_date || 'not_available'} to ${sc.comparison_date_range.end_date || 'not_available'}

## Summary Metrics

| Period | Clicks | Impressions | CTR | Avg. Position |
| --- | ---: | ---: | ---: | ---: |
| Current | ${current.clicks} | ${current.impressions} | ${formatPercent(current.ctr)} | ${formatMetric(current.average_position)} |
| Previous | ${previous.clicks} | ${previous.impressions} | ${formatPercent(previous.ctr)} | ${formatMetric(previous.average_position)} |

## Comparison

| Metric | Direction | Difference | Percent Difference |
| --- | --- | ---: | ---: |
| Clicks | ${comparison.clicks.direction} | ${comparison.clicks.absolute_difference} | ${comparison.clicks.percent_difference === null ? 'n/a' : formatPercent(comparison.clicks.percent_difference)} |
| Impressions | ${comparison.impressions.direction} | ${comparison.impressions.absolute_difference} | ${comparison.impressions.percent_difference === null ? 'n/a' : formatPercent(comparison.impressions.percent_difference)} |
| CTR | ${comparison.ctr.direction} | ${formatPercent(comparison.ctr.absolute_difference)} | ${comparison.ctr.percent_difference === null ? 'n/a' : formatPercent(comparison.ctr.percent_difference)} |
| Avg. Position | ${comparison.average_position.direction} | ${comparison.average_position.absolute_difference} | ${comparison.average_position.percent_difference === null ? 'n/a' : formatPercent(comparison.average_position.percent_difference)} |

## Top Queries

| Query | Type | Clicks | Impressions | CTR | Avg. Position |
| --- | --- | ---: | ---: | ---: | ---: |
${queryRows || '| none | none | 0 | 0 | 0.00% | 0 |'}

## Top Pages

| Page | Clicks | Impressions | CTR | Avg. Position |
| --- | ---: | ---: | ---: | ---: |
${pageRows || '| none | 0 | 0 | 0.00% | 0 |'}

## Opportunity Signals

${opportunities}

## Warnings and Limitations

${warnings}

## Safety

- Search Console writes made: false
- Google Ads changes made: false
- GA4 changes made: false
- GTM changes made: false
- Website or production changes made: false
- Secrets printed: false
`;
}

function buildArtifacts(root, report) {
  ensureDocs(root);
  const paths = Object.fromEntries(
    Object.entries(OUTPUTS).map(([key, relativePath]) => [key, path.join(root, relativePath)])
  );
  const sc = report.search_console;

  writeJson(paths.json, report);
  writeText(paths.markdown, buildMarkdown(report));
  writeText(paths.dailyCsv, rowsToCsv(sc.daily, [
    { key: 'date' },
    { key: 'clicks' },
    { key: 'impressions' },
    { key: 'ctr' },
    { key: 'average_position' }
  ]));
  writeText(paths.queriesCsv, rowsToCsv(sc.queries, [
    { key: 'query' },
    { key: 'classification' },
    { key: 'clicks' },
    { key: 'impressions' },
    { key: 'ctr' },
    { key: 'average_position' }
  ]));
  writeText(paths.pagesCsv, rowsToCsv(sc.pages, [
    { key: 'page' },
    { key: 'clicks' },
    { key: 'impressions' },
    { key: 'ctr' },
    { key: 'average_position' }
  ]));

  return paths;
}

async function runSearchConsoleReport(root, options = {}) {
  const property = options.property || process.env[SEARCH_CONSOLE_ENV_VARS.property] || SEARCH_CONSOLE_PROPERTY;
  const timezone = options.timezone || DEFAULT_TIMEZONE;
  const targetDays = options.targetDays || DEFAULT_TARGET_DAYS;
  const lagDays = options.lagDays || DEFAULT_LAG_DAYS;
  const client = options.client || new SearchConsoleClient(options.clientOptions || {});
  const generatedAt = new Date().toISOString();
  const warnings = [];

  const credentialStatus = client.getCredentialStatus();
  let propertyAccess;
  let sites = [];

  try {
    if (typeof client.validateCredentialFiles === 'function') {
      client.validateCredentialFiles();
    }
    propertyAccess = await client.validatePropertyAccess(property);
    sites = propertyAccess.sites;
  } catch (error) {
    const sanitized = sanitizeError(error);
    const report = {
      search_console: {
        property,
        generated_at: generatedAt,
        timezone,
        overall_status: sanitized.code,
        credential_status: credentialStatus,
        property_access: {
          status: sanitized.code,
          permission_level: 'not_available',
          accessible_property_count: 0
        },
        warnings: [sanitized.code],
        safety: {
          searchConsoleWritesMade: false,
          googleAdsTouched: false,
          ga4Touched: false,
          gtmTouched: false,
          productionTouched: false,
          secretsPrinted: false
        }
      }
    };
    const paths = buildArtifacts(root, report);
    return { report, paths };
  }

  const todayIso = options.today || undefined;
  const latestCandidate = todayIso
    ? require('./search-console-transforms').addDays(todayIso, -lagDays)
    : require('./search-console-transforms').addDays(require('./search-console-transforms').isoDateInTimeZone(new Date(), timezone), -lagDays);
  const lookbackStart = require('./search-console-transforms').addDays(latestCandidate, -27);
  const dailyDiscoveryRows = rowsToObjects(await querySafe(
    client,
    property,
    periodRequest(lookbackStart, latestCandidate, ['date']),
    warnings,
    'daily_discovery'
  ), ['date']);
  const availability = require('./search-console-transforms').buildDateAvailability({
    dailyRows: dailyDiscoveryRows,
    today: todayIso || new Date(),
    timezone,
    lagDays,
    targetDays
  });

  warnings.push(...availability.warnings);

  const currentStart = availability.requested_date_range.start_date;
  const currentEnd = availability.requested_date_range.end_date;
  const previousStart = availability.comparison_date_range.start_date;
  const previousEnd = availability.comparison_date_range.end_date;

  const currentSummaryRows = currentStart && currentEnd
    ? await querySafe(client, property, periodRequest(currentStart, currentEnd), warnings, 'current_summary')
    : [];
  const previousSummaryRows = previousStart && previousEnd
    ? await querySafe(client, property, periodRequest(previousStart, previousEnd), warnings, 'previous_summary')
    : [];
  const daily = currentStart && currentEnd
    ? rowsToObjects(await querySafe(client, property, periodRequest(currentStart, currentEnd, ['date']), warnings, 'daily'), ['date'])
    : [];
  const queries = currentStart && currentEnd
    ? topRows(rowsToObjects(await querySafe(client, property, periodRequest(currentStart, currentEnd, ['query']), warnings, 'queries'), ['query']), 20)
    : [];
  const pages = currentStart && currentEnd
    ? topRows(rowsToObjects(await querySafe(client, property, periodRequest(currentStart, currentEnd, ['page']), warnings, 'pages'), ['page']), 20)
    : [];
  const devices = currentStart && currentEnd
    ? rowsToObjects(await querySafe(client, property, periodRequest(currentStart, currentEnd, ['device']), warnings, 'devices'), ['device'])
    : [];
  const countries = currentStart && currentEnd
    ? rowsToObjects(await querySafe(client, property, periodRequest(currentStart, currentEnd, ['country']), warnings, 'countries'), ['country'])
    : [];
  const queryPages = currentStart && currentEnd
    ? topRows(rowsToObjects(await querySafe(client, property, periodRequest(currentStart, currentEnd, ['query', 'page'], 1000), warnings, 'query_pages'), ['query', 'page']), 1000)
    : [];

  const currentSummary = currentSummaryRows.length
    ? {
      clicks: Number(currentSummaryRows[0].clicks || 0),
      impressions: Number(currentSummaryRows[0].impressions || 0),
      ctr: Number(currentSummaryRows[0].ctr || 0),
      average_position: Number(currentSummaryRows[0].position || 0)
    }
    : summarizeRows(daily);
  const previousSummary = previousSummaryRows.length
    ? {
      clicks: Number(previousSummaryRows[0].clicks || 0),
      impressions: Number(previousSummaryRows[0].impressions || 0),
      ctr: Number(previousSummaryRows[0].ctr || 0),
      average_position: Number(previousSummaryRows[0].position || 0)
    }
    : { clicks: 0, impressions: 0, ctr: 0, average_position: 0 };

  const report = {
    search_console: {
      property,
      generated_at: generatedAt,
      timezone,
      overall_status: 'search_console_report_ready',
      credential_status: credentialStatus,
      property_access: {
        status: 'pass',
        permission_level: propertyAccess.permissionLevel,
        accessible_property_count: sites.length,
        accessible_properties: sites.map((site) => ({
          property: site.siteUrl,
          permission_level: site.permissionLevel
        }))
      },
      requested_date_range: availability.requested_date_range,
      actual_date_range: availability.actual_date_range,
      comparison_date_range: availability.comparison_date_range,
      latest_available_date: availability.latest_available_date,
      complete_days: availability.complete_days,
      missing_days: availability.missing_days,
      summary: {
        current: currentSummary,
        previous: previousSummary
      },
      comparison: compareSummaries(currentSummary, previousSummary),
      daily: topRows(daily, 1000).sort((a, b) => String(a.date).localeCompare(String(b.date))),
      queries,
      pages,
      devices,
      countries,
      query_pages: queryPages,
      opportunities: detectOpportunities({ queries, pages, devices, queryPages }),
      warnings: Array.from(new Set(warnings)),
      safety: {
        searchConsoleWritesMade: false,
        googleAdsTouched: false,
        ga4Touched: false,
        gtmTouched: false,
        productionTouched: false,
        secretsPrinted: false
      }
    }
  };

  const paths = buildArtifacts(root, report);
  return { report, paths };
}

function summaryLines(result) {
  const sc = result.report.search_console;
  return [
    `Search Console status: ${sc.overall_status}`,
    `Property: ${sc.property}`,
    `Permission: ${sc.property_access?.permission_level || 'not_available'}`,
    `Current period: ${sc.actual_date_range?.start_date || 'not_available'} to ${sc.actual_date_range?.end_date || 'not_available'} (${sc.complete_days || 0} complete day(s))`,
    `Clicks: ${sc.summary?.current?.clicks ?? 'not_available'}`,
    `Impressions: ${sc.summary?.current?.impressions ?? 'not_available'}`,
    `CTR: ${sc.summary?.current?.ctr !== undefined ? formatPercent(sc.summary.current.ctr) : 'not_available'}`,
    `Average position: ${sc.summary?.current?.average_position ?? 'not_available'}`,
    `Warnings: ${sc.warnings?.length ? sc.warnings.join('; ') : 'none'}`,
    `JSON: ${result.paths.json}`,
    `Markdown: ${result.paths.markdown}`,
    `CSV daily: ${result.paths.dailyCsv}`,
    'Mutation statement: no Search Console, Google Ads, GA4, GTM, website, or production changes were performed.'
  ];
}

module.exports = {
  OUTPUTS,
  buildArtifacts,
  buildMarkdown,
  runSearchConsoleReport,
  summaryLines
};
