'use strict';

const DEFAULT_TIMEZONE = 'America/Costa_Rica';
const DEFAULT_TARGET_DAYS = 7;
const DEFAULT_LAG_DAYS = 2;

const BRAND_TERMS = Object.freeze([
  'crbox',
  'cr box',
  'crbox login',
  'crbox costa rica',
  'crbox cr'
]);

const OPPORTUNITY_THRESHOLDS = Object.freeze({
  queryHighImpressions: 50,
  queryLowCtr: 0.02,
  positionOpportunityMinImpressions: 20,
  positionOpportunityMin: 4,
  positionOpportunityMax: 15,
  pageHighImpressions: 80,
  pageWeakCtr: 0.025,
  mobileGapMinImpressions: 20,
  mobileDesktopPositionGap: 2,
  cannibalizationMinImpressions: 10,
  homepageDependencyShare: 0.5
});

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function brandTermMatches(normalizedQuery, normalizedTerm) {
  if (!normalizedQuery || !normalizedTerm) return false;
  const pattern = new RegExp(`(?:^|\\s)${escapeRegExp(normalizedTerm)}(?:\\s|$)`, 'u');
  return pattern.test(normalizedQuery);
}

function classifyQuery(query, brandTerms = BRAND_TERMS) {
  const normalizedQuery = normalizeText(query);
  if (!normalizedQuery) return 'unknown';
  const normalizedTerms = brandTerms.map(normalizeText).filter(Boolean);
  if (normalizedTerms.some((term) => brandTermMatches(normalizedQuery, term))) {
    return 'brand';
  }
  return 'non-brand';
}

function numberOrZero(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function round(value, decimals = 4) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  const factor = 10 ** decimals;
  return Math.round(numeric * factor) / factor;
}

function summarizeRows(rows = []) {
  const totals = rows.reduce((summary, row) => {
    const clicks = numberOrZero(row.clicks);
    const impressions = numberOrZero(row.impressions);
    const position = numberOrZero(row.position);
    summary.clicks += clicks;
    summary.impressions += impressions;
    summary.positionWeightedTotal += position * impressions;
    return summary;
  }, {
    clicks: 0,
    impressions: 0,
    positionWeightedTotal: 0
  });

  return {
    clicks: totals.clicks,
    impressions: totals.impressions,
    ctr: totals.impressions ? round(totals.clicks / totals.impressions, 6) : 0,
    average_position: totals.impressions ? round(totals.positionWeightedTotal / totals.impressions, 2) : 0
  };
}

function compareMetric(current, previous, options = {}) {
  const currentValue = numberOrZero(current);
  const previousValue = numberOrZero(previous);
  const difference = round(currentValue - previousValue, options.decimals ?? 4);
  const percentDifference = previousValue === 0
    ? null
    : round(difference / previousValue, 4);

  let direction = 'flat';
  if (difference !== 0) {
    const higherIsBetter = options.higherIsBetter !== false;
    direction = higherIsBetter
      ? (difference > 0 ? 'improving' : 'declining')
      : (difference < 0 ? 'improving' : 'declining');
  }

  return {
    current: round(currentValue, options.decimals ?? 4),
    previous: round(previousValue, options.decimals ?? 4),
    absolute_difference: difference,
    percent_difference: percentDifference,
    direction
  };
}

function compareSummaries(current = {}, previous = {}) {
  return {
    clicks: compareMetric(current.clicks, previous.clicks, { decimals: 0 }),
    impressions: compareMetric(current.impressions, previous.impressions, { decimals: 0 }),
    ctr: compareMetric(current.ctr, previous.ctr, { decimals: 6 }),
    average_position: compareMetric(current.average_position, previous.average_position, {
      decimals: 2,
      higherIsBetter: false
    })
  };
}

function isoDateInTimeZone(date = new Date(), timezone = DEFAULT_TIMEZONE) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const lookup = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${lookup.year}-${lookup.month}-${lookup.day}`;
}

function addDays(isoDate, days) {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function listDatesInclusive(startDate, endDate) {
  if (!startDate || !endDate || startDate > endDate) return [];
  const dates = [];
  let current = startDate;
  while (current <= endDate) {
    dates.push(current);
    current = addDays(current, 1);
  }
  return dates;
}

function uniqueSorted(values) {
  return Array.from(new Set(values.filter(Boolean))).sort();
}

function buildDateAvailability({
  dailyRows = [],
  today = new Date(),
  timezone = DEFAULT_TIMEZONE,
  lagDays = DEFAULT_LAG_DAYS,
  targetDays = DEFAULT_TARGET_DAYS
} = {}) {
  const todayIso = typeof today === 'string' ? today : isoDateInTimeZone(today, timezone);
  const latestCandidateDate = addDays(todayIso, -lagDays);
  const returnedDates = uniqueSorted(
    dailyRows
      .map((row) => row.date || (Array.isArray(row.keys) ? row.keys[0] : ''))
      .filter((date) => date && date <= latestCandidateDate)
  );

  if (!returnedDates.length) {
    return {
      requested_date_range: {
        start_date: addDays(latestCandidateDate, -(targetDays - 1)),
        end_date: latestCandidateDate
      },
      actual_date_range: {
        start_date: null,
        end_date: null
      },
      comparison_date_range: {
        start_date: null,
        end_date: null
      },
      latest_available_date: null,
      complete_days: 0,
      missing_days: [],
      warnings: ['No complete Search Console daily rows were available inside the default lag buffer.']
    };
  }

  const latestAvailableDate = returnedDates[returnedDates.length - 1];
  const requestedStart = addDays(latestAvailableDate, -(targetDays - 1));
  const requestedDates = listDatesInclusive(requestedStart, latestAvailableDate);
  const actualDates = requestedDates.filter((date) => returnedDates.includes(date));
  const missingDays = requestedDates.filter((date) => !returnedDates.includes(date));
  const completeDays = actualDates.length;
  const actualStart = actualDates[0] || null;
  const actualEnd = actualDates[actualDates.length - 1] || null;
  const comparisonEnd = completeDays ? addDays(requestedStart, -1) : null;
  const comparisonStart = completeDays ? addDays(comparisonEnd, -(completeDays - 1)) : null;
  const warnings = [];

  if (completeDays < targetDays) {
    warnings.push(`Only ${completeDays} complete Search Console day(s) were available for the current period.`);
  }
  if (missingDays.length) {
    warnings.push(`Missing daily rows in current period: ${missingDays.join(', ')}.`);
  }

  return {
    requested_date_range: {
      start_date: requestedStart,
      end_date: latestAvailableDate
    },
    actual_date_range: {
      start_date: actualStart,
      end_date: actualEnd
    },
    comparison_date_range: {
      start_date: comparisonStart,
      end_date: comparisonEnd
    },
    latest_available_date: latestAvailableDate,
    complete_days: completeDays,
    missing_days: missingDays,
    warnings
  };
}

function rowMetric(row, name) {
  if (name === 'ctr') return numberOrZero(row.ctr);
  if (name === 'average_position') return numberOrZero(row.average_position ?? row.position);
  return numberOrZero(row[name]);
}

function normalizePageUrl(page) {
  try {
    const url = new URL(page);
    return `${url.protocol}//${url.hostname}${url.pathname}`;
  } catch (_error) {
    return String(page || '');
  }
}

function isHomepage(page) {
  try {
    const url = new URL(page);
    return url.hostname === 'crbox.cr' && (url.pathname === '/' || url.pathname === '');
  } catch (_error) {
    return false;
  }
}

function detectLegacyUrlSignal(page) {
  const value = String(page || '').toLowerCase();
  if (!value) return null;
  if (value.startsWith('http://')) return 'http_url_in_search_console';
  if (value.includes('admin.crbox.cr')) return 'admin_url_in_search_console';
  if (value.includes('clients.crbox.cr')) return 'client_portal_url_in_search_console';
  if (value.includes('legacy')) return 'legacy_url_in_search_console';
  return null;
}

function addOpportunity(opportunities, opportunity) {
  opportunities.push({
    severity: opportunity.severity || 'investigate',
    type: opportunity.type,
    label: opportunity.label,
    evidence: opportunity.evidence || {},
    recommendation: opportunity.recommendation || 'Review before making changes.'
  });
}

function detectOpportunities({
  queries = [],
  pages = [],
  devices = [],
  queryPages = [],
  thresholds = OPPORTUNITY_THRESHOLDS
} = {}) {
  const opportunities = [];

  for (const row of queries) {
    const query = row.query || (Array.isArray(row.keys) ? row.keys[0] : '');
    const impressions = rowMetric(row, 'impressions');
    const clicks = rowMetric(row, 'clicks');
    const ctr = rowMetric(row, 'ctr');
    const position = rowMetric(row, 'average_position');
    const classification = classifyQuery(query);

    if (impressions >= thresholds.queryHighImpressions && ctr < thresholds.queryLowCtr) {
      addOpportunity(opportunities, {
        type: 'high_impressions_low_ctr_query',
        label: query,
        evidence: { impressions, clicks, ctr, average_position: position, classification },
        recommendation: 'Review title/meta or paid/organic SERP alignment for this query.'
      });
    }

    if (
      impressions >= thresholds.positionOpportunityMinImpressions
      && position >= thresholds.positionOpportunityMin
      && position <= thresholds.positionOpportunityMax
    ) {
      addOpportunity(opportunities, {
        type: 'ranking_position_4_to_15_query',
        label: query,
        evidence: { impressions, clicks, ctr, average_position: position, classification },
        recommendation: 'Consider content or internal-link improvements after validating search intent.'
      });
    }

    if (classification === 'non-brand' && clicks > 0) {
      addOpportunity(opportunities, {
        severity: 'positive',
        type: 'non_brand_query_with_clicks',
        label: query,
        evidence: { impressions, clicks, ctr, average_position: position },
        recommendation: 'Keep isolated from brand demand and monitor as a non-brand SEO signal.'
      });
    }
  }

  const pageSummary = summarizeRows(pages);
  for (const row of pages) {
    const page = row.page || (Array.isArray(row.keys) ? row.keys[0] : '');
    const impressions = rowMetric(row, 'impressions');
    const ctr = rowMetric(row, 'ctr');
    const clicks = rowMetric(row, 'clicks');
    const legacySignal = detectLegacyUrlSignal(page);

    if (impressions >= thresholds.pageHighImpressions && ctr < thresholds.pageWeakCtr) {
      addOpportunity(opportunities, {
        type: 'high_impressions_low_ctr_page',
        label: page,
        evidence: { impressions, clicks, ctr },
        recommendation: 'Review page title, meta description, and query-page message match.'
      });
    }

    if (legacySignal) {
      addOpportunity(opportunities, {
        type: legacySignal,
        label: page,
        evidence: { impressions, clicks, ctr },
        recommendation: 'Investigate whether this URL should remain indexable. Appearance alone is not proof of a technical issue.'
      });
    }

    if (
      pageSummary.impressions
      && isHomepage(page)
      && impressions / pageSummary.impressions >= thresholds.homepageDependencyShare
    ) {
      addOpportunity(opportunities, {
        type: 'homepage_dependency_signal',
        label: page,
        evidence: {
          page_impressions: impressions,
          total_page_impressions: pageSummary.impressions,
          impression_share: round(impressions / pageSummary.impressions, 4)
        },
        recommendation: 'Review whether important non-brand demand needs stronger dedicated landing pages.'
      });
    }
  }

  const mobile = devices.find((row) => normalizeText(row.device || row.keys?.[0]) === 'mobile');
  const desktop = devices.find((row) => normalizeText(row.device || row.keys?.[0]) === 'desktop');
  if (mobile && desktop) {
    const mobileImpressions = rowMetric(mobile, 'impressions');
    const desktopPosition = rowMetric(desktop, 'average_position');
    const mobilePosition = rowMetric(mobile, 'average_position');
    if (
      mobileImpressions >= thresholds.mobileGapMinImpressions
      && mobilePosition - desktopPosition >= thresholds.mobileDesktopPositionGap
    ) {
      addOpportunity(opportunities, {
        type: 'mobile_desktop_ranking_gap',
        label: 'Mobile ranking gap',
        evidence: {
          mobile_position: mobilePosition,
          desktop_position: desktopPosition,
          mobile_impressions: mobileImpressions
        },
        recommendation: 'Investigate mobile search snippet, mobile page experience, and query mix before making SEO changes.'
      });
    }
  }

  const queryGroups = queryPages.reduce((groups, row) => {
    const query = row.query || row.keys?.[0] || '';
    const page = normalizePageUrl(row.page || row.keys?.[1] || '');
    if (!query || !page || rowMetric(row, 'impressions') < thresholds.cannibalizationMinImpressions) return groups;
    groups[query] = groups[query] || new Map();
    groups[query].set(page, (groups[query].get(page) || 0) + rowMetric(row, 'impressions'));
    return groups;
  }, {});

  for (const [query, pagesForQuery] of Object.entries(queryGroups)) {
    if (pagesForQuery.size > 1) {
      addOpportunity(opportunities, {
        type: 'possible_query_page_cannibalization',
        label: query,
        evidence: {
          pages: Array.from(pagesForQuery.entries()).map(([page, impressions]) => ({ page, impressions }))
        },
        recommendation: 'Review search intent and canonical page ownership. This is an investigation signal, not a confirmed issue.'
      });
    }
  }

  return opportunities;
}

function escapeCsvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function rowsToCsv(rows, columns) {
  const header = columns.map((column) => escapeCsvCell(column.header || column.key)).join(',');
  const body = rows.map((row) => (
    columns.map((column) => escapeCsvCell(
      typeof column.value === 'function' ? column.value(row) : row[column.key]
    )).join(',')
  ));
  return `${[header, ...body].join('\n')}\n`;
}

module.exports = {
  BRAND_TERMS,
  DEFAULT_LAG_DAYS,
  DEFAULT_TARGET_DAYS,
  DEFAULT_TIMEZONE,
  OPPORTUNITY_THRESHOLDS,
  addDays,
  buildDateAvailability,
  classifyQuery,
  compareMetric,
  compareSummaries,
  detectLegacyUrlSignal,
  detectOpportunities,
  escapeCsvCell,
  isoDateInTimeZone,
  listDatesInclusive,
  normalizeText,
  rowsToCsv,
  summarizeRows
};
