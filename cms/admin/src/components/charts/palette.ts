import { brand } from '../../theme';

/**
 * Chart colours. Categorical slots 1–3 of the reference palette (blue, orange, aqua), validated
 * for colour-blind separation; three of its light-mode slots sit under 3:1 on white, so every chart
 * ships a table view and visible values (the "relief rule").
 */
export const SERIES = ['#257de0', '#f47230', '#00b894'] as const;
/** A fourth identity, and "Other". */
export const NEUTRAL = '#9aa3b2';
export const SURFACE = '#ffffff';
export const GRID = brand.ink100;
export const AXIS_TEXT = brand.ink500;
export const INK = brand.navy;

/** 0, a middle tick and a round maximum for a count axis. */
export function niceTicks(max: number): number[] {
  if (max <= 4) return Array.from({ length: Math.max(max, 1) + 1 }, (_, i) => i);
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000].find((s) => max / s <= 4) ?? Math.ceil(max / 4);
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: top / step + 1 }, (_, i) => i * step);
}
