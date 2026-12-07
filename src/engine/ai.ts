/**
 * AI adoption curve shared by the sample data and the simulator.
 *
 * Adoption follows an S-curve (logistic) in months relative to the as-of month:
 * ~12 % today, ~35 % in a year, ~63 % in two years at baseline speed, levelling off at 85 %.
 * `acceleration` stretches time: 2 means the CoE gets there twice as fast.
 */
export const AI_ADOPTION_CAP = 0.85;
const STEEPNESS = 0.12;
const MIDPOINT = 15; // months from as-of where adoption reaches half the cap

export function aiAdoption(monthsFromAsOf: number, acceleration = 1): number {
  const t = monthsFromAsOf * acceleration;
  return AI_ADOPTION_CAP / (1 + Math.exp(-STEEPNESS * (t - MIDPOINT)));
}

/** Monthly productive recruiter hours per FTE (after leave, meetings, admin). */
export const PRODUCTIVE_HOURS = 130;
/** Utilisation above this level is unsustainable: quality and time-to-fill degrade. */
export const SUSTAINABLE_UTIL = 0.85;

/** Time-to-fill grows once utilisation passes the sustainable level; AI shortens cycle time. */
export function timeToFill(base: number, utilization: number, aiCeiling: number, adoption: number): number {
  const overload = Math.max(0, utilization - SUSTAINABLE_UTIL);
  return base * (1 + 2.5 * overload) * (1 - 0.3 * aiCeiling * adoption);
}
