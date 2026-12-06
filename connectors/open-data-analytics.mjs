// Pure Web-standard deterministic series statistics, period alignment, correlation, and finance scenario math.

export const NON_CAUSATION_CAVEAT =
  'Statistical correlation measures linear co-movement over the aligned sample window and does not establish causation or predictive validity.';

export const NON_ADVICE_FINANCE_CAVEAT =
  'Deterministic mathematical scenario only; not financial, credit, mortgage, or investment advice. Verify regulated lender and MAS terms independently.';

export const OPEN_DATA_ANALYTICS_LIMITS = Object.freeze({
  maxPoints: 10_000,
  maxSparklinePoints: 64,
  maxStressRates: 24,
  maxTermYears: 50,
});

const SPARK_BLOCKS = '▁▂▃▄▅▆▇█';
const MONTH_MAP = Object.freeze({
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
});

function analyticsError(code, message) {
  return Object.assign(new Error(message), { code });
}

function round6(value) {
  return Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;
}

function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function validateNumericArray(values, label = 'values') {
  if (!Array.isArray(values) || values.length === 0 || values.length > OPEN_DATA_ANALYTICS_LIMITS.maxPoints) {
    throw analyticsError('ANALYTICS_INVALID_SERIES', `${label} must contain 1..${OPEN_DATA_ANALYTICS_LIMITS.maxPoints} numbers`);
  }
  const clean = [];
  for (let i = 0; i < values.length; i += 1) {
    const n = values[i];
    if (typeof n !== 'number' || !Number.isFinite(n)) {
      throw analyticsError('ANALYTICS_INVALID_SERIES', `${label}[${i}] must be a finite number`);
    }
    clean.push(Object.is(n, -0) ? 0 : n);
  }
  return clean;
}

function quantileSorted(sorted, q) {
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  return sorted[base + 1] !== undefined
    ? sorted[base] + rest * (sorted[base + 1] - sorted[base])
    : sorted[base];
}

export function summarizeNumericSeries(values) {
  const clean = validateNumericArray(values);
  const sorted = [...clean].sort((a, b) => a - b);
  const count = clean.length;
  let sum = 0;
  for (const n of clean) sum += n;
  const mean = sum / count;
  let sqDiff = 0;
  for (const n of clean) sqDiff += (n - mean) ** 2;
  const stdDev = Math.sqrt(sqDiff / count);

  return {
    count,
    min: sorted[0],
    max: sorted[count - 1],
    sum: round6(sum),
    mean: round6(mean),
    median: round6(quantileSorted(sorted, 0.5)),
    p25: round6(quantileSorted(sorted, 0.25)),
    p75: round6(quantileSorted(sorted, 0.75)),
    stdDev: round6(stdDev),
  };
}

export function renderSparkline(values, { maxPoints = 32 } = {}) {
  const clean = validateNumericArray(values);
  const cap = Number.isSafeInteger(maxPoints) && maxPoints >= 1 && maxPoints <= OPEN_DATA_ANALYTICS_LIMITS.maxSparklinePoints
    ? maxPoints
    : 32;
  const sampled = clean.length <= cap
    ? clean
    : Array.from({ length: cap }, (_, i) => clean[Math.min(clean.length - 1, Math.floor((i * clean.length) / cap))]);
  let min = sampled[0];
  let max = sampled[0];
  for (const v of sampled) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (max === min) return SPARK_BLOCKS[3].repeat(sampled.length);
  return sampled
    .map(v => SPARK_BLOCKS[Math.min(7, Math.max(0, Math.round(((v - min) / (max - min)) * 7)))])
    .join('');
}

export function normalizeCalendarPeriod(rawPeriod, targetFrequency = 'monthly') {
  if (!['monthly', 'quarterly', 'annual'].includes(targetFrequency)) {
    throw analyticsError('ANALYTICS_INVALID_FREQUENCY', 'targetFrequency must be monthly, quarterly, or annual');
  }
  if (typeof rawPeriod !== 'string' || !rawPeriod.trim()) {
    throw analyticsError('ANALYTICS_INVALID_PERIOD', 'Period must be a non-empty string');
  }
  const s = rawPeriod.trim();
  let year = null;
  let month = null;
  let quarter = null;

  let m = /^(\d{4})$/.exec(s);
  if (m) {
    year = Number(m[1]);
  } else if ((m = /^(\d{4})[-/\s]?(?:Q([1-4])|([1-4])Q)$/i.exec(s))) {
    year = Number(m[1]);
    quarter = Number(m[2] ?? m[3]);
  } else if ((m = /^(\d{4})[-/](0[1-9]|1[0-2])(?:[-/](?:0[1-9]|[12]\d|3[01]))?$/.exec(s))) {
    year = Number(m[1]);
    month = Number(m[2]);
  } else if ((m = /^(\d{4})\s+([A-Za-z]{3})$/.exec(s))) {
    const mon = MONTH_MAP[m[2].toLowerCase()];
    if (mon) {
      year = Number(m[1]);
      month = mon;
    }
  }
  if (!year || year < 1900 || year > 2200) {
    throw analyticsError('ANALYTICS_INVALID_PERIOD', `Unrecognized calendar period: "${rawPeriod}"`);
  }

  if (targetFrequency === 'annual') {
    return String(year);
  }
  if (targetFrequency === 'quarterly') {
    const q = quarter ?? (month ? Math.ceil(month / 3) : null);
    if (!q) throw analyticsError('ANALYTICS_PERIOD_TOO_COARSE', `Cannot refine annual period "${rawPeriod}" to quarterly`);
    return `${year}-Q${q}`;
  }
  if (!month) {
    throw analyticsError('ANALYTICS_PERIOD_TOO_COARSE', `Cannot refine non-monthly period "${rawPeriod}" to monthly`);
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

function aggregateByPeriod(points, frequency, aggregation) {
  if (!Array.isArray(points) || points.length === 0 || points.length > OPEN_DATA_ANALYTICS_LIMITS.maxPoints) {
    throw analyticsError('ANALYTICS_INVALID_SERIES', 'Series must contain 1..10000 {period, value} observations');
  }
  const buckets = new Map();
  for (let i = 0; i < points.length; i += 1) {
    const row = points[i];
    if (!row || typeof row !== 'object' || typeof row.value !== 'number' || !Number.isFinite(row.value)) {
      throw analyticsError('ANALYTICS_INVALID_SERIES', `Invalid {period, value} observation at index ${i}`);
    }
    const key = normalizeCalendarPeriod(row.period, frequency);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = [];
      buckets.set(key, bucket);
    }
    bucket.push(row.value);
  }
  const result = new Map();
  for (const [period, vals] of [...buckets.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const sum = vals.reduce((acc, n) => acc + n, 0);
    result.set(period, round6(aggregation === 'sum' ? sum : sum / vals.length));
  }
  return result;
}

export function alignNumericSeries(seriesA, seriesB, { frequency = 'monthly', aggregation = 'mean' } = {}) {
  if (!['mean', 'sum'].includes(aggregation)) {
    throw analyticsError('ANALYTICS_INVALID_AGGREGATION', 'aggregation must be mean or sum');
  }
  const mapA = aggregateByPeriod(seriesA, frequency, aggregation);
  const mapB = aggregateByPeriod(seriesB, frequency, aggregation);
  const aligned = [];
  for (const [period, a] of mapA.entries()) {
    if (mapB.has(period)) {
      aligned.push({ period, a, b: mapB.get(period) });
    }
  }
  const allPeriods = new Set([...mapA.keys(), ...mapB.keys()]);
  return {
    frequency,
    aggregation,
    count: aligned.length,
    droppedCount: allPeriods.size - aligned.length,
    periods: aligned.map(r => r.period),
    aligned,
  };
}

export function deriveSeriesChanges(points, { frequency = 'monthly', aggregation = 'mean' } = {}) {
  const map = aggregateByPeriod(points, frequency, aggregation);
  const entries = [...map.entries()];
  const yoyLag = frequency === 'monthly' ? 12 : frequency === 'quarterly' ? 4 : 1;
  let netTotal = 0;

  const derived = entries.map(([period, value], idx) => {
    netTotal += value;
    const prev = idx > 0 ? entries[idx - 1][1] : null;
    const yoyBase = idx >= yoyLag ? entries[idx - yoyLag][1] : null;
    const periodDelta = prev === null ? null : round6(value - prev);
    const periodPct = prev === null || prev === 0 ? null : round6(((value - prev) / Math.abs(prev)) * 100);
    const yoyDelta = yoyBase === null ? null : round6(value - yoyBase);
    const yoyPct = yoyBase === null || yoyBase === 0 ? null : round6(((value - yoyBase) / Math.abs(yoyBase)) * 100);
    return { period, value, periodDelta, periodPct, yoyDelta, yoyPct };
  });

  return {
    frequency,
    count: derived.length,
    netTotal: round6(netTotal),
    latest: derived[derived.length - 1] ?? null,
    points: derived,
  };
}

export function deriveCategoryShares(items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 500) {
    throw analyticsError('ANALYTICS_INVALID_SHARES', 'items must contain 1..500 {label, value} rows');
  }
  let total = 0;
  for (const item of items) {
    if (!item || typeof item.label !== 'string' || !item.label.trim() || typeof item.value !== 'number' || !Number.isFinite(item.value) || item.value < 0) {
      throw analyticsError('ANALYTICS_INVALID_SHARES', 'Each share item requires a non-empty label and non-negative finite value');
    }
    total += item.value;
  }
  return {
    total: round6(total),
    shares: items.map(item => ({
      label: item.label.trim(),
      value: round6(item.value),
      sharePct: total === 0 ? 0 : round6((item.value / total) * 100),
    })),
  };
}

export function pearsonCorrelation(valuesA, valuesB) {
  const a = validateNumericArray(valuesA, 'valuesA');
  const b = validateNumericArray(valuesB, 'valuesB');
  if (a.length !== b.length) {
    throw analyticsError('ANALYTICS_LENGTH_MISMATCH', 'valuesA and valuesB must have equal length');
  }
  if (a.length < 2) {
    return { sampleSize: a.length, r: null, caveat: NON_CAUSATION_CAVEAT };
  }
  const n = a.length;
  const meanA = a.reduce((s, x) => s + x, 0) / n;
  const meanB = b.reduce((s, x) => s + x, 0) / n;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i += 1) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const denom = Math.sqrt(denA * denB);
  const r = denom === 0 ? null : round6(Math.max(-1, Math.min(1, num / denom)));
  return { sampleSize: n, r, caveat: NON_CAUSATION_CAVEAT };
}

export function calculateAmortisation({ principal, annualRatePct, years, paymentsPerYear = 12 }) {
  if (typeof principal !== 'number' || !Number.isFinite(principal) || principal <= 0 || principal > 1e12) {
    throw analyticsError('FINANCE_INVALID_PRINCIPAL', 'principal must be a positive finite number <= 1e12');
  }
  if (typeof annualRatePct !== 'number' || !Number.isFinite(annualRatePct) || annualRatePct < 0 || annualRatePct > 100) {
    throw analyticsError('FINANCE_INVALID_RATE', 'annualRatePct must be between 0 and 100');
  }
  if (!Number.isFinite(years) || years <= 0 || years > OPEN_DATA_ANALYTICS_LIMITS.maxTermYears) {
    throw analyticsError('FINANCE_INVALID_TERM', `years must be between 0 and ${OPEN_DATA_ANALYTICS_LIMITS.maxTermYears}`);
  }
  if (!Number.isSafeInteger(paymentsPerYear) || paymentsPerYear < 1 || paymentsPerYear > 365) {
    throw analyticsError('FINANCE_INVALID_FREQUENCY', 'paymentsPerYear must be an integer 1..365');
  }

  const totalPayments = Math.max(1, Math.round(years * paymentsPerYear));
  const periodicRate = (annualRatePct / 100) / paymentsPerYear;
  const periodicPayment = periodicRate === 0
    ? principal / totalPayments
    : (principal * periodicRate) / (1 - ((1 + periodicRate) ** -totalPayments));
  const totalPaid = periodicPayment * totalPayments;
  const totalInterest = Math.max(0, totalPaid - principal);

  return {
    principal: round2(principal),
    annualRatePct: round6(annualRatePct),
    years: round6(years),
    paymentsPerYear,
    totalPayments,
    periodicPayment: round2(periodicPayment),
    totalPaid: round2(totalPaid),
    totalInterest: round2(totalInterest),
    interestToPrincipalRatio: round6(totalInterest / principal),
    caveat: NON_ADVICE_FINANCE_CAVEAT,
  };
}

export function stressTestRates({ principal, years, ratesPct, paymentsPerYear = 12 }) {
  if (!Array.isArray(ratesPct) || ratesPct.length === 0 || ratesPct.length > OPEN_DATA_ANALYTICS_LIMITS.maxStressRates) {
    throw analyticsError('FINANCE_INVALID_STRESS_RATES', `ratesPct must contain 1..${OPEN_DATA_ANALYTICS_LIMITS.maxStressRates} rates`);
  }
  const scenarios = ratesPct.map(rate => calculateAmortisation({
    principal,
    annualRatePct: rate,
    years,
    paymentsPerYear,
  }));
  const baseline = scenarios[0];
  return {
    principal: baseline.principal,
    years: baseline.years,
    paymentsPerYear,
    baselineRatePct: baseline.annualRatePct,
    baselinePeriodicPayment: baseline.periodicPayment,
    scenarios: scenarios.map(sc => ({
      annualRatePct: sc.annualRatePct,
      periodicPayment: sc.periodicPayment,
      deltaPeriodicPayment: round2(sc.periodicPayment - baseline.periodicPayment),
      totalInterest: sc.totalInterest,
      deltaTotalInterest: round2(sc.totalInterest - baseline.totalInterest),
    })),
    caveat: NON_ADVICE_FINANCE_CAVEAT,
  };
}

export function calculateRepaymentHeadroom({
  grossMonthlyIncome,
  existingMonthlyDebt = 0,
  proposedMonthlyPayment = 0,
  msrCapPct = 30,
  tdsrCapPct = 55,
}) {
  if (typeof grossMonthlyIncome !== 'number' || !Number.isFinite(grossMonthlyIncome) || grossMonthlyIncome <= 0) {
    throw analyticsError('FINANCE_INVALID_INCOME', 'grossMonthlyIncome must be a positive finite number');
  }
  for (const [label, val] of [['existingMonthlyDebt', existingMonthlyDebt], ['proposedMonthlyPayment', proposedMonthlyPayment]]) {
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
      throw analyticsError('FINANCE_INVALID_DEBT', `${label} must be a non-negative finite number`);
    }
  }
  if (typeof msrCapPct !== 'number' || msrCapPct <= 0 || msrCapPct > 100 || typeof tdsrCapPct !== 'number' || tdsrCapPct <= 0 || tdsrCapPct > 100) {
    throw analyticsError('FINANCE_INVALID_CAP', 'msrCapPct and tdsrCapPct must be in (0, 100]');
  }

  const totalMonthlyDebt = existingMonthlyDebt + proposedMonthlyPayment;
  const msrRatioPct = round2((proposedMonthlyPayment / grossMonthlyIncome) * 100);
  const tdsrRatioPct = round2((totalMonthlyDebt / grossMonthlyIncome) * 100);
  const maxMsrPayment = round2((grossMonthlyIncome * msrCapPct) / 100);
  const maxTdsrTotalDebt = round2((grossMonthlyIncome * tdsrCapPct) / 100);
  const remainingMonthlyHeadroom = round2(maxTdsrTotalDebt - totalMonthlyDebt);

  return {
    grossMonthlyIncome: round2(grossMonthlyIncome),
    existingMonthlyDebt: round2(existingMonthlyDebt),
    proposedMonthlyPayment: round2(proposedMonthlyPayment),
    totalMonthlyDebt: round2(totalMonthlyDebt),
    msrCapPct,
    tdsrCapPct,
    msrRatioPct,
    tdsrRatioPct,
    withinMsr: msrRatioPct <= msrCapPct,
    withinTdsr: tdsrRatioPct <= tdsrCapPct,
    maxMsrPayment,
    maxTdsrTotalDebt,
    remainingMonthlyHeadroom,
    caveat: NON_ADVICE_FINANCE_CAVEAT,
  };
}
