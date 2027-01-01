import { computeStrengthAggregate } from './strength-metric.js';

export function getStartDateForPeriod(period, maxDate) {
  const end = maxDate ? new Date(maxDate) : new Date();
  const start = new Date(end);
  if (period === 'Week') {
    start.setDate(end.getDate() - 7);
  } else if (period === 'Month') {
    start.setMonth(end.getMonth() - 1);
  } else if (period === '6M') {
    start.setMonth(end.getMonth() - 6);
  } else if (period === 'Year') {
    start.setFullYear(end.getFullYear() - 1);
  } else {
    return new Date(0);
  }
  return start;
}

export function fillMissingDatesWithZero(points, startDate, endDate) {
  if (!points?.length || !startDate || !endDate) return points || [];
  const cursor = new Date(startDate);
  cursor.setHours(0, 0, 0, 0);
  const end = new Date(endDate);
  end.setHours(0, 0, 0, 0);
  const pointMap = new Map(points.map((point) => [
    new Date(point.date).toISOString(),
    point,
  ]));
  const filled = [];
  while (cursor <= end) {
    const key = cursor.toISOString();
    filled.push(pointMap.get(key) || {
      date: new Date(cursor),
      value: 0,
      dateStr: cursor.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
    });
    cursor.setDate(cursor.getDate() + 1);
  }
  return filled;
}

export function resampleAndProcessData(entries, metric, period, strengthAgg) {
  const endDate = new Date();
  endDate.setHours(0, 0, 0, 0);
  const rows = entries
    .filter((entry) => entry.metricId === metric.id)
    .map((entry) => ({
      date: new Date(entry.recordedAt),
      entry,
    }))
    .filter((row) => !Number.isNaN(row.date.getTime()));

  const bucketMap = new Map();
  for (const { date, entry } of rows) {
    const day = new Date(date);
    day.setHours(0, 0, 0, 0);
    const key = day.toISOString();
    const rawValue = entry.value;
    const value = metric.metricKind === 'strength_session'
      ? computeStrengthAggregate(metric, entry, strengthAgg)
      : rawValue === null || rawValue === undefined || (typeof rawValue === 'string' && !rawValue.trim())
        ? Number.NaN
        : Number(rawValue);
    if (!Number.isFinite(value)) continue;
    const existing = bucketMap.get(key);
    if (!existing || date > existing.recordedAt) {
      bucketMap.set(key, { date: new Date(day), recordedAt: date, value });
    }
  }

  if (!bucketMap.size) return [];

  const firstRecordedDate = [...bucketMap.values()]
    .reduce((earliest, bucket) => bucket.date < earliest ? bucket.date : earliest, endDate);
  const startDate = period === 'All'
    ? new Date(firstRecordedDate)
    : getStartDateForPeriod(period, new Date());
  startDate.setHours(0, 0, 0, 0);

  const points = [...bucketMap.values()]
    .filter((bucket) => bucket.date >= startDate && bucket.date <= endDate)
    .sort((first, second) => first.date - second.date)
    .map((bucket) => ({
      date: bucket.date,
      value: bucket.value,
      dateStr: bucket.date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
    }));

  if (metric.missingValuesAsZero) {
    return fillMissingDatesWithZero(points, startDate, endDate);
  }
  return points;
}
