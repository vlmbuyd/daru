import {workspaceStorage as localStorage} from './workspaceStorage';
import type {AppSnapshot} from './agentTools';
import {useSyncExternalStore} from 'react';
import {rememberUndo} from './undo';
import type {DeadlineQuestion} from './deadlineChat';
import type {Item} from './domain';
import type {Draft} from './commands';
import type {CategorySet} from './prefs';

/** A quick follow-up the agent offers under its message. */
export type Chip = {label: string; prompt?: string; action?: 'move-backlog' | 'brief' | 'organize'};
export type Undo = {previous: Item[]; added: string[]};
export type ChatEntry = {
  id: string;
  role: 'user' | 'agent';
  text: string;
  at: number;
  by?: string;
  changes?: string[];
  undo?: Undo;
  /** Category names, colors and icons before Daru changed them. */
  categoryUndo?: CategorySet;
  /** Daily times, routines and memory as they were before Daru changed them. */
  profileUndo?: AppSnapshot;
  undoKey?: string;
  /** Record versions immediately after saving. Undo must not erase subsequent edits. */
  applied?: {id: string; updatedAt?: string}[];
  undone?: boolean;
  chips?: Chip[];
  error?: boolean;
  /** Only failed, cancelled or read-only requests can be retried directly. */
  retry?: string;
  proactive?: boolean;
  /** Local setting commands and their responses are never forwarded as model history. */
  localOnly?: boolean;
  check?: DeadlineQuestion;
  routine?: string;
};
export type Conversation = {
  id: string;
  title?: string;
  entries: ChatEntry[];
  updated: number;
  review?: Draft[];
};
type Chats = {active: string; threads: Conversation[]; unsaved?: boolean};

const LEGACY = 'daru.chat.v1';
const KEY = 'daru.chat.v2';
const DRAFT = 'daru.chat.input.';
const EVENT = 'daru-chat';
const MAX = 800;
const makeId = () => crypto.randomUUID();
const empty = (id: string): Conversation => ({id, entries: [], updated: Date.now()});
let cache: Chats | undefined;
let source: string | null | undefined;

function validEntry(e: ChatEntry) {
  return e && typeof e.text === 'string' && (e.role === 'user' || e.role === 'agent');
}

// Reading the serialized value also catches changes from a floating window while
// no chat component was mounted in the main window.
export function loadChats(): Chats {
  let raw: string | null;
  try { raw = localStorage.getItem(KEY); }
  catch { raw = null; }
  if (cache && raw === source) return cache;
  source = raw;
  const initial = empty('first');
  try {
    if (raw) {
      const data = JSON.parse(raw);
      const threads: Conversation[] = data.threads.filter((t: Conversation) =>
        t && typeof t.id === 'string' && Array.isArray(t.entries) && t.entries.every(validEntry));
      if (threads.length) return cache = {threads, active: threads.some(t => t.id === data.active) ? data.active : threads[0].id};
    } else {
      const old = JSON.parse(localStorage.getItem(LEGACY) || '[]');
      if (Array.isArray(old)) initial.entries = old.filter(validEntry).slice(-MAX);
    }
  } catch { /* Damaged local history does not affect schedules. */ }
  return cache = {active: initial.id, threads: [initial]};
}

export function selectedChat(chats = loadChats()) {
  return chats.threads.find(t => t.id === chats.active)!;
}
export const loadChat = () => selectedChat().entries;
export const allChatEntries = () => loadChats().threads.flatMap(t => t.entries);
export const chatTitle = (t: Conversation) => t.title || (t.entries.find(e => e.role === 'user') ?? t.entries[0])?.text.trim().split('\n')[0].slice(0, 48) || '새 대화';

function save(chats: Chats) {
  const {active, threads} = chats;
  cache = {active, threads};
  try {
    const raw = JSON.stringify(cache);
    localStorage.setItem(KEY, raw);
    source = raw;
    localStorage.removeItem(LEGACY);
  } catch { cache.unsaved = true; }
  window.dispatchEvent(new Event(EVENT));
}

function modify(id: string, fn: (thread: Conversation) => Conversation) {
  const chats = loadChats();
  if (!chats.threads.some(t => t.id === id)) return;
  save({...chats, threads: chats.threads.map(t => t.id === id ? fn(t) : t)});
}

export function newChat() {
  const chats = loadChats();
  const free = chats.threads.find(t => !t.entries.length && !t.title && !readDraft(t.id) && !t.review);
  const thread = free ?? empty(makeId());
  save({active: thread.id, threads: free ? chats.threads : [thread, ...chats.threads]});
}

export function selectChat(id: string) {
  const chats = loadChats();
  if (chats.threads.some(t => t.id === id)) save({...chats, active: id});
}

export function deleteChat(id: string) {
  const chats = loadChats();
  const at = chats.threads.findIndex(t => t.id === id);
  if (at < 0) return;
  const deleted = chats.threads[at];
  const draft = readDraft(id);
  const threads = chats.threads.filter(t => t.id !== id);
  const placeholder = threads.length ? undefined : empty(makeId());
  if (placeholder) threads.push(placeholder);
  save({active: chats.active === id ? threads[0].id : chats.active, threads});
  writeDraft(id, '');
  rememberUndo(() => {
    const now = loadChats();
    if (now.threads.some(t => t.id === id)) return 'stale';
    const restored = now.threads.filter(t => t.id !== placeholder?.id || t.entries.length || t.title || t.review || readDraft(t.id));
    restored.splice(at, 0, deleted);
    const active = now.active === placeholder?.id || (chats.active === id && now.active === threads[0].id) ? id : now.active;
    save({active, threads: restored});
    if (draft) writeDraft(id, draft);
  });
}

export function renameChat(id: string, title: string) {
  const previous = loadChats().threads.find(t => t.id === id)?.title;
  const next = title.trim().slice(0, 80);
  if (previous === next) return;
  modify(id, t => ({...t, title: next}));
  rememberUndo(() => {
    if (loadChats().threads.find(t => t.id === id)?.title !== next) return 'stale';
    modify(id, t => ({...t, title: previous}));
  });
}

export function pushChat(entry: Omit<ChatEntry, 'id' | 'at'>, thread = loadChats().active) {
  const full = {...entry, id: makeId(), at: Date.now()};
  if (entry.routine && allChatEntries().some(e => e.routine === entry.routine)) return;
  modify(thread, t => ({...t, updated: full.at, entries: [...t.entries, full].slice(-MAX)}));
  return full;
}

export function updateChat(id: string, patch: Partial<ChatEntry>, thread = loadChats().active) {
  modify(thread, t => ({...t, entries: t.entries.map(e => e.id === id ? {...e, ...patch} : e)}));
}

export function setChatReview(thread: string, review?: Draft[]) {
  modify(thread, t => ({...t, review}));
}

// Keep keystrokes separate from the history so typing doesn't serialize every chat.
const drafts = new Map<string, string>();
export function readDraft(id: string) {
  if (drafts.has(id)) return drafts.get(id)!;
  try { return localStorage.getItem(DRAFT + id) ?? ''; } catch { return ''; }
}

export function writeDraft(id: string, draft: string) {
  try {
    if (draft) localStorage.setItem(DRAFT + id, draft);
    else localStorage.removeItem(DRAFT + id);
    drafts.delete(id);
  } catch { drafts.set(id, draft); }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(fn: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || !e.key || e.key.startsWith(DRAFT)) fn();
  };
  window.addEventListener(EVENT, fn);
  window.addEventListener('storage', onStorage);
  return () => { window.removeEventListener(EVENT, fn); window.removeEventListener('storage', onStorage); };
}

export const useChats = () => useSyncExternalStore(subscribe, loadChats, loadChats);
export const useChat = () => selectedChat(useChats()).entries;
export const useDraft = (id: string) => useSyncExternalStore(subscribe, () => readDraft(id), () => '');
