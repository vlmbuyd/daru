import {cloudAIAvailable} from './cloud/client';
import {workspaceStorage as localStorage} from './workspaceStorage';
import {useEffect, useSyncExternalStore, useState} from 'react';
import type {Choice, Option} from './agent';
import {rememberUndo} from './undo';

/**
 * The model the chat talks to. One choice for every window: picking a model in the
 * chat or in settings keeps it until the person picks another one.
 */
const KEY = 'daru.agent.choice';
const EVENT = 'daru-choice';
export const LOCAL: Option = {provider: 'local', model: '', label: '플롭 기본'};

let cache: Choice | null = null;
let stored: string | null = null;
function read(): Choice {
  try {
    // A different window can change the selection while this one has no subscribers.
    const raw = localStorage.getItem(KEY);
    if (cache && stored === raw) return cache;
    stored = raw;
    const v = JSON.parse(raw || '{}');
    if (['local', 'chatgpt', 'claude', 'cloud'].includes(v.provider) && typeof v.model === 'string') return (cache = {provider: v.provider, model: v.model});
  } catch { if (cache) return cache; }
  return (cache = {provider: 'local', model: ''});
}

export function setChoice(choice: Choice) {
  const previous = read();
  if (optionKey(previous) === optionKey(choice)) return;
  storeChoice(choice);
  rememberUndo(() => {
    if (optionKey(read()) !== optionKey(choice)) return 'stale';
    storeChoice(previous);
  });
}

function storeChoice(choice: Choice) {
  cache = {provider: choice.provider, model: choice.model};
  try {
    const value = JSON.stringify(cache);
    localStorage.setItem(KEY, value);
    stored = value;
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(fn: () => void) {
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) { cache = null; fn(); } };
  window.addEventListener(EVENT, fn);
  window.addEventListener('storage', onStorage);
  return () => { window.removeEventListener(EVENT, fn); window.removeEventListener('storage', onStorage); };
}

export const useChoice = () => useSyncExternalStore(subscribe, read, read);

export type ModelGroup = {id: 'local' | 'claude' | 'chatgpt' | 'cloud'; label: string; options: Option[]; note?: string};

/** Every model the chat can use right now, grouped by where it runs. */
export function useModelOptions(refresh = 0) {
  const [groups, setGroups] = useState<ModelGroup[]>([{id: 'local', label: '플롭', options: [LOCAL]}]);
  const [loaded, setLoaded] = useState(!window.daru);
  useEffect(() => {
    const desktop = window.daru;
    if (!desktop) { if(cloudAIAvailable()) setGroups([{id:'cloud',label:'plop AI',options:[{provider:'cloud',model:'plop',label:'plop AI'}]},{id:'local',label:'기본 정리',options:[LOCAL]}]); return; }
    let alive = true;
    setLoaded(false);
    void (async () => {
      const next: ModelGroup[] = [{id: 'local', label: '플롭', options: [LOCAL]}];
      try {
        const claude = await desktop.claudeStatus();
        next.push(claude.available
          ? {id: 'claude', label: 'Claude', options: claude.models.map(m => ({provider: 'claude' as const, model: m.id, label: m.name}))}
          : {id: 'claude', label: 'Claude', options: [], note: 'Claude Code를 찾지 못했어요'});
      } catch { next.push({id: 'claude', label: 'Claude', options: [], note: 'Claude Code 연결을 확인해 주세요.'}); }
      try {
        const status = await desktop.modelStatus();
        next.push(status.connected
          ? {id: 'chatgpt', label: 'ChatGPT', options: (await desktop.listModels()).map(m => ({provider: 'chatgpt' as const, model: m.id, label: m.name}))}
          : {id: 'chatgpt', label: 'ChatGPT', options: [], note: '설정 > 계정에서 로그인'});
      } catch { next.push({id: 'chatgpt', label: 'ChatGPT', options: [], note: '모델 목록을 불러오지 못했어요.'}); }
      if (alive) { setGroups(next); setLoaded(true); }
    })();
    return () => { alive = false; };
  }, [refresh]);
  return {groups, loaded};
}

export const optionKey = (o: Choice) => `${o.provider}:${o.model}`;

/** A missing subscription model must never turn a question into a local calendar write. */
export function resolveChoice(choice: Choice, groups: ModelGroup[], loaded: boolean): Option & {unavailable?: boolean} {
  const all = groups.flatMap(g => g.options);
  const found = all.find(o => optionKey(o) === optionKey(choice));
  if (found) return found;
  if (choice.provider === 'local') return LOCAL;
  const name = choice.model || providerLabel(choice);
  return {...choice, label: loaded ? name + ' (연결 확인 필요)' : name, unavailable: loaded};
}

export const providerLabel = (o: Choice) => o.provider === 'claude' ? 'Claude' : o.provider === 'chatgpt' ? 'ChatGPT' : o.provider === 'cloud' ? 'plop AI' : '플롭';
