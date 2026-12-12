import {workspaceStorage as localStorage} from './workspaceStorage';
import {useSyncExternalStore} from 'react';
import {rememberUndo} from './undo';

/**
 * In-app keys, one letter each, pressed without a modifier while nothing editable
 * has focus (like Google Calendar). Matched by physical key, so the Korean layout works.
 */
export type KeyAction = 'day' | '5day' | 'week' | 'month' | 'year' | 'today' | 'newItem' | 'panel';
export const KEY_ACTIONS: {id: KeyAction; label: string}[] = [
  {id: 'day', label: '하루 보기'},
  {id: '5day', label: '5일 보기'},
  {id: 'week', label: '주간 보기'},
  {id: 'month', label: '월간 보기'},
  {id: 'year', label: '연간 보기'},
  {id: 'today', label: '오늘로 이동'},
  {id: 'newItem', label: '새 일정'},
  {id: 'panel', label: '할 일 패널 열고 닫기'},
];
export const DEFAULT_KEYS: Record<KeyAction, string> = {day: 'D', '5day': 'X', week: 'W', month: 'M', year: 'Y', today: 'T', newItem: 'N', panel: 'L'};

const KEY = 'daru.keys.v1';
export const KEYS_CHANGED = 'daru-keys';
let cache: Record<KeyAction, string> | null = null;

function readStored(): Record<KeyAction, string> {
  const next = {...DEFAULT_KEYS};
  const raw = localStorage.getItem(KEY);
  let saved;
  try { saved = JSON.parse(raw || '{}') ?? {}; }
  catch { return next; }
  for (const {id} of KEY_ACTIONS) if (typeof saved[id] === 'string' && /^[A-Z0-9]?$/.test(saved[id])) next[id] = saved[id];
  return next;
}

function read(): Record<KeyAction, string> {
  if (cache) return cache;
  try { return (cache = readStored()); }
  catch { return (cache = {...DEFAULT_KEYS}); }
}

function publish(next: typeof DEFAULT_KEYS) {
  cache = next;
  window.dispatchEvent(new Event(KEYS_CHANGED));
}

function write(next: typeof DEFAULT_KEYS) {
  if (KEY_ACTIONS.every(({id}) => next[id] === DEFAULT_KEYS[id])) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, JSON.stringify(next));
  publish(next);
}

/** Reassigning a letter can change two actions. Undo both together, leaving unrelated edits intact. */
function change(before: typeof DEFAULT_KEYS, after: typeof DEFAULT_KEYS) {
  const touched = KEY_ACTIONS.filter(({id}) => before[id] !== after[id]);
  write(after);
  if (!touched.length) return;
  rememberUndo(() => {
    try {
      const live = readStored();
      const restored = {...live};
      for (const {id} of touched) restored[id] = before[id];
      const letters = Object.values(restored).filter(Boolean);
      if (touched.some(({id}) => live[id] !== after[id]) || new Set(letters).size !== letters.length) {
        publish(live);
        return 'stale';
      }
      write(restored);
      return true;
    } catch { return false; }
  });
}

/** Sets one key; a letter used by another action is taken from it. Returns the action that lost it. */
export function setKey(action: KeyAction, letter: string): KeyAction | undefined {
  const current = readStored();
  const value = letter.toUpperCase();
  if (value && !/^[A-Z0-9]$/.test(value)) return undefined;
  const taken = value ? KEY_ACTIONS.find(a => a.id !== action && current[a.id] === value)?.id : undefined;
  const next = {...current, [action]: value, ...(taken ? {[taken]: ''} : {})};
  change(current, next);
  return taken;
}

export function resetKeys() {
  change(readStored(), {...DEFAULT_KEYS});
}

function subscribe(fn: () => void) {
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) { cache = null; fn(); } };
  window.addEventListener(KEYS_CHANGED, fn);
  window.addEventListener('storage', onStorage);
  return () => { window.removeEventListener(KEYS_CHANGED, fn); window.removeEventListener('storage', onStorage); };
}

export const useKeys = () => useSyncExternalStore(subscribe, read, read);
export const readKeys = read;

/** The letter a key event stands for, from the physical key. */
export function letterOf(code: string) {
  if (/^Key[A-Z]$|^(Digit|Numpad)[0-9]$/.test(code)) return code.slice(-1);
  return '';
}

export function actionFor(code: string, keys = read()): KeyAction | undefined {
  const letter = letterOf(code);
  if (!letter) return undefined;
  return KEY_ACTIONS.find(a => keys[a.id] === letter)?.id;
}
