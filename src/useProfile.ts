import {useCallback, useEffect, useRef, useState} from 'react';
import {cleanProfile, emptyProfile, type Profile} from './profile';
import {profileStore} from './storage';
import {rememberUndo} from './undo';

// Timer firings and memory refreshes are not edits. Keep the latest notification
// timestamps even when undoing a change to a routine.
function trackProfile(before: Profile, after: Profile, saved: Promise<boolean>) {
  const keys = ['name', 'replyGuidance', 'daily', 'memory', 'hidden', 'routines', 'learnedAt'] as const;
  const snapshot = (p: Profile, key: typeof keys[number]) => JSON.stringify(key === 'routines'
    ? p.routines.map(({lastRun, ...settings}) => settings) : p[key]);
  const changed = keys.filter(k => snapshot(before, k) !== snapshot(after, k));
  if (!changed.length) return;
  rememberUndo(async () => {
    const current = await profileStore.read();
    if (changed.some(k => snapshot(current, k) !== snapshot(after, k))) return 'stale';
    const restored = {...current, ...Object.fromEntries(changed.map(k => [k, before[k]]))};
    if (changed.includes('routines')) {
      restored.routines = before.routines.map(r => {
        const latest = current.routines.find(x => x.id === r.id)?.lastRun;
        return latest ? {...r, lastRun: latest} : r;
      });
    }
    await profileStore.write(restored);
  }, saved);
}

/** The shared memory and routines, kept in sync across windows. */
export function useProfile() {
  const [profile, setProfile] = useState<Profile>(emptyProfile);
  const [ready, setReady] = useState(false);
  const ref = useRef(profile);
  ref.current = profile;
  const reload = useCallback(() => profileStore.read().then(p => { ref.current = p; setProfile(p); setReady(true); }).catch(() => setReady(true)), []);
  useEffect(() => {
    void reload();
    return profileStore.onChange(() => void reload());
  }, [reload]);
  const save = useCallback((next: Profile | ((p: Profile) => Profile), track = true) => {
    const before = ref.current;
    const value = typeof next === 'function' ? next(before) : next;
    ref.current = value;
    setProfile(value);
    const saved = profileStore.write(value).then(result => {
      ref.current = result;
      setProfile(result);
      return true;
    }).catch(async () => {
      await reload();
      return false;
    });
    if (track) trackProfile(before, cleanProfile(value), saved);
    return saved;
  }, [reload]);
  return {profile, ready, save, ref};
}
