import {useCallback, useEffect, useRef, useState} from 'react';
import {emptyProfile, type Profile} from './profile';
import {profileStore} from './storage';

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
  const save = useCallback(async (next: Profile | ((p: Profile) => Profile)) => {
    const value = typeof next === 'function' ? next(ref.current) : next;
    ref.current = value;
    setProfile(value);
    try {
      const saved = await profileStore.write(value);
      ref.current = saved;
      setProfile(saved);
      return true;
    } catch {
      await reload();
      return false;
    }
  }, [reload]);
  return {profile, ready, save, ref};
}
