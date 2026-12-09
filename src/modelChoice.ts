import {useEffect, useSyncExternalStore, useState} from 'react';
import type {Choice, Option} from './agent';

/**
 * The model the chat talks to. One choice for every window: picking a model in the
 * chat or in settings keeps it until the person picks another one.
 */
const KEY = 'daru.agent.choice';
const EVENT = 'daru-choice';
export const LOCAL: Option = {provider: 'local', model: '', label: '다루 (모델 없이)'};

let cache: Choice | null = null;
function read(): Choice {
  if (cache) return cache;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (['local', 'chatgpt', 'claude'].includes(v.provider) && typeof v.model === 'string') return (cache = {provider: v.provider, model: v.model});
  } catch {}
  return (cache = {provider: 'local', model: ''});
}

export function setChoice(choice: Choice) {
  cache = {provider: choice.provider, model: choice.model};
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch {}
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(fn: () => void) {
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) { cache = null; fn(); } };
  window.addEventListener(EVENT, fn);
  window.addEventListener('storage', onStorage);
  return () => { window.removeEventListener(EVENT, fn); window.removeEventListener('storage', onStorage); };
}

export const useChoice = () => useSyncExternalStore(subscribe, read, read);

export type ModelGroup = {id: 'local' | 'claude' | 'chatgpt'; label: string; options: Option[]; note?: string};

/** Every model the chat can use right now, grouped by where it runs. */
export function useModelOptions(refresh = 0) {
  const [groups, setGroups] = useState<ModelGroup[]>([{id: 'local', label: '다루', options: [LOCAL]}]);
  const [loaded, setLoaded] = useState(!window.daru);
  useEffect(() => {
    const desktop = window.daru;
    if (!desktop) return;
    let alive = true;
    void (async () => {
      const next: ModelGroup[] = [{id: 'local', label: '다루', options: [LOCAL]}];
      try {
        const claude = await desktop.claudeStatus();
        next.push(claude.available
          ? {id: 'claude', label: 'Claude', options: claude.models.map(m => ({provider: 'claude' as const, model: m.id, label: m.name}))}
          : {id: 'claude', label: 'Claude', options: [], note: 'Claude Code를 찾지 못했어요'});
      } catch {}
      try {
        const status = await desktop.modelStatus();
        next.push(status.connected
          ? {id: 'chatgpt', label: 'ChatGPT', options: (await desktop.listModels()).map(m => ({provider: 'chatgpt' as const, model: m.id, label: m.name}))}
          : {id: 'chatgpt', label: 'ChatGPT', options: [], note: '설정 > 계정에서 로그인'});
      } catch {}
      if (alive) { setGroups(next); setLoaded(true); }
    })();
    return () => { alive = false; };
  }, [refresh]);
  return {groups, loaded};
}

export const optionKey = (o: Choice) => `${o.provider}:${o.model}`;

/**
 * The option to use. While the list is still loading, the saved choice is kept
 * as it is (shown with a plain label) instead of falling back to 다루.
 */
export function resolveChoice(choice: Choice, groups: ModelGroup[], loaded: boolean): Option {
  const all = groups.flatMap(g => g.options);
  const found = all.find(o => optionKey(o) === optionKey(choice));
  if (found) return found;
  if (!loaded && choice.provider !== 'local') return {...choice, label: choice.model || choice.provider};
  return LOCAL;
}

export const providerLabel = (o: Choice) => o.provider === 'claude' ? 'Claude' : o.provider === 'chatgpt' ? 'ChatGPT' : '다루';
