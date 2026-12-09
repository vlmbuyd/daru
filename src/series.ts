import {addDays, minutes, splitAtMidnight, validDate, weekday, type Item} from './domain';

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
    const copy = {...first, continuationOf: undefined, date, id: crypto.randomUUID(), done: false, source: '반복 일정',
      google: undefined, studyLog: undefined, sleepWakeDate: undefined};
    result.push(...splitAtMidnight(copy, crypto.randomUUID()));
  }
  return result;
}

// Only mirror titles and explicit completion changes, never move the adjacent slice.
// Older imported pairs have no link. Only accept an explicit, unique continuation.
export function syncOvernightEdits(before: Item[], after: Item[]) {
  const old = new Map(before.map(x => [x.id, x]));
  const edited = after.filter(x => old.has(x.id) && (old.get(x.id)!.title !== x.title || old.get(x.id)!.done !== x.done));
  if (!edited.length) return after;
  const changed = new Map(edited.map(x => [x.id, x]));
  const next = new Map(after.map(x => [x.id, x]));
  const patch = new Map<string, Item>();
  const plain = (s:string) => s.replace(/ 이어 (보기|하기)(?=\s|$)/, ' $1');
  const heads = new Map<string,Item[]>();
  for (const head of before) {
    if (!head.time || !head.date || head.google || minutes(head.time) + head.duration !== 1440) continue;
    const date = addDays(head.date,1);
    const bucket = heads.get(date) ?? [];
    bucket.push(head);
    heads.set(date,bucket);
  }
  const paired = new Map<string,Item[]>();
  for (const tail of before) {
    if (tail.google || tail.time !== '00:00' || !tail.date || (!tail.continuationOf && plain(tail.title) === tail.title)) continue;
    const candidates = (heads.get(tail.date) ?? []).filter(x => x.kind === tail.kind
      && (tail.continuationOf ? tail.continuationOf === x.id && tail.title === x.title
        : x.source === tail.source && plain(tail.title) === x.title));
    if (candidates.length !== 1) continue;
    const key = candidates[0].id;
    const bucket = paired.get(key) ?? [];
    bucket.push(tail);
    paired.set(key,bucket);
  }
  for (const [id,tails] of paired) {
    if (tails.length !== 1) continue;
    const head = old.get(id)!, tail = tails[0];
    if (changed.has(head.id) === changed.has(tail.id)) continue;
    const from = changed.get(head.id) ?? changed.get(tail.id)!;
    const other = next.get(from.id === head.id ? tail.id : head.id);
    if (!other || !from.date || !other.date) continue;
    const first = from.id === head.id ? from : other, last = from.id === head.id ? other : from;
    if (!first.time || minutes(first.time) + first.duration !== 1440 || last.time !== '00:00' || addDays(first.date,1) !== last.date) continue;
    const prior = old.get(from.id)!;
    const done = prior.done !== from.done ? from.done : other.done;
    const title = prior.title === from.title ? other.title : tail.continuationOf ? from.title : from.id === tail.id ? plain(from.title)
      : from.title.replace(/ (보기|하기)(?=\s|$)/, ' 이어 $1');
    if (title.length <= 2000 && (other.title !== title || other.done !== done))
      patch.set(other.id, {...other, title, done, updatedAt: from.updatedAt});
  }
  return patch.size ? after.map(x => patch.get(x.id) ?? x) : after;
}
