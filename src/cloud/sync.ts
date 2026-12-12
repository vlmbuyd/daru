import {useSyncExternalStore} from 'react';
import {cloudClient} from './client';
import {emptySnapshot, mergeSnapshots, type Snapshot} from './merge';
import {storage, profileStore} from '../storage';
import {validate} from '../domain';
import {cleanProfile} from '../profile';
import {PERSONA_KEY, cleanPersona} from '../persona';
import {workspaceStorage, workspaceScope, WORKSPACE_CHANGED} from '../workspaceStorage';
import {PREFS_KEY} from '../prefs';
import {sharedPrefs, applySharedPrefs} from './sharedPrefs';
import {remoteSnapshotReader} from './remoteSnapshot';
type State = {phase: 'off' | 'syncing' | 'saved' | 'offline' | 'conflict'; message: string};
let state: State = {phase: 'off', message: '이 기기에 저장 중'}, listeners = new Set<() => void>();
const report = (next: State) => { state = next; listeners.forEach(fn => fn()); };
export const useSyncStatus = () => useSyncExternalStore(fn => {listeners.add(fn); return () => listeners.delete(fn);}, () => state);
const readJSON = (key: string) => { try {return JSON.parse(workspaceStorage.getItem(key) || '{}');} catch {return {};} };
export async function captureSnapshot(): Promise<Snapshot> {
  return {records: await storage.read(), profile: {...await profileStore.read()}, prefs: readJSON(PREFS_KEY), persona: readJSON(PERSONA_KEY)};
}
export function checkedSnapshot(value: unknown): Snapshot {
  if (!value || typeof value !== 'object') throw Error('잘못된 동기화 데이터');
  const v = value as Snapshot;
  validate(v.records);
  for (const key of ['profile', 'prefs', 'persona'] as const) if (!v[key] || typeof v[key] !== 'object' || Array.isArray(v[key])) throw Error('잘못된 동기화 설정');
  return {...v, prefs: sharedPrefs(v.prefs), profile: {...cleanProfile(v.profile)}, persona: {...cleanPersona(v.persona)}};
}
async function applySnapshot(value: Snapshot, active: () => boolean) {
  if (!active()) return;
  if (window.daru) {
    await storage.write(value.records);
    if (!active()) return;
    await profileStore.write(cleanProfile(value.profile));
  } else {
    // Keep browser writes synchronous so an auth change cannot split accounts.
    workspaceStorage.setItem('daru.preview.records.v1', JSON.stringify(value.records));
    workspaceStorage.setItem('daru.preview.profile.v1', JSON.stringify(cleanProfile(value.profile)));
    window.dispatchEvent(new Event('daru-profile'));
  }
  if (!active()) return;
  workspaceStorage.setItem(PREFS_KEY, JSON.stringify(applySharedPrefs(readJSON(PREFS_KEY), value.prefs)));
  workspaceStorage.setItem(PERSONA_KEY, JSON.stringify(value.persona));
  window.dispatchEvent(new Event('plop-records'));
  window.dispatchEvent(new Event('plop-persona'));
  window.dispatchEvent(new StorageEvent('storage', {key: PREFS_KEY}));
}
export async function prepareCloudWorkspace(userId: string, active: () => boolean = () => true) {
  const scope = workspaceScope(), current = () => active() && workspaceScope() === scope;
  if(workspaceStorage.getItem(`plop.sync.base.${userId}`) || workspaceStorage.getItem('daru.preview.records.v1') || workspaceStorage.getItem(PERSONA_KEY)) return;
  const {data,error}=await cloudClient()!.from('plop_workspaces').select('body,revision').eq('user_id',userId).maybeSingle();
  if(!current()) return;
  if(error)throw error;
  if(data?.revision){const value=checkedSnapshot(data.body);await applySnapshot(value,current);if(current())workspaceStorage.setItem(`plop.sync.base.${userId}`,JSON.stringify(value));}
}
/** CAS prevents two devices from overwriting each other. Offline edits remain local. */
export function startSync(userId: string) {
  const client = cloudClient();
  if (!client) return () => {};
  const baseKey = `plop.sync.base.${userId}`;
  const scope = workspaceScope();
  const remoteReader = remoteSnapshotReader(async includeBody => {
    const {data, error} = await client.from('plop_workspaces').select(includeBody ? 'body,revision' : 'revision').eq('user_id', userId).maybeSingle();
    if (error) throw error;
    return data as {revision: number; body?: unknown} | null;
  }, checkedSnapshot);
  let stopped = false, busy = false, applying = false, timer: ReturnType<typeof setTimeout> | undefined;
  const active = () => !stopped && workspaceScope() === scope;
  let base: Snapshot;
  try {base = checkedSnapshot(readJSON(baseKey));} catch {base = emptySnapshot();}
  const schedule = () => {if (!applying && !stopped) {clearTimeout(timer); timer = setTimeout(() => void sync(), 1100);}};
  async function sync() {
    if (stopped || busy) return;
    if (!navigator.onLine) {report({phase:'offline', message:'오프라인이에요. 연결되면 이어서 저장해요.'}); return;}
    busy = true;
    try {
      report({phase:'syncing', message:'다른 기기와 맞추는 중'});
      for (let attempt = 0; attempt < 3 && !stopped; attempt++) {
        const {snapshot: remote, revision: remoteRevision} = await remoteReader.read();
        if (!active()) return;
        const local = checkedSnapshot(await captureSnapshot());
        if (!active()) return;
        const {snapshot, conflicts} = mergeSnapshots(base, local, remote);
        checkedSnapshot(snapshot);
        const {data: revision, error: commitError} = JSON.stringify(snapshot) === JSON.stringify(remote)
          ? {data:remoteRevision, error:null}
          : await client!.rpc('plop_commit', {expected_user:userId, expected_revision:remoteRevision, next_body:snapshot});
        if (commitError) throw commitError;
        if (revision === -1) continue;
        if (!active()) return;
        remoteReader.committed(revision, snapshot);
        // A person may type while the network is slow. Never replace those edits.
        const latest = checkedSnapshot(await captureSnapshot());
        if (!active()) return;
        if (conflicts) workspaceStorage.setItem('plop.sync.conflict-backup', JSON.stringify({at:new Date().toISOString(), local, remote}));
        if (JSON.stringify(local) !== JSON.stringify(latest)) {
          // Our acknowledged edits are now part of the server snapshot. Use the
          // captured local version as the ancestor of any edits typed meanwhile.
          base = local;
          workspaceStorage.setItem(baseKey, JSON.stringify(base));
          schedule(); return;
        }
        applying = true;
        if (JSON.stringify(local) !== JSON.stringify(snapshot)) await applySnapshot(snapshot, active);
        if (!active()) return;
        base = snapshot;
        workspaceStorage.setItem(baseKey, JSON.stringify(base));
        applying = false;
        report(conflicts ? {phase:'conflict', message:'같은 일을 서로 다르게 수정했어요. 수정본을 함께 보관했어요.'} : {phase:'saved', message:'모든 기기에 저장했어요'});
        return;
      }
      if (!stopped) schedule();
    } catch {
      if (!stopped) report({phase:'offline', message:'이 기기에 저장했어요. 연결되면 다시 맞춰요.'});
    } finally {busy = false; applying = false;}
  }
  window.addEventListener(WORKSPACE_CHANGED, schedule);
  window.addEventListener('plop-local-write', schedule);
  window.addEventListener('online', schedule);
  window.addEventListener('focus', schedule);
  const off = window.daru?.onRecordsChanged(schedule);
  const interval = setInterval(() => {if (document.visibilityState === 'visible') void sync();}, 60_000);
  void sync();
  return () => {stopped = true; clearTimeout(timer); clearInterval(interval); off?.(); window.removeEventListener(WORKSPACE_CHANGED,schedule); window.removeEventListener('plop-local-write',schedule); window.removeEventListener('online',schedule); window.removeEventListener('focus',schedule); report({phase:'off',message:'이 기기에 저장 중'});};
}
