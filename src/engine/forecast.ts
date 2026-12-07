/**
 * Time-series forecast: multiplicative seasonality + damped linear trend.
 *
 * 1. Fit a straight line to the history and take each calendar month's average ratio to it
 *    (needs ≥ 24 months; with less history the series is treated as non-seasonal).
 * 2. De-seasonalise, re-fit the trend, and project it with damping so long horizons don't run away.
 * 3. The residual spread gives a standard deviation that widens with the horizon.
 */
import type { Month } from '../types';
import { linearFit, mean, monthIndex } from './util';

export interface Forecast {
  mean: number[];
  sd: number[];
  seasonal: number[]; // 12 indices by calendar month, mean 1
  slopePerMonth: number;
}

const DAMPING = 0.97;

export function seasonalIndices(ys: number[], months: Month[]): number[] {
  if (ys.length < 24) return Array(12).fill(1);
  const { slope, intercept } = linearFit(ys);
  const ratios: number[][] = Array.from({ length: 12 }, () => []);
  ys.forEach((y, i) => {
    const fitted = intercept + slope * i;
    if (fitted > 0) ratios[monthIndex(months[i])].push(y / fitted);
  });
  const raw = ratios.map((r) => (r.length ? mean(r) : 1));
  const norm = mean(raw);
  return raw.map((r) => r / norm);
}

export function forecastSeries(ys: number[], months: Month[], futureMonths: Month[]): Forecast {
  const seasonal = seasonalIndices(ys, months);
  const deseason = ys.map((y, i) => y / seasonal[monthIndex(months[i])]);
  const { slope, intercept } = linearFit(deseason);
  const n = ys.length;
  const residuals = deseason.map((y, i) => y - (intercept + slope * i));
  const sigma = Math.sqrt(residuals.reduce((a, r) => a + r * r, 0) / Math.max(1, n - 2));
  const last = intercept + slope * (n - 1);

  const meanOut: number[] = [];
  const sdOut: number[] = [];
  let dampedSteps = 0;
  futureMonths.forEach((m, k) => {
    const h = k + 1;
    dampedSteps += Math.pow(DAMPING, h);
    const level = Math.max(0, last + slope * dampedSteps);
    const s = seasonal[monthIndex(m)];
    meanOut.push(level * s);
    // Uncertainty grows with horizon (random-walk-like) plus trend-estimate error.
    sdOut.push(sigma * s * Math.sqrt(1 + h * 0.12 + (h * h) / (n * n)));
  });
  return { mean: meanOut, sd: sdOut, seasonal, slopePerMonth: slope };
}
