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
  const idx = raw.map((r) => r / norm);
  // Keep only as much of the pattern as stands out from noise: with a few noisy years, a random
  // dip in one June would otherwise be forecast to repeat every June (James–Stein-style shrinkage).
  const within = ratios.flatMap((r) => (r.length > 1 ? r.map((v) => (v - mean(r)) ** 2) : []));
  const dof = ratios.reduce((a, r) => a + Math.max(0, r.length - 1), 0);
  const perIndexNoise = dof ? within.reduce((a, b) => a + b, 0) / dof / (ys.length / 12) / norm ** 2 : 0;
  const signal = mean(idx.map((v) => (v - 1) ** 2));
  const keep = signal > 0 ? Math.min(1, Math.max(0, 1 - perIndexNoise / signal)) : 0;
  return idx.map((v) => 1 + keep * (v - 1));
}

const TREND_WINDOW = 24; // months the trend is fitted on: recent behaviour matters most
const RECENT = 6; // months that anchor the starting level

export function forecastSeries(ys: number[], months: Month[], futureMonths: Month[]): Forecast {
  const seasonal = seasonalIndices(ys, months);
  const deseason = ys.map((y, i) => y / seasonal[monthIndex(months[i])]);
  const n = ys.length;
  const window = deseason.slice(-TREND_WINDOW);
  const w = window.length;
  const fit = linearFit(window);
  const residuals = window.map((y, i) => y - (fit.intercept + fit.slope * i));
  const sigma = Math.sqrt(residuals.reduce((a, r) => a + r * r, 0) / Math.max(1, w - 2));

  // Start from the fitted line, corrected by how far the latest months sit off it.
  const recentOffset = mean(residuals.slice(-RECENT));
  let slope = fit.slope * Math.min(1, w / TREND_WINDOW); // short history → trust the trend less
  let last = fit.intercept + fit.slope * (w - 1) + recentOffset;
  // A step change (recent months well off the line) breaks the straight-line story:
  // follow the latest months' own, gentler trend instead of extrapolating the old one.
  const tail = window.slice(-RECENT);
  const tailMean = mean(tail);
  const lineEnd = fit.intercept + fit.slope * (w - 1);
  if (w >= RECENT + 3 && (Math.abs(recentOffset) > sigma || Math.abs(lineEnd - tailMean) > 0.3 * Math.abs(tailMean))) {
    slope = 0.5 * linearFit(tail).slope;
    last = tailMean + slope * ((RECENT - 1) / 2);
  }
  const anchor = Math.max(0, last);

  const meanOut: number[] = [];
  const sdOut: number[] = [];
  let dampedSteps = 0;
  futureMonths.forEach((m, k) => {
    const h = k + 1;
    dampedSteps += Math.pow(DAMPING, h);
    // Bounded so a steep trend can't forecast demand vanishing or tripling.
    const level = Math.min(2 * anchor, Math.max(0.5 * anchor, last + slope * dampedSteps));
    const s = seasonal[monthIndex(m)];
    meanOut.push(level * s);
    // Uncertainty grows with horizon (random-walk-like) plus trend-estimate error.
    sdOut.push(sigma * s * Math.sqrt(1 + h * 0.12 + (h * h) / (n * n)));
  });
  return { mean: meanOut, sd: sdOut, seasonal, slopePerMonth: slope };
}
