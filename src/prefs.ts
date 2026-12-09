import {categories, isCustomCategory, previousDefaults, type CategoryColors, type CategoryLabels} from './domain';

/** Per-viewer view preferences. Records never live here. */
export type PanelView = 'today' | 'backlog' | 'upcoming';
export const PANEL_VIEWS: PanelView[] = ['today', 'backlog', 'upcoming'];
export type Prefs = {
  hourHeight: number;
  foldStart: number;
  foldEnd: number;
  folded: boolean;
  nextMorningOpen: boolean;
  miniOpen: boolean;
  panelOpen: boolean;
  panelView: PanelView;
  /** A stable category key, or '' for all. */
  panelCategory: string;
  sound: boolean;
  palette: CategoryColors;
  categoryLabels: CategoryLabels;
};

export const PREFS_KEY = 'daru.preview.prefs.v1';
export const HOUR_MIN = 28;
export const HOUR_MAX = 160;

export function defaultPrefs(): Prefs {
  const wide = typeof window === 'undefined' || (window.innerWidth || 1200) > 900;
  return {hourHeight: 52, foldStart: 0, foldEnd: 7, folded: false, nextMorningOpen: false, miniOpen: true, panelOpen: wide, panelView: 'today', panelCategory: '', sound: true, palette: {...categories}, categoryLabels: {}};
}

export function loadPrefs(): Prefs {
  const base = defaultPrefs();
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    const next = {...base};
    if (Number.isFinite(saved.hourHeight)) next.hourHeight = Math.min(HOUR_MAX, Math.max(HOUR_MIN, saved.hourHeight));
    if (Number.isInteger(saved.foldStart) && Number.isInteger(saved.foldEnd) && saved.foldStart >= 0 && saved.foldEnd <= 24 && saved.foldStart < saved.foldEnd) {
      next.foldStart = saved.foldStart;
      next.foldEnd = saved.foldEnd;
    }
    if (typeof saved.folded === 'boolean') next.folded = saved.folded;
    if (typeof saved.nextMorningOpen === 'boolean') next.nextMorningOpen = saved.nextMorningOpen;
    if (typeof saved.miniOpen === 'boolean') next.miniOpen = saved.miniOpen;
    if (typeof saved.panelOpen === 'boolean' && base.panelOpen) next.panelOpen = saved.panelOpen;
    if (PANEL_VIEWS.includes(saved.panelView)) next.panelView = saved.panelView;
    if (typeof saved.sound === 'boolean') next.sound = saved.sound;
    if (saved.palette && typeof saved.palette === 'object') {
      for (const [name, color] of Object.entries(saved.palette)) {
        if (typeof color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(color)) continue;
        const label = saved.categoryLabels?.[name];
        const validLabel = typeof label === 'string' && label.trim() && label.length <= 32;
        if (!Object.hasOwn(categories, name) && !(isCustomCategory(name) && validLabel)) continue;
        // Only migrate old builds. A color chosen now may intentionally match an old default.
        if (!saved.categoryLabels && previousDefaults[name]?.includes(color.toUpperCase())) continue;
        next.palette[name] = color;
        if (validLabel) next.categoryLabels[name] = label.trim();
      }
    }
    if (typeof saved.panelCategory === 'string' && Object.hasOwn(next.palette, saved.panelCategory)) next.panelCategory = saved.panelCategory;
    return next;
  } catch {
    return base;
  }
}

let unsavedPrefs: Prefs | undefined;

/** Non-React command handlers can run in another window, so read the latest saved labels. */
export function inputCategoryLabels() {
  if (unsavedPrefs) return unsavedPrefs.categoryLabels;
  return typeof window === 'undefined' ? {} : loadPrefs().categoryLabels;
}

export function savePrefs(prefs: Prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    unsavedPrefs = undefined;
    return true;
  } catch {
    unsavedPrefs = prefs;
    return false;
  }
}
