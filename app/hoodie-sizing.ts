import type { DraftProject, FittingBase } from './pattern-engine';

export const HOODIE_US_SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL'] as const;
export type HoodieSize = typeof HOODIE_US_SIZES[number];
export const HOODIE_BLOCK_SIZE = 'L' satisfies HoodieSize;
export type HoodieFit = DraftProject['fit'];
export type HoodieSelection = { base: FittingBase; size: HoodieSize; fit: HoodieFit };
type Measurements = Pick<DraftProject, 'chest' | 'length' | 'sleeve'>;
const CM_PER_INCH = 2.54;
export const DEFAULT_HOODIE: HoodieSelection = {base:'male',size:HOODIE_BLOCK_SIZE,fit:'standard'};

// Finished garment targets, in inches, from each US Large block. Chest is
// measured flat, body from high shoulder to hem, sleeve from shoulder to cuff.
const large = {male:[24,27.75,24.25],female:[22.75,26,22.5]} as const;

export function hoodieMeasurements(base: FittingBase, size: HoodieSize, fit: HoodieFit): Measurements {
  const steps = HOODIE_US_SIZES.indexOf(size) - HOODIE_US_SIZES.indexOf(HOODIE_BLOCK_SIZE);
  let [width, length, sleeve]:[number,number,number] = [...large[base]];
  width += steps * (steps > 0 ? 1.75 : 1.5);
  length += steps * .75;
  sleeve += steps * .5;
  if (fit === 'oversized') {
    width += 2.75;
    length += .25;
    sleeve -= .5;
  }
  const cm = (inches: number) => Math.round(inches * CM_PER_INCH * 100) / 100;
  return { chest: cm(width * 2), length: cm(length), sleeve: cm(sleeve) };
}

export function isHoodieSelection(value:unknown):value is HoodieSelection {
  if (!value || typeof value !== 'object') return false;
  const {base,size,fit} = value as HoodieSelection;
  return (base === 'male' || base === 'female') && HOODIE_US_SIZES.includes(size)
    && (fit === 'standard' || fit === 'oversized');
}

export function getHoodieSize(draft: DraftProject) {
  return HOODIE_US_SIZES.find(size => {
    const target = hoodieMeasurements(draft.base, size, draft.fit);
    return draft.chest === target.chest && draft.length === target.length && draft.sleeve === target.sleeve;
  });
}

export const hoodieInches = (cm: number) => Number((cm / CM_PER_INCH).toFixed(2));
