import {addDays, splitAtMidnight, validDate, weekday, type Item} from './domain';

/** Finite local occurrences. Each can be moved, skipped or completed independently. */
export type Repeat = 'once' | 'daily' | 'weekdays' | 'weekly';
export type RepeatChoice = {mode: Repeat; count: number; stop?: boolean};
export const once: RepeatChoice = {mode: 'once', count: 1};

export function repeatDates(start: string, {mode, count}: RepeatChoice) {
  if (mode === 'once') return [start];
  if (!validDate(start) || !Number.isInteger(count) || count < 2 || count > 52) return [];
  const dates = [start];
  while (dates.length < count) {
    let date = addDays(dates.at(-1)!, mode === 'weekly' ? 7 : 1);
    if (mode === 'weekdays') while ([0, 6].includes(weekday(date))) date = addDays(date, 1);
    dates.push(date);
  }
  return dates;
}

export function laterInSeries(x: Item, start: Item) {
  return !!start.seriesId && x.id !== start.id && x.seriesId === start.seriesId && !x.done && x.date > start.date;
}

/** Build a single undoable write. Never copy an external calendar identity or a completion log. */
export function saveOccurrences(all: Item[], draft: Item, original: Item | undefined, choice: RepeatChoice) {
  const dates = repeatDates(draft.date, choice);
  if (!dates.length) throw Error('반복할 날짜와 횟수를 확인해 주세요.');
  const repeating = choice.mode !== 'once';
  if (repeating && (draft.google || draft.seriesId || draft.kind === 'note')) throw Error('이 일정은 반복할 수 없어요.');
  const stamp = new Date().toISOString();
  const first = {...draft, updatedAt: stamp};
  if (repeating) {
    first.seriesId = crypto.randomUUID();
    first.routine = true;
  }
  const result = all.filter(x => !(choice.stop && original && laterInSeries(x, original)));
  const index = result.findIndex(x => x.id === draft.id);
  if (index !== -1) result[index] = first;
  else result.push(...splitAtMidnight(first, crypto.randomUUID()));
  for (const date of dates.slice(1)) {
    const copy = {...first, date, id: crypto.randomUUID(), done: false, source: '반복 일정',
      google: undefined, studyLog: undefined, sleepWakeDate: undefined};
    result.push(...splitAtMidnight(copy, crypto.randomUUID()));
  }
  return result;
}
