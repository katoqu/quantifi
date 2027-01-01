import {
  formatNutrientValue,
  formatNutritionTarget,
  formatNutrientTrendVerdict,
  getNutritionTargetRevisionsForPeriod,
  NUTRIENTS,
  summarizeNutrientTrend,
} from './nutrition.js';

function escapeSvgText(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;',
  })[character]);
}

function getNiceStep(value) {
  const exponent = Math.floor(Math.log10(value));
  const magnitude = 10 ** exponent;
  const fraction = value / magnitude;
  const niceFractions = [1, 2, 2.5, 5, 10];
  const closestFraction = niceFractions.reduce((closest, candidate) => (
    Math.abs(candidate - fraction) < Math.abs(closest - fraction) ? candidate : closest
  ));
  return closestFraction * magnitude;
}

export function isSparseChartData(data, sparseGapDays = 14) {
  if (!Array.isArray(data) || data.length < 2) return false;
  const calendarDay = (date) => Date.UTC(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  );
  const intervals = data.slice(1).map((point, index) => (
    (calendarDay(point.date) - calendarDay(data[index].date)) / 86_400_000
  )).filter((days) => Number.isFinite(days) && days > 0).sort((a, b) => a - b);
  if (!intervals.length) return false;
  const middle = Math.floor(intervals.length / 2);
  const median = intervals.length % 2
    ? intervals[middle]
    : (intervals[middle - 1] + intervals[middle]) / 2;
  return median >= sparseGapDays;
}

function formatAxisTick(value, step) {
  const [coefficient, exponentText = '0'] = String(step).split('e');
  const exponent = Number(exponentText);
  const decimalPlaces = Math.min(
    20,
    Math.max(0, (coefficient.split('.')[1] || '').length - exponent)
  );
  if (decimalPlaces === 0) return String(Math.round(value));
  return value.toFixed(decimalPlaces).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

function nextNiceStep(step) {
  const niceFractions = [1, 2, 2.5, 5, 10];
  const exponent = Math.floor(Math.log10(step));
  const magnitude = 10 ** exponent;
  const fraction = step / magnitude;
  const index = niceFractions.findIndex((candidate) => Math.abs(candidate - fraction) < 1e-9);
  if (index === -1) return getNiceStep(step * 2);
  if (index === niceFractions.length - 1) return magnitude * 10;
  return niceFractions[index + 1] * magnitude;
}

function getNutritionAxisTicks(values) {
  const finite = values.filter(Number.isFinite);
  const dataMin = finite.length ? Math.min(...finite) : 0;
  const dataMax = finite.length ? Math.max(...finite) : 1;
  const dataSpan = dataMax - dataMin;
  // 20% breathing room around the data, with a minimum span so flat data
  // does not get exaggerated by an over-zoomed axis.
  const span = Math.max(dataSpan * 1.2, dataMax * 0.2, 1);
  const mid = (dataMin + dataMax) / 2;
  let rawMin = mid - span / 2;
  let rawMax = mid + span / 2;
  if (rawMin < 0) {
    rawMax -= rawMin;
    rawMin = 0;
  }
  let step = getNiceStep(span / 3);
  let min = 0;
  let max = 0;
  let count = 0;
  // Keep labels readable at compact heights: at most ~5 intervals, bumping
  // the step to the next nice value when rounding produced too many ticks.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    min = Math.max(0, Math.floor(rawMin / step) * step);
    max = Math.ceil(rawMax / step) * step;
    count = Math.round((max - min) / step);
    if (count <= 5) break;
    step = nextNiceStep(step);
  }
  return {
    step,
    min,
    max,
    values: Array.from({ length: count + 1 }, (_, index) => min + index * step),
  };
}

const NUTRITION_SERIES_COLORS = {
  calories: '#3b82f6',
  protein: '#10b981',
  carbs: '#f59e0b',
  fat: '#ef4444',
  saturated_fat: '#a855f7',
  fiber: '#06b6d4',
  vegetables: '#84a92f',
};

function classifyNutritionTargets(targets) {
  const latestByNutrient = new Map();
  [...(targets || [])].sort((a, b) => String(b.effectiveFrom || '').localeCompare(String(a.effectiveFrom || '')))
    .forEach((target) => {
      if (!latestByNutrient.has(target.nutrientId)) latestByNutrient.set(target.nutrientId, target);
    });
  const groups = { 'More of': [], 'Stay below': [], Other: [] };
  NUTRIENTS.forEach((nutrient) => {
    const target = latestByNutrient.get(nutrient.id);
    if (target?.type === 'minimum') groups['More of'].push(nutrient);
    else if (target?.type === 'maximum') groups['Stay below'].push(nutrient);
    else groups.Other.push(nutrient);
  });
  return groups;
}

export function generateNutritionSvgChart(days, targets) {
  if (days.length === 0) {
    return '<div class="muted-text" style="text-align: center; padding: 40px;">No nutrition data in this period.</div>';
  }
  const groups = targets === undefined
    ? [['', NUTRIENTS]]
    : Object.entries(classifyNutritionTargets(targets)).filter(([, nutrients]) => nutrients.length);
  const html = groups
    .map(([title, nutrients]) => renderNutritionTrendGroup(days, nutrients, title, targets || []))
    .join('');
  return html || '<div class="muted-text" style="text-align: center; padding: 40px;">No nutrition data in this period.</div>';
}

function renderNutritionTrendGroup(days, nutrients, groupTitle, targets) {
  const cards = nutrients
    .map((nutrient) => renderNutrientTrendCard(days, nutrient, targets))
    .filter(Boolean)
    .join('');
  if (!cards) return '';
  return `
    <section class="nutrition-trend-group">
      ${groupTitle ? `<h3 class="nutrition-trend-group-heading">${escapeSvgText(groupTitle)}</h3>` : ''}
      <div class="nutrition-trend-grid">${cards}</div>
    </section>
  `;
}

function renderNutrientTrendCard(days, nutrient, targets) {
  const summary = summarizeNutrientTrend(days, nutrient, targets);
  if (!summary.daysWithData && !summary.target) return '';
  const title = `${escapeSvgText(nutrient.label)} (${escapeSvgText(nutrient.unit)})`;
  if (!summary.daysWithData) {
    return `
      <div class="nutrition-trend-card nutrition-trend-card--empty">
        <h4 class="nutrition-trend-card-title">${title}</h4>
        <p class="nutrition-trend-no-data muted-text">No data logged in this period · target: ${escapeSvgText(formatNutritionTarget(summary.target, nutrient))}</p>
      </div>
    `;
  }
  return `
    <div class="nutrition-trend-card">
      <h4 class="nutrition-trend-card-title">${title}</h4>
      ${renderNutrientTrendChart(days, nutrient, targets)}
      <p class="nutrition-trend-verdict">${escapeSvgText(formatNutrientTrendVerdict(summary, nutrient))}</p>
    </div>
  `;
}

function renderNutrientTrendChart(days, nutrient, targets) {
  const width = 360;
  const height = 120;
  const padding = { top: 14, right: 12, bottom: 26, left: 44 };
  const xMin = padding.left;
  const xMax = width - padding.right;
  const yMin = padding.top;
  const yMax = height - padding.bottom;
  const color = NUTRITION_SERIES_COLORS[nutrient.id];
  const orderedDays = days.slice().sort((a, b) => a.date.localeCompare(b.date));
  const dates = orderedDays.map((day) => new Date(`${day.date}T00:00:00`));
  const minTime = dates[0].getTime();
  const maxTime = dates.at(-1).getTime();
  const timeRange = maxTime - minTime;
  const getX = (date) => (timeRange
    ? xMin + ((date.getTime() - minTime) / timeRange) * (xMax - xMin)
    : (xMin + xMax) / 2);

  const points = orderedDays
    .map((day, index) => ({
      date: dates[index],
      dateStr: dates[index].toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
      value: day.values[nutrient.id],
    }))
    .filter((point) => typeof point.value === 'number' && Number.isFinite(point.value));

  const chartStart = dates[0];
  const chartEnd = dates.at(-1);
  const revisions = getNutritionTargetRevisionsForPeriod(targets, nutrient.id, chartStart, chartEnd)
    .slice()
    .sort((a, b) => String(a.effectiveFrom).localeCompare(String(b.effectiveFrom)));
  const targetValues = revisions.flatMap((target) => (
    target.type === 'range' ? [target.minValue, target.maxValue] : [target.value]
  )).filter(Number.isFinite);

  const ticks = getNutritionAxisTicks([...points.map((point) => point.value), ...targetValues]);
  const getY = (value) => yMax - ((value - ticks.min) / (ticks.max - ticks.min || 1)) * (yMax - yMin);

  const yGridHtml = ticks.values.map((value) => {
    const y = getY(value);
    return `
      <line x1="${xMin}" y1="${y}" x2="${xMax}" y2="${y}" stroke="var(--border, #cbd5e1)" stroke-dasharray="2,4" opacity="0.4" />
      <text x="${xMin - 6}" y="${y + 4}" font-size="10" fill="var(--muted, #64748b)" text-anchor="end">${formatAxisTick(value, ticks.step)}</text>
    `;
  }).join('');

  const xTickIndices = [0, Math.floor(orderedDays.length / 2), orderedDays.length - 1]
    .filter((value, index, list) => list.indexOf(value) === index);
  const xGridHtml = xTickIndices.map((index) => {
    const x = getX(dates[index]);
    return `
      <line x1="${x}" y1="${yMin}" x2="${x}" y2="${yMax}" stroke="var(--border, #cbd5e1)" stroke-dasharray="2,4" opacity="0.4" />
      <text x="${x}" y="${yMax + 16}" font-size="10" fill="var(--muted, #64748b)" text-anchor="middle">${dates[index].toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</text>
    `;
  }).join('');

  const targetHtml = revisions.map((target, index) => {
    const effectiveDate = new Date(`${target.effectiveFrom}T00:00:00`);
    const nextEffectiveDate = revisions[index + 1]
      ? new Date(`${revisions[index + 1].effectiveFrom}T00:00:00`)
      : chartEnd;
    const segmentStart = effectiveDate < chartStart ? chartStart : effectiveDate;
    const segmentEnd = nextEffectiveDate > chartEnd ? chartEnd : nextEffectiveDate;
    if (segmentEnd < segmentStart) return '';
    const segmentX = chartStart.getTime() === chartEnd.getTime() ? xMin : getX(segmentStart);
    const segmentEndX = chartStart.getTime() === chartEnd.getTime() ? xMax : getX(segmentEnd);
    const segmentWidth = Math.max(0, segmentEndX - segmentX);
    if (target.type === 'range') {
      if (!Number.isFinite(target.minValue) || !Number.isFinite(target.maxValue)) return '';
      const top = getY(target.maxValue);
      const bottom = getY(target.minValue);
      return `
        <rect x="${segmentX}" y="${top}" width="${segmentWidth}" height="${bottom - top}" fill="${color}" opacity="0.10" />
        <line x1="${segmentX}" y1="${top}" x2="${segmentEndX}" y2="${top}" stroke="${color}" stroke-width="1.5" stroke-dasharray="5,4" opacity="0.8" />
        <line x1="${segmentX}" y1="${bottom}" x2="${segmentEndX}" y2="${bottom}" stroke="${color}" stroke-width="1.5" stroke-dasharray="5,4" opacity="0.8" />
      `;
    }
    if (!Number.isFinite(target.value)) return '';
    const y = getY(target.value);
    return `<line x1="${segmentX}" y1="${y}" x2="${segmentEndX}" y2="${y}" stroke="${color}" stroke-width="1.5" stroke-dasharray="5,4" opacity="0.8">
      <title>${escapeSvgText(nutrient.label)} target: ${target.value}</title>
    </line>`;
  }).join('');

  const path = points.map((point, index) => (
    `${index === 0 ? 'M' : 'L'} ${getX(point.date)} ${getY(point.value)}`
  )).join(' ');
  const marks = points.map((point) => {
    const x = getX(point.date);
    const y = getY(point.value);
    const label = `${point.dateStr}: ${nutrient.label} ${formatNutrientValue(point.value, nutrient)}`;
    const tooltipWidth = Math.min(width - 16, Math.max(96, label.length * 6 + 16));
    const tooltipX = Math.max(
      tooltipWidth / 2 + 8,
      Math.min(width - tooltipWidth / 2 - 8, x)
    );
    const tooltipY = y > 40 ? y - 4 : y + 34;
    return `<g class="chart-point nutrition-chart-point" tabindex="0" role="img" aria-label="${escapeSvgText(label)}">
      <circle class="chart-mark" cx="${x}" cy="${y}" r="4" fill="${color}" stroke="white" stroke-width="1">
        <title>${escapeSvgText(label)}</title>
      </circle>
      <circle class="chart-point-hit-area" cx="${x}" cy="${y}" r="12" />
      <g class="chart-tooltip" transform="translate(${tooltipX} ${tooltipY})" aria-hidden="true">
        <rect x="${-tooltipWidth / 2}" y="-26" width="${tooltipWidth}" height="22" rx="5" />
        <text x="0" y="-11" text-anchor="middle">${escapeSvgText(label)}</text>
      </g>
    </g>`;
  }).join('');

  return `
    <svg width="100%" height="${height}" viewBox="0 0 ${width} ${height}" style="display: block; overflow: visible;" role="img" aria-label="${escapeSvgText(nutrient.label)} trend in ${escapeSvgText(nutrient.unit)}">
      ${yGridHtml}
      ${xGridHtml}
      ${targetHtml}
      <path d="${path}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
      ${marks}
    </svg>
  `;
}

export function generateSvgChart(data, metric) {
  if (data.length === 0) {
    return `<div style="text-align: center; padding: 40px; color: var(--muted, #64748b);">No data in this period.</div>`;
  }

  const width = 600;
  const height = 240;
  const padding = { top: 30, right: 20, bottom: 40, left: 50 };

  const xMax = width - padding.right;
  const xMin = padding.left;
  const yMax = height - padding.bottom;
  const yMin = padding.top;
  const pointLabel = (d) => {
    const unit = metric.unitName ? ` ${metric.unitName}` : '';
    return `${d.dateStr}: ${d.value}${unit}`;
  };
  const renderTooltip = (d, x, y) => {
    const label = pointLabel(d);
    const tooltipWidth = Math.min(width - 16, Math.max(84, label.length * 7 + 16));
    const tooltipX = Math.max(
      tooltipWidth / 2 + 8,
      Math.min(width - tooltipWidth / 2 - 8, x)
    );
    const tooltipY = y > 58 ? y - 4 : y + 34;
    return `
      <g class="chart-tooltip" transform="translate(${tooltipX} ${tooltipY})" aria-hidden="true">
        <rect x="${-tooltipWidth / 2}" y="-26" width="${tooltipWidth}" height="22" rx="5" />
        <text x="0" y="-11" text-anchor="middle">${escapeSvgText(label)}</text>
      </g>
    `;
  };

  const values = data.map((d) => d.value);
  let minVal = Math.min(...values);
  let maxVal = Math.max(...values);

  const isScore = metric.metricKind === 'score' || metric.unitType === 'integer_range';
  if (isScore) {
    const start = metric.missingValuesAsZero
      ? 0
      : (metric.rangeStart ?? 1);
    const end = metric.rangeEnd ?? 5;
    minVal = Math.min(minVal, start);
    maxVal = Math.max(maxVal, end);
  } else {
    const range = maxVal - minVal;
    if (range === 0) {
      minVal = Math.max(0, minVal - 1);
      maxVal = maxVal + 1;
    } else {
      minVal = Math.max(0, minVal - range * 0.1);
      maxVal = maxVal + range * 0.1;
    }
  }

  let yTickValues;
  let yTickStep;
  if (isScore) {
    yTickStep = Math.max(1, Math.ceil((maxVal - minVal) / 4));
    yTickValues = [];
    for (let value = minVal; value <= maxVal; value += yTickStep) {
      yTickValues.push(value);
    }
    if (yTickValues.at(-1) !== maxVal) yTickValues.push(maxVal);
  } else {
    const originalRange = maxVal - minVal;
    yTickStep = getNiceStep(originalRange / 4);
    let tickMin = Math.floor(minVal / yTickStep) * yTickStep;
    let tickMax = Math.ceil(maxVal / yTickStep) * yTickStep;
    while ((tickMax - tickMin) / yTickStep > 5) {
      const magnitude = 10 ** Math.floor(Math.log10(yTickStep));
      const fraction = yTickStep / magnitude;
      const nextFraction = [1, 2, 2.5, 5, 10].find((candidate) => candidate > fraction);
      yTickStep = nextFraction
        ? nextFraction * magnitude
        : 10 * magnitude;
      tickMin = Math.floor(minVal / yTickStep) * yTickStep;
      tickMax = Math.ceil(maxVal / yTickStep) * yTickStep;
    }
    minVal = tickMin;
    maxVal = tickMax;
    const intervalCount = Math.round((tickMax - tickMin) / yTickStep);
    yTickValues = Array.from(
      { length: intervalCount + 1 },
      (_, index) => tickMin + index * yTickStep
    );
  }

  const times = data.map((d) => d.date.getTime());
  const minTime = Math.min(...times);
  const maxTime = Math.max(...times);
  const timeRange = maxTime - minTime || 1;

  const getX = (date) => {
    return xMin + ((date.getTime() - minTime) / timeRange) * (xMax - xMin);
  };

  const getY = (val) => {
    const valRange = maxVal - minVal || 1;
    return yMax - ((val - minVal) / valRange) * (yMax - yMin);
  };

  const avgVal = values.reduce((s, v) => s + v, 0) / values.length;
  const yBaseline = getY(avgVal);
  const sparseData = isSparseChartData(data);

  let yGridHtml = '';
  for (const val of yTickValues) {
    const y = getY(val);
    yGridHtml += `
      <line x1="${xMin}" y1="${y}" x2="${xMax}" y2="${y}" stroke="var(--border, #cbd5e1)" stroke-dasharray="2,4" opacity="0.4" />
      <text x="${xMin - 10}" y="${y + 4}" font-size="10" fill="var(--muted, #64748b)" text-anchor="end">${formatAxisTick(val, yTickStep)}</text>
    `;
  }


  const xTicksIndices = [0, Math.floor(data.length / 2), data.length - 1].filter((val, idx, self) => self.indexOf(val) === idx);
  let xGridHtml = '';
  xTicksIndices.forEach((idx) => {
    const d = data[idx];
    const x = getX(d.date);
    const dateStr = d.date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    xGridHtml += `
      <line x1="${x}" y1="${yMin}" x2="${x}" y2="${yMax}" stroke="var(--border, #cbd5e1)" stroke-dasharray="2,4" opacity="0.4" />
      <text x="${x}" y="${yMax + 18}" font-size="10" fill="var(--muted, #64748b)" text-anchor="middle">${dateStr}</text>
    `;
  });

  let chartElements = '';
  if (isScore || metric.metricKind === 'count') {
    const xPositions = data.map((d) => getX(d.date));
    const nearestSpacing = xPositions.slice(1).reduce(
      (smallest, x, index) => Math.min(smallest, x - xPositions[index]),
      Infinity
    );
    const barWidth = Number.isFinite(nearestSpacing)
      ? Math.max(2, Math.min(24, Math.floor(nearestSpacing * 0.7)))
      : 12;
    chartElements = data.map((d, index) => {
      const x = xPositions[index];
      const y = getY(d.value);
      const color = isScore ? 'var(--primary, #3b82f6)' : 'rgba(59, 130, 246, 0.8)';
      const label = pointLabel(d);
      if (isScore && sparseData) {
        const stem = `<line x1="${x}" y1="${yMax}" x2="${x}" y2="${y}" stroke="${color}" stroke-width="3" opacity="0.75" />`;
        const markerRadius = index === data.length - 1 ? 6 : 5;
        return `<g class="chart-point" tabindex="0" role="img" aria-label="${escapeSvgText(label)}">
          ${stem}
          <circle class="chart-mark" cx="${x}" cy="${y}" r="${markerRadius}" fill="${color}" stroke="white" stroke-width="2">
            <title>${escapeSvgText(label)}</title>
          </circle>
          <circle class="chart-point-hit-area" cx="${x}" cy="${y}" r="12" />
          ${renderTooltip(d, x, y)}
        </g>`;
      }
      const xRect = x - barWidth / 2;
      const barHeight = yMax - y;
      return `<g class="chart-point" tabindex="0" role="img" aria-label="${escapeSvgText(label)}">
        <rect class="chart-mark" x="${xRect}" y="${y}" width="${barWidth}" height="${barHeight}" fill="${color}" rx="2" opacity="0.85">
          <title>${escapeSvgText(label)}</title>
        </rect>
        <circle class="chart-point-hit-area" cx="${x}" cy="${y}" r="12" />
        ${renderTooltip(d, x, y)}
      </g>`;
    }).join('');
  } else {
    let pathD = '';
    let hasSolidSegments = false;
    const gapPathDs = [];
    const calendarDay = (date) => Date.UTC(
      date.getFullYear(),
      date.getMonth(),
      date.getDate()
    );
    const dayIntervals = data.slice(1).map((d, index) => (
      (calendarDay(d.date) - calendarDay(data[index].date)) / 86_400_000
    ));
    const sortedIntervals = [...dayIntervals].sort((a, b) => a - b);
    const middle = Math.floor(sortedIntervals.length / 2);
    const typicalInterval = sortedIntervals.length
      ? sortedIntervals.length % 2
        ? sortedIntervals[middle]
        : (sortedIntervals[middle - 1] + sortedIntervals[middle]) / 2
      : Infinity;
    const gapThreshold = typicalInterval * 1.5;
    data.forEach((d, idx) => {
      const x = getX(d.date);
      const y = getY(d.value);
      if (idx === 0) {
        pathD += `M ${x} ${y}`;
      } else {
        const prev = data[idx - 1];
        const dayGap = (calendarDay(d.date) - calendarDay(prev.date)) / 86_400_000;
        const prevX = getX(prev.date);
        const prevY = getY(prev.value);
        const cpX1 = prevX + (x - prevX) / 3;
        const cpX2 = prevX + 2 * (x - prevX) / 3;
        const curve = `C ${cpX1} ${prevY}, ${cpX2} ${y}, ${x} ${y}`;
        if (dayGap > gapThreshold) {
          pathD += ` M ${x} ${y}`;
          gapPathDs.push(`M ${prevX} ${prevY} ${curve}`);
        } else {
          hasSolidSegments = true;
          pathD += ` ${curve}`;
        }
      }
    });

    chartElements = `
      ${sparseData ? '' : `${hasSolidSegments ? `<path d="${pathD}" fill="none" stroke="var(--primary, #3b82f6)" stroke-width="4" />` : ''}
      ${gapPathDs.map((gapPath) => `<path d="${gapPath}" fill="none" stroke="var(--primary, #3b82f6)" stroke-width="4" stroke-dasharray="4,4" opacity="0.75" />`).join('')}`}
      ${data.map((d, index) => {
        const x = getX(d.date);
        const y = getY(d.value);
        const label = pointLabel(d);
        return `<g class="chart-point" tabindex="0" role="img" aria-label="${escapeSvgText(label)}">
          ${sparseData ? `<line x1="${x}" y1="${yBaseline}" x2="${x}" y2="${y}" stroke="var(--primary, #3b82f6)" stroke-width="3" opacity="0.65" />` : ''}
          <circle class="chart-mark" cx="${x}" cy="${y}" r="${index === data.length - 1 ? 6 : 5}" fill="var(--primary, #3b82f6)" stroke="white" stroke-width="2">
            <title>${escapeSvgText(label)}</title>
          </circle>
          <circle class="chart-point-hit-area" cx="${x}" cy="${y}" r="12" />
          ${renderTooltip(d, x, y)}
        </g>`;
      }).join('')}
    `;
  }

  const unitStr = metric.unitName ? ` (${metric.unitName})` : '';

  return `
    <div style="font-size: 0.9rem; margin-bottom: 8px; display: flex; justify-content: space-between;">
      <span style="font-weight: 600; color: var(--text-color, #f8fafc);">Average: ${avgVal.toFixed(1)}${unitStr}</span>
      <span style="color: var(--muted, #64748b); font-size: 0.8rem;">${data.length} recorded days</span>
    </div>
    <svg width="100%" height="${height}" viewBox="0 0 ${width} ${height}" style="display: block; overflow: visible;">
      ${yGridHtml}
      ${xGridHtml}
      <line x1="${xMin}" y1="${yBaseline}" x2="${xMax}" y2="${yBaseline}" stroke="var(--muted, #64748b)" stroke-width="1.5" stroke-dasharray="4,4" opacity="0.6" />
      <text x="${xMax}" y="${yBaseline - 6}" font-size="9" fill="var(--muted, #64748b)" text-anchor="end" font-weight="600">Baseline (Avg): ${avgVal.toFixed(1)}</text>
      ${chartElements}
    </svg>
  `;
}

export function generateComparisonSvgChart(primaryData, primaryMetric, comparisonData, comparisonMetric) {
  if (!primaryData.length && !comparisonData.length) {
    return '<div class="muted-text" style="text-align: center; padding: 40px;">No data in this period.</div>';
  }

  const width = 640;
  const height = 260;
  const xMin = 68;
  const xMax = 566;
  const yMin = 34;
  const yMax = 214;
  const primaryColor = '#3b82f6';
  const comparisonColor = '#c2410c';
  const series = [
    { data: primaryData, metric: primaryMetric, color: primaryColor, axis: 'left' },
    { data: comparisonData, metric: comparisonMetric, color: comparisonColor, axis: 'right' },
  ];
  const allDates = series.flatMap(({ data }) => data.map(({ date }) => date.getTime()));
  const minTime = Math.min(...allDates);
  const maxTime = Math.max(...allDates);
  const timeRange = maxTime - minTime;
  const getX = (date) => timeRange
    ? xMin + ((date.getTime() - minTime) / timeRange) * (xMax - xMin)
    : (xMin + xMax) / 2;

  const getAxis = ({ data, metric }) => {
    const values = data.map(({ value }) => value);
    let minValue = Math.min(...values);
    let maxValue = Math.max(...values);
    const isScore = metric.metricKind === 'score' || metric.unitType === 'integer_range';
    if (isScore) {
      minValue = Math.min(minValue, metric.missingValuesAsZero ? 0 : (metric.rangeStart ?? 1));
      maxValue = Math.max(maxValue, metric.rangeEnd ?? 5);
    } else {
      const range = maxValue - minValue;
      if (range === 0) {
        minValue -= Math.max(1, Math.abs(minValue) * 0.1);
        maxValue += Math.max(1, Math.abs(maxValue) * 0.1);
      } else {
        minValue -= range * 0.1;
        maxValue += range * 0.1;
      }
    }

    const step = isScore
      ? Math.max(1, Math.ceil((maxValue - minValue) / 4))
      : getNiceStep((maxValue - minValue) / 4);
    const axisMin = Math.floor(minValue / step) * step;
    const axisMax = Math.ceil(maxValue / step) * step;
    const count = Math.round((axisMax - axisMin) / step);
    return {
      min: axisMin,
      max: axisMax,
      step,
      ticks: Array.from({ length: count + 1 }, (_, index) => axisMin + index * step),
    };
  };
  const axes = series.map((item) => item.data.length ? getAxis(item) : null);
  const gridAxisIndex = axes.findIndex(Boolean);
  const getY = (value, axis) => yMax - ((value - axis.min) / (axis.max - axis.min || 1)) * (yMax - yMin);
  const unitFor = (metric) => metric.unitName ? ` (${metric.unitName})` : '';
  const pointLabel = (metric, point) => `${metric.name}: ${point.dateStr}: ${point.value}${metric.unitName ? ` ${metric.unitName}` : ''}`;

  let gridHtml = '';
  let axisHtml = '';
  axes.forEach((axis, seriesIndex) => {
    if (!axis) return;
    const item = series[seriesIndex];
    axis.ticks.forEach((value) => {
      const y = getY(value, axis);
      if (seriesIndex === gridAxisIndex) {
        gridHtml += `<line x1="${xMin}" y1="${y}" x2="${xMax}" y2="${y}" stroke="var(--border, #cbd5e1)" stroke-dasharray="2,4" opacity="0.4" />`;
      }
      const x = item.axis === 'left' ? xMin - 10 : xMax + 10;
      const anchor = item.axis === 'left' ? 'end' : 'start';
      axisHtml += `<text x="${x}" y="${y + 4}" font-size="10" fill="${item.color}" text-anchor="${anchor}">${formatAxisTick(value, axis.step)}</text>`;
    });
  });

  const renderSeries = (item, axis) => {
    if (!axis || !item.data.length) return '';

    const dayNumber = (date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
    const intervals = item.data.slice(1).map((point, index) => dayNumber(point.date) - dayNumber(item.data[index].date));
    const sortedIntervals = [...intervals].sort((a, b) => a - b);
    const middle = Math.floor(sortedIntervals.length / 2);
    const typicalInterval = sortedIntervals.length
      ? sortedIntervals.length % 2
        ? sortedIntervals[middle]
        : (sortedIntervals[middle - 1] + sortedIntervals[middle]) / 2
      : Infinity;
    const gapThreshold = typicalInterval * 1.5;
    let solidPath = '';
    const gapPaths = [];

    item.data.forEach((point, index) => {
      const x = getX(point.date);
      const y = getY(point.value, axis);
      if (index === 0) {
        solidPath = `M ${x} ${y}`;
        return;
      }

      const previous = item.data[index - 1];
      const previousX = getX(previous.date);
      const previousY = getY(previous.value, axis);
      const curve = `C ${previousX + (x - previousX) / 3} ${previousY}, ${previousX + 2 * (x - previousX) / 3} ${y}, ${x} ${y}`;
      if (dayNumber(point.date) - dayNumber(previous.date) > gapThreshold) {
        gapPaths.push(`M ${previousX} ${previousY} ${curve}`);
        solidPath += ` M ${x} ${y}`;
      } else {
        solidPath += ` ${curve}`;
      }
    });

    const sparseData = isSparseChartData(item.data);
    const pathHtml = !sparseData && item.data.length > 1
      ? `<path d="${solidPath}" fill="none" stroke="${item.color}" stroke-width="2.5" />${gapPaths.map((path) => `<path d="${path}" fill="none" stroke="${item.color}" stroke-width="2.5" stroke-dasharray="4,4" opacity="0.75" />`).join('')}`
      : '';
    const pointsHtml = item.data.map((point, index) => {
      const x = getX(point.date);
      const y = getY(point.value, axis);
      const label = pointLabel(item.metric, point);
      const baselineValue = axis.min <= 0 ? 0 : axis.min;
      const baselineY = sparseData ? getY(baselineValue, axis) : y;
      const stemHtml = sparseData
        ? `<line x1="${x}" y1="${baselineY}" x2="${x}" y2="${y}" stroke="${item.color}" stroke-width="3" opacity="0.65" />`
        : '';
      const radius = index === item.data.length - 1 ? 6 : 5;
      const tooltipWidth = Math.min(width - 16, Math.max(100, label.length * 6 + 18));
      const tooltipX = Math.max(
        tooltipWidth / 2 + 8,
        Math.min(width - tooltipWidth / 2 - 8, x)
      );
      const tooltipY = y > 58 ? y - 4 : y + 34;
      return `<g class="chart-point" tabindex="0" role="img" aria-label="${escapeSvgText(label)}">
        ${stemHtml}
        <circle class="chart-mark" cx="${x}" cy="${y}" r="${radius}" fill="${item.color}" stroke="white" stroke-width="2">
          <title>${escapeSvgText(label)}</title>
        </circle>
        <circle class="chart-point-hit-area" cx="${x}" cy="${y}" r="12" />
        <g class="chart-tooltip" transform="translate(${tooltipX} ${tooltipY})" aria-hidden="true">
          <rect x="${-tooltipWidth / 2}" y="-26" width="${tooltipWidth}" height="22" rx="5" />
          <text x="0" y="-11" text-anchor="middle">${escapeSvgText(label)}</text>
        </g>
      </g>`;
    }).join('');
    return `${pathHtml}${pointsHtml}`;
  };

  const distinctTimes = [...new Set(allDates)].sort((first, second) => first - second);
  const xTickIndices = [0, Math.floor(distinctTimes.length / 2), distinctTimes.length - 1]
    .filter((value, index, values) => values.indexOf(value) === index);
  const xGridHtml = xTickIndices.map((index) => {
    const date = new Date(distinctTimes[index]);
    const x = getX(date);
    const label = date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    return `<line x1="${x}" y1="${yMin}" x2="${x}" y2="${yMax}" stroke="var(--border, #cbd5e1)" stroke-dasharray="2,4" opacity="0.4" />
      <text x="${x}" y="${yMax + 18}" font-size="10" fill="var(--muted, #64748b)" text-anchor="middle">${escapeSvgText(label)}</text>`;
  }).join('');

  const legendHtml = series.map((item) => `
    <span class="stats-comparison-legend-item" role="listitem">
      <span class="stats-comparison-legend-swatch" style="background: ${item.color};"></span>
      <span>${escapeSvgText(item.metric.name + unitFor(item.metric))}</span>
    </span>
  `).join('');
  const countHtml = series.map((item) => `${escapeSvgText(item.metric.name)}: ${item.data.length} recorded days`).join(' · ');
  const seriesHtml = series.map((item, index) => renderSeries(item, axes[index])).join('');

  return `
    <div class="stats-comparison-legend" role="list" aria-label="Chart series">${legendHtml}</div>
    <div class="stats-comparison-summary muted-text">${countHtml}</div>
    <svg width="100%" height="${height}" viewBox="0 0 ${width} ${height}" style="display: block; overflow: visible;">
      <title>Comparison chart for ${escapeSvgText(primaryMetric.name)} and ${escapeSvgText(comparisonMetric.name)} with separate vertical axes</title>
      ${gridHtml}
      ${xGridHtml}
      ${axisHtml}
      ${seriesHtml}
    </svg>
  `;
}

export function renderSparkline(values, color, { kind = 'quantitative', higherIsBetter = true, rangeStart = null, rangeEnd = null } = {}) {
  const clean = (values || []).map(Number).filter(v => !Number.isNaN(v));
  if (clean.length === 0) {
    return '<span style="font-size: 0.85rem; opacity: 0.6; padding: 4px 0; display: inline-block;">—</span>';
  }

  const width = 192;
  const height = 28;
  const pad = 4;
  const vmin = Math.min(...clean);
  const vmax = Math.max(...clean);

  const toY = (value) => {
    if (clean.length === 1 || vmax === vmin) return height / 2;
    return height - pad - ((value - vmin) / (vmax - vmin)) * (height - pad * 2);
  };

  let lastX = 0;
  let lastY = height / 2;

  if (kind === 'count') {
    const n = clean.length;
    const barGap = 1;
    const available = width - pad * 2;
    const barW = Math.max(2, (available - barGap * (n - 1)) / Math.max(1, n));
    const vmaxLocal = Math.max(1, vmax);
    const rects = [];
    let lastCx = null;
    let lastCy = null;

    for (let i = 0; i < n; i++) {
      const x = pad + i * (barW + barGap);
      const h = (clean[i] / vmaxLocal) * (height - pad * 2);
      const y = height - pad - h;
      if (i === n - 1) {
        lastCx = x + barW / 2;
        lastCy = y;
      }
      rects.push(
        `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${barW.toFixed(2)}" height="${h.toFixed(2)}" rx="1.2" ry="1.2" fill="${color}" opacity="0.85" stroke="rgba(0,0,0,0.22)" stroke-width="${i === n - 1 ? 1 : 0}"/>`
      );
    }

    const lollipop = lastCx !== null && lastCy !== null
      ? `
        <line x1="${lastCx.toFixed(2)}" x2="${lastCx.toFixed(2)}" y1="${lastCy.toFixed(2)}" y2="${pad.toFixed(2)}" stroke="rgba(0,0,0,0.16)" stroke-width="1"/>
        <circle cx="${lastCx.toFixed(2)}" cy="${lastCy.toFixed(2)}" r="2.6" fill="${color}" stroke="white" stroke-width="1.2"/>
      `
      : '';

    return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" preserveAspectRatio="none" aria-hidden="true">${rects.join('')}${lollipop}</svg>`;
  }

  if (kind === 'score') {
    let rs = rangeStart !== null && rangeStart !== undefined ? Number(rangeStart) : Math.round(vmin);
    let re = rangeEnd !== null && rangeEnd !== undefined ? Number(rangeEnd) : Math.round(vmax);
    if (Number.isNaN(rs)) rs = Math.round(vmin);
    if (Number.isNaN(re)) re = Math.round(vmax);
    const span = Math.max(1, re - rs);
    const n = clean.length;
    const gap = 1;
    const available = width - pad * 2;
    const blockW = Math.max(2, (available - gap * (n - 1)) / Math.max(1, n));
    const rects = [];
    let lastCx = null;
    let lastCy = null;
    let lastFill = null;

    for (let i = 0; i < n; i++) {
      const x = pad + i * (blockW + gap);
      const tHeight = Math.min(1, Math.max(0, (clean[i] - rs) / span));
      const tColor = higherIsBetter ? tHeight : 1 - tHeight;
      const r = Math.round(220 * (1 - tColor) + 40 * tColor);
      const g = Math.round(60 * (1 - tColor) + 180 * tColor);
      const b = Math.round(70 * (1 - tColor) + 80 * tColor);
      const fill = `rgb(${r},${g},${b})`;
      const h = Math.max(2, tHeight * (height - pad * 2));
      const y = height - pad - h;
      if (i === n - 1) {
        lastCx = x + blockW / 2;
        lastCy = y;
        lastFill = fill;
      }
      rects.push(
        `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${blockW.toFixed(2)}" height="${h.toFixed(2)}" rx="2" ry="2" fill="${fill}" opacity="0.95" stroke="rgba(0,0,0,0.22)" stroke-width="${i === n - 1 ? 1 : 0}"/>`
      );
    }

    const lollipop = lastCx !== null && lastCy !== null
      ? `
        <line x1="${lastCx.toFixed(2)}" x2="${lastCx.toFixed(2)}" y1="${lastCy.toFixed(2)}" y2="${pad.toFixed(2)}" stroke="rgba(0,0,0,0.16)" stroke-width="1"/>
        <circle cx="${lastCx.toFixed(2)}" cy="${lastCy.toFixed(2)}" r="2.6" fill="${lastFill || color}" stroke="white" stroke-width="1.2"/>
      `
      : '';

    return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" preserveAspectRatio="none" aria-hidden="true">${rects.join('')}${lollipop}</svg>`;
  }

  let points = '';
  if (clean.length === 1 || vmax === vmin) {
    points = `${pad},${height / 2} ${width - pad},${height / 2}`;
    lastX = width - pad;
    lastY = height / 2;
  } else {
    const step = (width - pad * 2) / (clean.length - 1);
    points = clean.map((value, index) => {
      const x = pad + index * step;
      const y = toY(value);
      lastX = x;
      lastY = y;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    }).join(' ');
  }

  return `
    <svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" preserveAspectRatio="none" aria-hidden="true">
      <line x1="${lastX.toFixed(2)}" x2="${lastX.toFixed(2)}" y1="${lastY.toFixed(2)}" y2="${pad.toFixed(2)}" stroke="rgba(0,0,0,0.16)" stroke-width="1"/>
      <polyline fill="none" stroke="${color}" stroke-width="2" points="${points}" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="${lastX.toFixed(2)}" cy="${lastY.toFixed(2)}" r="2.6" fill="${color}" stroke="white" stroke-width="1.2"/>
    </svg>
  `;
}
