export const NON_CAUSATION_CAVEAT: string;
export const NON_ADVICE_FINANCE_CAVEAT: string;

export const OPEN_DATA_ANALYTICS_LIMITS: Readonly<{
  maxPoints: 10000;
  maxSparklinePoints: 64;
  maxStressRates: 24;
  maxTermYears: 50;
}>;

export interface SeriesSummary {
  count: number;
  min: number;
  max: number;
  sum: number;
  mean: number;
  median: number;
  p25: number;
  p75: number;
  stdDev: number;
}

export interface PeriodValuePoint {
  period: string;
  value: number;
}

export interface AlignedSeriesResult {
  frequency: 'monthly' | 'quarterly' | 'annual';
  aggregation: 'mean' | 'sum';
  count: number;
  droppedCount: number;
  periods: string[];
  aligned: Array<{ period: string; a: number; b: number }>;
}

export interface DerivedSeriesPoint {
  period: string;
  value: number;
  periodDelta: number | null;
  periodPct: number | null;
  yoyDelta: number | null;
  yoyPct: number | null;
}

export interface DerivedSeriesResult {
  frequency: 'monthly' | 'quarterly' | 'annual';
  count: number;
  netTotal: number;
  latest: DerivedSeriesPoint | null;
  points: DerivedSeriesPoint[];
}

export interface AmortisationResult {
  principal: number;
  annualRatePct: number;
  years: number;
  paymentsPerYear: number;
  totalPayments: number;
  periodicPayment: number;
  totalPaid: number;
  totalInterest: number;
  interestToPrincipalRatio: number;
  caveat: string;
}

export function summarizeNumericSeries(values: readonly number[]): SeriesSummary;
export function renderSparkline(values: readonly number[], options?: { maxPoints?: number }): string;
export function normalizeCalendarPeriod(
  rawPeriod: string,
  targetFrequency?: 'monthly' | 'quarterly' | 'annual',
): string;
export function alignNumericSeries(
  seriesA: readonly PeriodValuePoint[],
  seriesB: readonly PeriodValuePoint[],
  options?: { frequency?: 'monthly' | 'quarterly' | 'annual'; aggregation?: 'mean' | 'sum' },
): AlignedSeriesResult;
export function deriveSeriesChanges(
  points: readonly PeriodValuePoint[],
  options?: { frequency?: 'monthly' | 'quarterly' | 'annual'; aggregation?: 'mean' | 'sum' },
): DerivedSeriesResult;
export function deriveCategoryShares(
  items: ReadonlyArray<{ label: string; value: number }>,
): { total: number; shares: Array<{ label: string; value: number; sharePct: number }> };
export function pearsonCorrelation(
  valuesA: readonly number[],
  valuesB: readonly number[],
): { sampleSize: number; r: number | null; caveat: string };
export function calculateAmortisation(input: {
  principal: number;
  annualRatePct: number;
  years: number;
  paymentsPerYear?: number;
}): AmortisationResult;
export function stressTestRates(input: {
  principal: number;
  years: number;
  ratesPct: readonly number[];
  paymentsPerYear?: number;
}): {
  principal: number;
  years: number;
  paymentsPerYear: number;
  baselineRatePct: number;
  baselinePeriodicPayment: number;
  scenarios: Array<{
    annualRatePct: number;
    periodicPayment: number;
    deltaPeriodicPayment: number;
    totalInterest: number;
    deltaTotalInterest: number;
  }>;
  caveat: string;
};
export function calculateRepaymentHeadroom(input: {
  grossMonthlyIncome: number;
  existingMonthlyDebt?: number;
  proposedMonthlyPayment?: number;
  msrCapPct?: number;
  tdsrCapPct?: number;
}): {
  grossMonthlyIncome: number;
  existingMonthlyDebt: number;
  proposedMonthlyPayment: number;
  totalMonthlyDebt: number;
  msrCapPct: number;
  tdsrCapPct: number;
  msrRatioPct: number;
  tdsrRatioPct: number;
  withinMsr: boolean;
  withinTdsr: boolean;
  maxMsrPayment: number;
  maxTdsrTotalDebt: number;
  remainingMonthlyHeadroom: number;
  caveat: string;
};
