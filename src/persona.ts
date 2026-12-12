import {useSyncExternalStore} from 'react';
import {workspaceStorage} from './workspaceStorage';
export type Persona = {name: string; tint: 'mint' | 'peach' | 'sky' | 'lilac'; accessory: 'none' | 'sprout' | 'star'; shape: 'cloud' | 'drop' | 'pebble'; material: 'soft' | 'glass' | 'clay'; onboarded: boolean};
export const PERSONA_KEY = 'plop.persona';
const initial: Persona = {name: '플롭', tint: 'mint', accessory: 'none', shape: 'cloud', material: 'soft', onboarded: false};
export function cleanPersona(value: Partial<Persona> = {}): Persona {
  return {name: typeof value.name === 'string' ? value.name.trim().slice(0, 16) || initial.name : initial.name,
    tint: ['mint', 'peach', 'sky', 'lilac'].includes(value.tint || '') ? value.tint! : 'mint',
    accessory: 'none',
    shape: ['cloud','drop','pebble'].includes(value.shape || '') ? value.shape! : 'cloud',
    material: ['soft','glass','clay'].includes(value.material || '') ? value.material! : 'soft', onboarded: value.onboarded === true};
}
let raw: string | null | undefined, cached = initial;
export function getPersona(): Persona {
  try { const next = workspaceStorage.getItem(PERSONA_KEY); if (next !== raw) { raw = next; cached = cleanPersona(JSON.parse(next || '{}')); } } catch { return initial; }
  return cached;
}
export function savePersona(value: Persona) {
  workspaceStorage.setItem(PERSONA_KEY, JSON.stringify(cleanPersona(value)));
  window.dispatchEvent(new Event('plop-persona'));
}
function subscribe(fn: () => void) {
  window.addEventListener('plop-persona', fn); window.addEventListener('storage', fn);
  return () => { window.removeEventListener('plop-persona', fn); window.removeEventListener('storage', fn); };
}
export const usePersona = () => useSyncExternalStore(subscribe, getPersona, () => initial);
