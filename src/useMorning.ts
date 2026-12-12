import {workspaceStorage as localStorage} from './workspaceStorage';
import {useCallback, useEffect, useRef, useState} from 'react';
import {minutes, nowMinutes, today} from './domain';
import type {Prefs} from './prefs';

const LAST_OPENED = 'daru.morning.lastShown';
export function morningDue(settings: Prefs['morning'], day: string, now: number, last: string | null) {
  return settings.enabled && day !== last && now >= (settings.mode === 'first' ? 5 * 60 : minutes(settings.time));
}

export function useMorning(settings: Prefs['morning'], ready: boolean) {
  const [opened, setOpened] = useState('');
  const [planning, setPlanning] = useState(false);
  const last = useRef('');
  const open = useCallback((plan: boolean) => {
    setPlanning(plan);
    const date = today();
    last.current = date;
    try { localStorage.setItem(LAST_OPENED, date); } catch { /* keep this session's marker */ }
    setOpened(date);
  }, []);
  const show = useCallback(() => open(false), [open]);
  useEffect(() => {
    if (!ready || opened || !settings.enabled) return;
    const check = () => {
      const date = today();
      if (document.hidden || !document.hasFocus() || last.current === date) return;
      let shown: string | null = null;
      try { shown = localStorage.getItem(LAST_OPENED); } catch {}
      if (!morningDue(settings, date, nowMinutes(), shown)) return;
      // Never interrupt a drag, an open dialog, or someone typing in the app.
      if (document.querySelector('[role=dialog], [role=alertdialog], .is-dragging, .is-moving, .is-selecting') ||
        document.activeElement?.matches('input:not([type=checkbox]), textarea, [contenteditable=true]')) return;
      show();
    };
    check();
    const timer = window.setInterval(check, 15000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [settings, ready, opened, show]);
  return {opened, planning, show, openPlan: () => open(true), close: () => setOpened('')};
}
