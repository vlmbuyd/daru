import {addDays, isDue, minutes, type Item} from './domain';
import {isDaily, routineIcon} from './daily';
import {firstGap, reservations} from './morningPlan';
import {urgency} from './rules';
import type {Profile} from './profile';

export type Decision = 'schedule' | 'done' | 'memo' | 'remove';
export type Suggestion = {item: Item; date?: string; time?: string; reason: string};
export type Revision = Suggestion & {action: Decision};
const nameKey = (x: Item) => x.title.normalize('NFKC').toLowerCase().replace(/\s+/g, '');

export function unfinished(items: Item[], day: string) {
  return items.filter(x => !x.done && x.kind === 'task' && (!x.date || x.date < day) &&
    !isDaily(x) && !routineIcon(x) && !x.google && (!x.routine || !!x.seriesId))
    .sort((a, b) => urgency(b, day) - urgency(a, day) || (a.date || '9999').localeCompare(b.date || '9999'));
}

function week(items: Item[], profile: Profile, day: string) {
  return Array.from({length: 7}, (_, i) => {
    const date = addDays(day, i);
    return {date, busy: reservations(items, profile, date, new Set())};
  });
}

// Reserve suggested times as we go. Any subset of the preview is safe to accept.
export function suggestReview(items: Item[], profile: Profile, day: string, minute: number, candidates = unfinished(items, day)): Suggestion[] {
  const slots = week(items, profile, day);
  const finished = new Map<string, string>();
  const planned = new Set<string>();
  for (const x of items) {
    if (x.kind === 'note' || !x.date) continue;
    const key = nameKey(x);
    if (x.done && x.date <= day && (finished.get(key) ?? '') < x.date) finished.set(key, x.date);
    if (!x.done && x.date >= day) planned.add(key);
  }
  return candidates.map(item => {
    const key = nameKey(item);
    if (item.date && (finished.get(key) ?? '') >= item.date)
      return {item, reason: '같은 이름으로 끝낸 일이 있어요. 이 일도 마치셨나요?'};
    if (planned.has(key)) return {item, reason: '같은 이름의 일정이 잡혀 있어요. 중복인지 확인해 보세요.'};
    if (isDue(item)) return {item, reason: '마감이 지난 일은 진행 상황을 먼저 확인해 주세요.'};
    for (const {date, busy} of slots) {
      const time = firstGap(busy, {item, notBefore: date === day ? Math.max(540, minute + 1) : 540, finishBy: 1260});
      if (!time) continue;
      busy.push({start: minutes(time), end: minutes(time) + item.duration, title: item.title});
      planned.add(key);
      return {item, date, time, reason: ''};
    }
    return {item, reason: '일주일 안에 시간이 비지 않아요. 메모로 남겨 둘까요?'};
  });
}

export function applyReview(items: Item[], profile: Profile, day: string, minute: number, changes: Revision[]) {
  const allowed = new Set(unfinished(items, day).map(x => x.id));
  const updates = new Map(changes.map(c => [c.item.id, c]));
  const stale = () => { throw Error('일정이 바뀌었어요. 다시 정리해 주세요.'); };
  if (updates.size !== changes.length || changes.some(c => !allowed.has(c.item.id))) stale();
  const slots = week(items, profile, day);
  const stamp = new Date().toISOString();
  const next: Item[] = [];
  for (const x of items) {
    const change = updates.get(x.id);
    if (!change) { next.push(x); continue; }
    if (JSON.stringify(change.item) !== JSON.stringify(x)) stale();
    const updated = {...x, updatedAt: stamp};
    switch (change.action) {
      case 'remove': break;
      case 'done': next.push({...updated, done: true}); break;
      case 'memo':
        next.push({...updated, kind: 'note', date: '', time: '', deadline: false, dueTime: undefined});
        break;
      case 'schedule': {
        const date = change.date ?? '', time = change.time ?? '';
        const busy = slots.find(s => s.date === date)?.busy;
        const start = minutes(time), end = start + x.duration;
        if (!busy || !time || isDue(x) || (date === day && start <= minute) || end > 1440 ||
          busy.some(y => y.start < end && y.end > start)) return stale();
        busy.push({start, end, title: x.title});
        next.push({...updated, date, time});
        break;
      }
      default: stale();
    }
  }
  return next;
}
