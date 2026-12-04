import {categories, previousDefaults, taskFilters, type CategoryColors, type TaskFilter} from './domain';

/** Per-viewer view preferences. Records never live here. */
export type GroupBy = '목록' | '태그' | '우선순위';
export type Prefs = {
  hourHeight: number;
  foldStart: number;
  foldEnd: number;
  folded: boolean;
  panelOpen: boolean;
  groupBy: GroupBy;
  filter: TaskFilter;
  palette: CategoryColors;
};

const KEY = 'daru.preview.prefs.v1';
export const HOUR_MIN = 28;
export const HOUR_MAX = 160;

export function defaultPrefs(): Prefs {
  const wide = typeof window === 'undefined' || (window.innerWidth || 1200) > 900;
  return {hourHeight: 52, foldStart: 0, foldEnd: 7, folded: false, panelOpen: wide, groupBy: '목록', filter: '전체', palette: {...categories}};
}

export function loadPrefs(): Prefs {
  const base = defaultPrefs();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    const next = {...base};
    if (Number.isFinite(saved.hourHeight)) next.hourHeight = Math.min(HOUR_MAX, Math.max(HOUR_MIN, saved.hourHeight));
    if (Number.isInteger(saved.foldStart) && Number.isInteger(saved.foldEnd) && saved.foldStart >= 0 && saved.foldEnd <= 24 && saved.foldStart < saved.foldEnd) {
      next.foldStart = saved.foldStart;
      next.foldEnd = saved.foldEnd;
    }
    if (typeof saved.folded === 'boolean') next.folded = saved.folded;
    if (typeof saved.panelOpen === 'boolean' && base.panelOpen) next.panelOpen = saved.panelOpen;
    if (['목록', '태그', '우선순위'].includes(saved.groupBy)) next.groupBy = saved.groupBy;
    if (taskFilters.includes(saved.filter)) next.filter = saved.filter;
    if (saved.palette && typeof saved.palette === 'object') {
      for (const [name, color] of Object.entries(saved.palette)) {
        if (name in categories && typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color) && color.toUpperCase() !== previousDefaults[name]) next.palette[name] = color;
      }
    }
    return next;
  } catch {
    return base;
  }
}

export function savePrefs(prefs: Prefs) {
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* private mode: keep in memory only */ }
}
