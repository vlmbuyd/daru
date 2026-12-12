import {workspaceStorage as localStorage} from './workspaceStorage';
import {categories, compactCategory, isCategoryIcon, isCustomCategory, previousDefaults, retunedColors, type CategoryColors, type CategoryIcons, type CategoryLabels} from './domain';

import {groupPalette, groupLabels, groupIcons} from './categoryGroups';

const beforeAppointments: CategoryColors = {
  공부: '#7392E2', 취업: '#AC8BDB', 프로젝트: '#55B38F', '생활·식사': '#AA9886',
};

/** Per-viewer view preferences. Records never live here. */
/** 오늘 할 일 · 다가오는 일정 · 미완료. Notes from the brain dump wait in 미완료. */
export type PanelView = 'today' | 'upcoming' | 'backlog';
export const PANEL_VIEWS: PanelView[] = ['today', 'upcoming', 'backlog'];
export const DEFAULT_RAIL = ['calendar', 'chat', 'stats', 'routines', 'settings'] as const;
export type RailPage = typeof DEFAULT_RAIL[number];
export const isMorningTime = (value: unknown): value is string =>
  typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

/** Keep an existing order when pages are added or removed by an update. */
function railOrder(value: unknown): RailPage[] {
  if (!Array.isArray(value)) return [...DEFAULT_RAIL];
  const valid = value.filter((page): page is RailPage => DEFAULT_RAIL.includes(page));
  return [...new Set([...valid, ...DEFAULT_RAIL])];
}

export type Prefs = {
  taskLayout: 'time' | 'list';
  listScope: 'day' | 'week';
  categoryLayoutVersion: number;
  railOrder: RailPage[];
  morning: {enabled: boolean; mode: 'first' | 'time'; time: string};
  hourHeight: number;
  foldStart: number;
  foldEnd: number;
  folded: boolean;
  nextMorningOpen: boolean;
  miniOpen: boolean;
  panelOpen: boolean;
  listPanelOpen: boolean;
  panelWidth?: number;
  panelView: PanelView;
  /** A stable category key, or '' for all. */
  panelCategory: string;
  sound: boolean;
  haptics: boolean;
  palette: CategoryColors;
  categoryLabels: CategoryLabels;
  categoryIcons: CategoryIcons;
  /** 2: colors share one tone. Older saved colors that were defaults or swatches follow it. */
  paletteVersion: number;
};

export const PREFS_KEY = 'daru.preview.prefs.v1';
export const HOUR_MIN = 28;
export const HOUR_MAX = 160;

export function defaultPrefs(): Prefs {
  const wide = typeof window === 'undefined' || (window.innerWidth || 1200) > 900;
  return {
    taskLayout: 'time', listScope: 'day', categoryLayoutVersion: 1, railOrder: [...DEFAULT_RAIL], morning: {enabled: true, mode: 'first', time: '08:00'},
    hourHeight: 52, foldStart: 0, foldEnd: 7, folded: false, nextMorningOpen: false, miniOpen: true,
    panelOpen: wide, listPanelOpen: wide, panelView: 'today', panelCategory: '', sound: true, haptics: true, palette: {...groupPalette}, categoryLabels: {...groupLabels}, categoryIcons: {...groupIcons}, paletteVersion: 2,
  };
}

export function loadPrefs(): Prefs {
  const base = defaultPrefs();
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    const next = {...base};
    if (saved.palette) {
      next.categoryLayoutVersion = saved.categoryLayoutVersion === 1 ? 1 : 0;
      next.palette = next.categoryLayoutVersion ? {} : {...categories};
      next.categoryLabels = {}; next.categoryIcons = {};
    }
    next.taskLayout = saved.taskLayout === 'list' ? 'list' : 'time';
    next.listScope = saved.listScope === 'week' ? 'week' : 'day';
    next.railOrder = railOrder(saved.railOrder);
    const morning = saved.morning;
    if (morning && typeof morning === 'object') {
      next.morning = {
        enabled: typeof morning.enabled === 'boolean' ? morning.enabled : base.morning.enabled,
        mode: morning.mode === 'time' ? 'time' : 'first',
        time: isMorningTime(morning.time) ? morning.time : base.morning.time,
      };
    }
    if (Number.isFinite(saved.hourHeight)) next.hourHeight = Math.min(HOUR_MAX, Math.max(HOUR_MIN, saved.hourHeight));
    if (Number.isInteger(saved.foldStart) && Number.isInteger(saved.foldEnd) && saved.foldStart >= 0 && saved.foldEnd <= 24 && saved.foldStart < saved.foldEnd) {
      next.foldStart = saved.foldStart;
      next.foldEnd = saved.foldEnd;
    }
    if (typeof saved.folded === 'boolean') next.folded = saved.folded;
    if (typeof saved.nextMorningOpen === 'boolean') next.nextMorningOpen = saved.nextMorningOpen;
    if (typeof saved.miniOpen === 'boolean') next.miniOpen = saved.miniOpen;
    if (typeof saved.panelOpen === 'boolean' && base.panelOpen) next.panelOpen = saved.panelOpen;
    if (typeof saved.listPanelOpen === 'boolean' && base.listPanelOpen) next.listPanelOpen = saved.listPanelOpen;
    if (Number.isInteger(saved.panelWidth) && saved.panelWidth >= 236) next.panelWidth = saved.panelWidth;
    if (PANEL_VIEWS.includes(saved.panelView)) next.panelView = saved.panelView;
    else if (saved.panelView === 'notes') next.panelView = 'backlog';
    if (typeof saved.sound === 'boolean') next.sound = saved.sound;
    if (typeof saved.haptics === 'boolean') next.haptics = saved.haptics;
    if (saved.palette && typeof saved.palette === 'object') {
      const oldPalette = !Object.hasOwn(saved.palette, '회의') && !Object.hasOwn(saved.palette, '개인 약속');
      for (const [name, color] of Object.entries(saved.palette)) {
        if (typeof color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(color)) continue;
        const label = saved.categoryLabels?.[name];
        const validLabel = typeof label === 'string' && label.trim() && label.length <= 32;
        if (!Object.hasOwn(categories, name) && !(isCustomCategory(name) && validLabel)) continue;
        // Only migrate old builds. A color chosen now may intentionally match an old default.
        if (!saved.categoryLabels && previousDefaults[name]?.includes(color.toUpperCase())) continue;
        if (oldPalette && !validLabel && beforeAppointments[name] === color.toUpperCase()) continue;
        next.palette[name] = saved.paletteVersion === 2 ? color : retunedColors[color.toUpperCase()] ?? color;
        if (validLabel) next.categoryLabels[name] = label.trim();
      }
      // Before these defaults existed, a person could already have named a category
      // “회의” or “개인약속”. Keep that name and hashtag attached to their original key.
      const used = new Set(Object.values(next.categoryLabels).map(compactCategory));
      for (const key of ['개인 약속', '회의']) {
        if (next.categoryLabels[key] || !used.has(compactCategory(key))) continue;
        let label = key + ' (기본)';
        for (let i = 2; used.has(compactCategory(label)); i++) label = key + ' (기본 ' + i + ')';
        next.categoryLabels[key] = label;
        used.add(compactCategory(label));
      }
      // 생활·식사 now shows as 생활. A category already called 생활 keeps that name to itself.
      if (!next.categoryLabels['생활·식사'] && used.has(compactCategory('생활'))) next.categoryLabels['생활·식사'] = '생활·식사';
    }
    if (saved.categoryIcons && typeof saved.categoryIcons === 'object') {
      for (const [key, icon] of Object.entries(saved.categoryIcons))
        if (Object.hasOwn(next.palette, key) && isCategoryIcon(icon)) next.categoryIcons[key] = icon;
    }
    if (typeof saved.panelCategory === 'string' && Object.hasOwn(next.palette, saved.panelCategory)) next.panelCategory = saved.panelCategory;
    return next;
  } catch {
    return base;
  }
}

let unsavedPrefs: Prefs | undefined;

export function hapticsEnabled() {
  return unsavedPrefs?.haptics ?? loadPrefs().haptics;
}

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

/** Names, colors and icons of the categories, shared by every window. */
export type CategorySet = Pick<Prefs, 'palette' | 'categoryLabels' | 'categoryIcons'>;
export const CATEGORY_EVENT = 'daru-categories';
export const categorySet = (p: Prefs = unsavedPrefs ?? loadPrefs()): CategorySet =>
  ({palette: {...p.palette}, categoryLabels: {...p.categoryLabels}, categoryIcons: {...p.categoryIcons}});

/** Saves category changes made outside the settings screen, for example from the chat. */
export function saveCategorySet(set: CategorySet) {
  const ok = savePrefs({...(unsavedPrefs ?? loadPrefs()), ...set});
  window.dispatchEvent(new Event(CATEGORY_EVENT));
  return ok !== false;
}
