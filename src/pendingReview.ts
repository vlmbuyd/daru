import {workspaceStorage as localStorage} from './workspaceStorage';
import {useEffect, useMemo, useRef, useState} from 'react';
import {addDays, clock, deadlineTime, isDue, minutes, type Item} from './domain';
import {dailyItems, isDaily, isDailyPlan} from './daily';
import type {Profile} from './profile';
import {rememberUndo} from './undo';

export type PendingRow = {item: Item; key: string; end: number};

/** Today's end times, including a single record running past midnight from yesterday. */
export function pendingRows(items: Item[], day: string, minute: number): PendingRow[] {
  const yesterday = addDays(day, -1);
  const continuations = new Set(items.filter(x => x.date === day && x.time === '00:00' && x.kind !== 'note')
    .map(x => JSON.stringify([x.title, x.source, x.updatedAt])));
  const rows: PendingRow[] = [];
  for (const item of items) {
    if (item.done || item.kind === 'note' || (item.date !== day && item.date !== yesterday)) continue;
    const due = isDue(item), time = deadlineTime(item);
    if (!time) continue;
    const end = minutes(time) + (due ? 0 : item.duration) - (item.date === yesterday ? 1440 : 0);
    if (end < 0 || end > minute || end >= 1440) continue;
    // The first half of a split record isn't a separate midnight reminder.
    if (!due && item.date === yesterday && end === 0 && ((isDaily(item) && item.id.endsWith(':bed'))
      || continuations.has(JSON.stringify([item.title, item.source, item.updatedAt])))) continue;
    rows.push({item, end, key: JSON.stringify([item.id, day, end])});
  }
  return rows.sort((a, b) => Number(isDue(b.item)) - Number(isDue(a.item)) || b.end - a.end);
}

export function pendingMessage(rows: PendingRow[]) {
  if (!rows.length) return '';
  const {item, end} = rows[0];
  const title = item.title.length > 28 ? item.title.slice(0, 27) + '…' : item.title;
  if (rows.length > 1) return '‘' + title + '’ 등 일정 ' + rows.length + '건의 예정 시간이 지났어요. 마친 일을 확인해 주세요.';
  return clock(end) + (isDue(item) ? ' 마감인 ' : '에 끝날 예정이던 ') + '‘' + title + '’ 일정을 마치셨나요?';
}

const STORAGE_KEY = 'daru.pendingReview.v1';
type History = {day: string; seen: string[]; hidden: string[]};
function read(day: string): History {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (stored?.day === day && Array.isArray(stored.seen) && Array.isArray(stored.hidden)) return stored;
  } catch { /* In-memory reminders still work when local storage is unavailable. */ }
  return {day, seen: [], hidden: []};
}

/** Only opaque occurrence keys live here. Hiding a reminder never changes the calendar. */
export function usePendingReview(items: Item[], profile: Profile, day: string, minute: number, ready: boolean, notify: boolean) {
  const [history, setHistory] = useState(() => read(day));
  const current = useRef(history);
  const [announced, setAnnounced] = useState<string[]>([]);
  const [visible, setVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const updateVisibility = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', updateVisibility);
    return () => document.removeEventListener('visibilitychange', updateVisibility);
  }, []);
  const update = (next: History) => {
    current.current = next;
    setHistory(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* session only */ }
  };
  const plans = useMemo(() => ready ? dailyItems(items, profile, [day], day) : [], [ready, items, profile, day]);
  const rows = useMemo(() => {
    const hidden = new Set(history.hidden);
    return pendingRows(plans, day, minute).filter(row => !hidden.has(row.key));
  }, [plans, day, minute, history.hidden]);

  useEffect(() => {
    if (current.current.day !== day) {
      update(read(day));
      setAnnounced([]);
      return;
    }
    if (!notify || !visible) { setAnnounced([]); return; }
    const seen = new Set(current.current.seen);
    const fresh = rows.filter(row => !seen.has(row.key)).map(row => row.key);
    if (!fresh.length) return;
    // An automatic morning dialog can open in this same render. Let it take
    // precedence without consuming the one reminder behind it.
    const timer = window.setTimeout(() => {
      if (document.hidden || current.current.day !== day) return;
      update({...current.current, seen: [...seen, ...fresh]});
      setAnnounced(fresh);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [day, rows, notify, visible]);
  useEffect(() => {
    if (!announced.length) return;
    const timer = window.setTimeout(() => setAnnounced([]), 10000);
    return () => window.clearTimeout(timer);
  }, [announced]);

  function hide(row: PendingRow) {
    if (isDailyPlan(row.item) || current.current.day !== day || current.current.hidden.includes(row.key)) return;
    update({...current.current, hidden: [...current.current.hidden, row.key]});
    setAnnounced([]);
    return rememberUndo(() => {
      if (current.current.day !== day || !current.current.hidden.includes(row.key)) return 'stale';
      update({...current.current, hidden: current.current.hidden.filter(key => key !== row.key)});
    });
  }
  const notice = notify ? pendingMessage(rows.filter(row => announced.includes(row.key))) : '';
  return {rows, notice, hide, dismiss: () => setAnnounced([])};
}
