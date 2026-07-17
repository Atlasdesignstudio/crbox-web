'use strict';

const TIMEZONE = 'America/Costa_Rica';

function dateParts(date = new Date(), timezone = TIMEZONE) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

function todayIso(timezone = TIMEZONE, now = new Date()) {
  const parts = dateParts(now, timezone);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function addDays(isoDate, days) {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function latestCompleteDay(timezone = TIMEZONE, now = new Date()) {
  return addDays(todayIso(timezone, now), -1);
}

function completeDayPeriods({ timezone = TIMEZONE, now = new Date(), endDate = null } = {}) {
  const latest = endDate || latestCompleteDay(timezone, now);
  return {
    latest_complete_day: { start_date: latest, end_date: latest, label: 'latest_complete_day' },
    previous_day: { start_date: addDays(latest, -1), end_date: addDays(latest, -1), label: 'previous_day' },
    same_weekday_previous_week: { start_date: addDays(latest, -7), end_date: addDays(latest, -7), label: 'same_weekday_previous_week' },
    rolling_7_day_baseline: { start_date: addDays(latest, -7), end_date: addDays(latest, -1), label: 'rolling_7_day_baseline' },
    rolling_28_day_baseline: { start_date: addDays(latest, -28), end_date: addDays(latest, -1), label: 'rolling_28_day_baseline' }
  };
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

function rangeOverlap(a = {}, b = {}) {
  const startA = a.start_date || a.startDate;
  const endA = a.end_date || a.endDate;
  const startB = b.start_date || b.startDate;
  const endB = b.end_date || b.endDate;
  if (!startA || !endA || !startB || !endB) return null;
  const start = startA > startB ? startA : startB;
  const end = endA < endB ? endA : endB;
  if (start > end) return null;
  return { start_date: start, end_date: end };
}

function classifyComparability(sources = []) {
  const available = sources.filter((source) => source && source.available !== false);
  const ranges = available.map((source) => source.reporting_period || source.actualDateRange || source.actual_date_range || null);
  if (!available.length || ranges.some((range) => !range)) {
    return {
      status: 'not_comparable',
      reason: 'one_or_more_sources_missing_reporting_period',
      overlap: null
    };
  }
  const first = ranges[0];
  const allSame = ranges.every((range) =>
    (range.start_date || range.startDate) === (first.start_date || first.startDate)
    && (range.end_date || range.endDate) === (first.end_date || first.endDate)
  );
  if (allSame) {
    return { status: 'directly_comparable', reason: 'all_source_periods_match', overlap: first };
  }
  const overlap = ranges.reduce((currentOverlap, range) => {
    if (!currentOverlap) return null;
    return rangeOverlap(currentOverlap, range);
  }, first);
  if (overlap) {
    return { status: 'partially_comparable', reason: 'source_periods_overlap_but_do_not_match', overlap };
  }
  return { status: 'directional_comparison', reason: 'source_periods_do_not_overlap_cleanly', overlap: null };
}

function freshnessStatus({ source, latestAvailableDate, expectedLatestDate, allowedLagDays = 0 }) {
  if (!latestAvailableDate) return `${source || 'source'}_missing_latest_available_date`;
  const allowedDate = addDays(expectedLatestDate, -allowedLagDays);
  if (latestAvailableDate >= allowedDate) return 'fresh';
  return 'stale';
}

module.exports = {
  TIMEZONE,
  addDays,
  classifyComparability,
  completeDayPeriods,
  freshnessStatus,
  latestCompleteDay,
  listDatesInclusive,
  rangeOverlap,
  todayIso
};
