import {useSyncExternalStore} from 'react';
import type {Item} from './domain';

/** A quick follow-up the agent offers under its message. */
export type Chip = {label: string; prompt?: string; action?: 'move-backlog' | 'brief' | 'organize'};
export type Undo = {previous: Item[]; added: string[]};
export type ChatEntry = {
  id: string;
  role: 'user' | 'agent';
  text: string;
  at: number;
  /** Who answered: 다루 itself, or a model's display name. */
  by?: string;
  changes?: string[];
  undo?: Undo;
  undone?: boolean;
  chips?: Chip[];
  error?: boolean;
  proactive?: boolean;
  /** Which routine run said this, so it is said once. */
  routine?: string;
};

// One conversation shared by the main window and the floating chat window (same origin, same storage).
const KEY = 'daru.chat.v1';
const MAX = 80;
const EVENT = 'daru-chat';
let cache: ChatEntry[] | null = null;

export function loadChat(): ChatEntry[] {
  if (cache) return cache;
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    cache = Array.isArray(list) ? list.filter(e => e && typeof e.text === 'string' && (e.role === 'user' || e.role === 'agent')) : [];
  } catch { cache = []; }
  return cache;
}

function save(list: ChatEntry[]) {
  cache = list.slice(-MAX);
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* memory only */ }
  window.dispatchEvent(new Event(EVENT));
}

export function pushChat(entry: Omit<ChatEntry, 'id' | 'at'>) {
  const full = {...entry, id: Math.random().toString(36).slice(2), at: Date.now()};
  save([...loadChat(), full]);
  return full;
}

export function updateChat(id: string, patch: Partial<ChatEntry>) {
  save(loadChat().map(e => e.id === id ? {...e, ...patch} : e));
}

export function clearChat() { save([]); }

function subscribe(fn: () => void) {
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) { cache = null; fn(); } };
  window.addEventListener(EVENT, fn);
  window.addEventListener('storage', onStorage);
  return () => { window.removeEventListener(EVENT, fn); window.removeEventListener('storage', onStorage); };
}

export const useChat = () => useSyncExternalStore(subscribe, loadChat, loadChat);
