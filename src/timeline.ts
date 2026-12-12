import {minutes, type Item} from './domain';
import {HOUR_MIN} from './prefs';

/** Height of a collapsed hour range on the timeline. */
export const FOLD_HEIGHT = 30;
export const DAY = 24 * 60;
export const NEXT_MORNING = 3 * 60;

export type Fold = {start: number; end: number; folded: boolean};

/**
 * Maps minutes of a day to pixels and back, including a collapsed range.
 * Everything that places or reads a position on the timeline uses this, so a
 * card dropped at a point is saved at the time drawn at that point.
 */
export function makeScale(requested: number, fold: Fold, nextMorningOpen = false, viewportHeight = 0) {
  const active = fold.folded && fold.start < fold.end;
  const fs = fold.start * 60, fe = fold.end * 60;
  const lastMinute = DAY + (nextMorningOpen ? NEXT_MORNING : 0);
  const hours = (lastMinute - (active ? fe - fs : 0)) / 60;
  const foldedHeight = !hours ? Math.max(FOLD_HEIGHT, viewportHeight) : FOLD_HEIGHT;
  // Only the effective scale depends on the window. Preserve the user's zoom for smaller windows.
  const minHourHeight = Math.max(HOUR_MIN, hours ? (viewportHeight - (active ? foldedHeight : 0)) / hours : 0);
  const hourHeight = Math.max(requested, minHourHeight), ppm = hourHeight / 60;
  const y = (m: number) => {
    if (!active || m <= fs) return m * ppm;
    if (m >= fe) return fs * ppm + foldedHeight + (m - fe) * ppm;
    return fs * ppm + ((m - fs) / (fe - fs)) * foldedHeight;
  };
  const minute = (py: number) => {
    if (!active || py <= fs * ppm) return Math.max(0, py / ppm);
    if (py < fs * ppm + foldedHeight) return fe;
    return fe + (py - fs * ppm - foldedHeight) / ppm;
  };
  /** Visible part of an interval, or null when the fold hides all of it. */
  const visible = (start: number, end: number) => {
    if (!active) return {start, end};
    const s = start >= fs && start < fe ? fe : start;
    const e = end > fs && end <= fe ? fs : end;
    if (start >= fs && end <= fe) return null;
    return s < e ? {start: s, end: e} : null;
  };
  return {active, fs, fe, hourHeight, minHourHeight, y, minute, visible, nextMorningOpen, lastMinute, height: Math.max(viewportHeight, y(lastMinute))};
}

export type Scale = ReturnType<typeof makeScale>;

export const snap = (m: number, step = 15) => Math.round(m / step) * step;

export function inFold(item: Item, fold: Fold) {
  if (!item.time || !fold.folded) return false;
  const start = minutes(item.time), end = start + item.duration;
  return start < fold.end * 60 && end > fold.start * 60;
}
