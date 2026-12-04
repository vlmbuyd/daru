import {minutes, type Item} from './domain';

/** Height of a collapsed hour range on the timeline. */
export const FOLD_HEIGHT = 30;

export type Fold = {start: number; end: number; folded: boolean};

/**
 * Maps minutes of a day to pixels and back, including a collapsed range.
 * Everything that places or reads a position on the timeline uses this, so a
 * card dropped at a point is saved at the time drawn at that point.
 */
export function makeScale(hourHeight: number, fold: Fold) {
  const active = fold.folded && fold.start < fold.end;
  const fs = fold.start * 60, fe = fold.end * 60, ppm = hourHeight / 60;
  const y = (m: number) => {
    if (!active || m <= fs) return m * ppm;
    if (m >= fe) return fs * ppm + FOLD_HEIGHT + (m - fe) * ppm;
    return fs * ppm + ((m - fs) / (fe - fs)) * FOLD_HEIGHT;
  };
  const minute = (py: number) => {
    if (!active || py <= fs * ppm) return Math.max(0, py / ppm);
    if (py < fs * ppm + FOLD_HEIGHT) return fe;
    return fe + (py - fs * ppm - FOLD_HEIGHT) / ppm;
  };
  /** Visible part of an interval, or null when the fold hides all of it. */
  const visible = (start: number, end: number) => {
    if (!active) return {start, end};
    const s = start > fs && start < fe ? fe : start;
    const e = end > fs && end < fe ? fs : end;
    if (start >= fs && end <= fe) return null;
    return s < e ? {start: s, end: e} : null;
  };
  return {active, fs, fe, hourHeight, y, minute, visible, height: y(1440)};
}

export type Scale = ReturnType<typeof makeScale>;

export const snap = (m: number, step = 15) => Math.round(m / step) * step;

export function inFold(item: Item, fold: Fold) {
  if (!item.time || !fold.folded) return false;
  const start = minutes(item.time), end = start + item.duration;
  return start < fold.end * 60 && end > fold.start * 60;
}
