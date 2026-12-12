import {addDays, clock, minutes, mondayOf, today, validDate, type Item} from './domain';
import type {AgentReply} from './agent';
import type {ChatEntry} from './chatStore';
import type {Profile} from './profile';

export const dailyLabels = {sleep: '취침', breakfast: '아침 식사', lunch: '점심 식사', dinner: '저녁 식사'};
export type DailyKey = keyof typeof dailyLabels;
type Slot = {on: boolean; start: string; end: string};
export type DailySettings = {slots: Record<DailyKey, Slot>; skipped: string[]};
export const dailyKeys = Object.keys(dailyLabels) as DailyKey[];
export const defaultDaily = (): DailySettings => ({
  slots: {
    sleep: {on: true, start: '00:00', end: '07:30'},
    breakfast: {on: false, start: '08:00', end: '08:30'},
    lunch: {on: true, start: '12:00', end: '13:00'},
    dinner: {on: true, start: '18:30', end: '19:30'},
  },
  skipped: [],
});

const slotId = (date: string, key: DailyKey | 'bed') => `daily:${date}:${key}`;
const DAILY_ID = /^daily:(\d{4}-\d{2}-\d{2}):(bed|sleep|breakfast|lunch|dinner)$/;
export const isDaily = (x: Item) => DAILY_ID.test(x.id);
export function dailyKey(item: Item): DailyKey | undefined {
  const key = DAILY_ID.exec(item.id)?.[2];
  return key === 'bed' ? 'sleep' : key as DailyKey | undefined;
}

export type DailyTime = Pick<Slot, 'start' | 'end'>;

// A calendar edit must not restore disabled slots, skipped days or an old reminder.
export function changeDailyTimes(profile: Profile, changes: Partial<Record<DailyKey, DailyTime>>): Profile {
  const slots = {...profile.daily.slots};
  for (const key of dailyKeys) {
    const change = changes[key];
    if (change) slots[key] = {...slots[key], start: change.start, end: change.end};
  }
  const before = profile.daily.slots.sleep.end;
  const routines = slots.sleep.end === before ? profile.routines : profile.routines.map(r =>
    r.id === SLEEP_CHECK && r.time === before ? {...r, time: slots.sleep.end} : r);
  return {...profile, routines, daily: {...profile.daily, slots}};
}

/** One half of a split night cannot tell us the other half's start or end. */
export function dailyTimeDraft(slot: DailyTime, original: Item, draft: Item): DailyTime {
  if (!draft.time || (draft.time === original.time && draft.duration === original.duration)) return slot;
  const end = clock((minutes(draft.time) + draft.duration) % 1440);
  if (original.id.endsWith(':bed')) return {start: draft.time, end: slot.end};
  if (original.id.endsWith(':sleep') && slot.end < slot.start) return {start: slot.start, end};
  return {start: draft.time !== original.time ? draft.time : slot.start, end};
}
/** Only untouched placeholders can be discarded and rebuilt from the current settings. */
export function isDailyPlan(x: Item) {
  if (x.updatedAt !== '' || x.done || !x.routine || x.source !== '매일 반복' || x.kind !== 'task') return false;
  const match = DAILY_ID.exec(x.id);
  if (!match || match[1] !== x.date || !x.time) return false;
  const key = match[2] === 'bed' ? 'sleep' : match[2] as DailyKey;
  return (x.title === dailyLabels[key] || (key === 'sleep' && x.title === '수면'))
    && x.category === '생활·식사' && x.list === '일상' && x.priority === '보통' && !x.tags
    && !x.color && !x.google && x.monthly == null && x.deadline == null && !x.dueTime && !x.studyLog && !x.sleepWakeDate;
}

/** Adapt legacy generated labels in memory without rewriting records on startup. */
export function displayDailyItem(x: Item): Item {
  if (x.kind === 'note' || (x.title !== '수면' && x.source !== '수면 기록')) return x;
  const key = DAILY_ID.exec(x.id)?.[2];
  if (key !== 'bed' && key !== 'sleep') return x;
  const title = x.title === '수면' ? dailyLabels.sleep : x.title;
  const source = x.source === '수면 기록' ? '취침 기록' : x.source;
  return {...x, title, source};
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export function validSlot(key: DailyKey, slot: Slot) {
  if (typeof slot.start !== 'string' || typeof slot.end !== 'string' || !TIME.test(slot.start) || !TIME.test(slot.end)) return false;
  const span = minutes(slot.end) - minutes(slot.start);
  return key === 'sleep' ? (span + 1440) % 1440 >= 15 && (span + 1440) % 1440 <= 1080 : span >= 15;
}

export function cleanDaily(raw?: DailySettings): DailySettings {
  const daily = defaultDaily();
  for (const key of dailyKeys) {
    const slot = raw?.slots?.[key];
    if (slot && validSlot(key, slot)) daily.slots[key] = {
      on: typeof slot.on === 'boolean' ? slot.on : daily.slots[key].on, start: slot.start, end: slot.end,
    };
  }
  if (Array.isArray(raw?.skipped)) {
    daily.skipped = [...new Set(raw.skipped.filter(id => typeof id === 'string' && DAILY_ID.test(id) && validDate(id.slice(6, 16))))].slice(-10000);
  }
  return daily;
}

/** An exception is keyed by the scheduled day, so dragging an occurrence never brings it back. */
export function skipDaily(p: Profile, x: Item, skip = true): Profile {
  if (!isDaily(x)) return p;
  const skipped = p.daily.skipped.filter(id => id !== x.id);
  if (skip) skipped.push(x.id);
  return {...p, daily: {...p.daily, skipped}};
}

const planned = (key: DailyKey | 'bed', date: string, time: string, duration: number): Item => ({
  id: slotId(date, key), date, time, duration, title: dailyLabels[key === 'bed' ? 'sleep' : key],
  kind: 'task', category: '생활·식사', list: '일상', tags: '', priority: '보통', done: false,
  routine: true, source: '매일 반복', updatedAt: '',
});

const plainSleep = /^(?:취침|수면|잠|잠자기|밤잠|낮잠)(?:시간|기록|하기|루틴)?$/;
const plainMeal = /^(?:(?:아침|점심|저녁)(?:밥|식사)?|식사|밥|조식|중식|석식|브런치|야식)(?:먹기|먹음|하기|시간|기록|루틴|및휴식|후휴식)?$/;

export function isPanelTask(item: Item) {
  return item.kind === 'task' && !!item.date && !item.routine && !isDaily(item) && !routineIcon(item);
}

/** A lunch appointment can replace a meal without being an everyday routine. */
export function routineIcon<T extends Pick<Item, 'title' | 'kind'>>(item: T): 'sleep' | 'meal' | null {
  if (item.kind === 'note') return null;
  const title = item.title.replace(/\s+/g, '').replace(/^(?:매일|일상|루틴)/, '');
  if (plainSleep.test(title)) return 'sleep';
  return plainMeal.test(title) ? 'meal' : null;
}

export const isNightSleep = (x: Item) => x.kind !== 'note' && !!x.time && /^(?:취침|수면|잠|잠자기|밤잠)(?:\s*(?:시간|기록|하기))?$/.test(x.title.trim());
// A completed bedtime slice alone doesn't tell us when the person woke up.
export const wokeAtMidnight = (x: Item) => !!x.sleepWakeDate && x.done && isNightSleep(x)
  && minutes(x.time) + x.duration === 1440 && x.sleepWakeDate === addDays(x.date, 1);
const evening = (x: Item) => minutes(x.time) >= 18 * 60;
const morning = (x: Item) => minutes(x.time) < 12 * 60;

function mealSlot(x: Item): Exclude<DailyKey, 'sleep'> | undefined {
  if (x.kind === 'note') return;
  const title = x.title.replace(/\s/g, '');
  // A late lunch still replaces lunch only, even when it falls in the dinner window.
  if (/아침(?:밥|식사|먹|약속|$)|조식/.test(title)) return 'breakfast';
  if (/점심(?:밥|식사|먹|약속|시간|모임|회식|$)|^중식$/.test(title)) return 'lunch';
  if (/저녁(?:밥|식사|먹|약속|회식|$)|석식/.test(title)) return 'dinner';
  if (!x.time || !/(?:식사|밥먹|^밥$|브런치|회식|외식)/.test(title)) return;
  const hour = minutes(x.time) / 60;
  return hour < 10.5 ? 'breakfast' : hour < 16 ? 'lunch' : 'dinner';
}

/** Only materialize visible plans. Unchanged plans never reach records, stats or overdue tasks. */
export function dailyItems(items: Item[], profile: Profile, dates: string[], now = today()): Item[] {
  const {slots, skipped} = profile.daily;
  const sunday = addDays(mondayOf(now), 6);
  const known = new Set(skipped);
  const result: Item[] = [];
  const byDay = new Map<string, Item[]>();
  for (const x of items) {
    // Rebuild any cached plans after a week change, a skip or a settings change.
    if (isDailyPlan(x)) continue;
    result.push(x);
    known.add(x.id);
    if (!byDay.has(x.date)) byDay.set(x.date, []);
    byDay.get(x.date)!.push(x);
  }
  const add = (x: Item) => { if (x.duration > 0 && !known.has(x.id)) { result.push(x); known.add(x.id); } };
  function addMidnightSleep(date: string, end: number) {
    if (!end || known.has(slotId(date, 'sleep'))) return;
    const previous = byDay.get(addDays(date, -1)) ?? [];
    if (previous.some(x => wokeAtMidnight(x) || (isNightSleep(x) && minutes(x.time) + x.duration > 1440))) return;
    // Follow only the uninterrupted run of scheduled time that covers midnight.
    // A later meeting after a free gap must not push the whole night forward.
    const spans = [...previous, ...(byDay.get(date) ?? [])]
      .filter(x => x.time && x.kind !== 'note')
      .map(x => ({start: minutes(x.time) - (x.date === date ? 0 : 1440), duration: x.duration}))
      .sort((a, b) => a.start - b.start);
    let start = 0;
    for (const span of spans) {
      if (span.start > start) break;
      start = Math.max(start, span.start + span.duration);
    }
    // An unchanged short slice can belong to a longer night crossing midnight.
    if (start > 0 && end - start < 15) return;
    add(planned('sleep', date, clock(start), end - start));
  }
  for (const date of new Set(dates)) {
    if (date < now || date > sunday) continue;
    const onDay = byDay.get(date) ?? [];
    const meals = new Set(onDay.map(mealSlot));
    for (const key of dailyKeys) {
      const slot = slots[key];
      if (!slot.on) continue;
      const start = minutes(slot.start), end = minutes(slot.end);
      if (key !== 'sleep') {
        if (!meals.has(key)) add(planned(key, date, slot.start, end - start));
      } else if (end > start) {
        if (onDay.some(x => isNightSleep(x) && morning(x) === (start < 720))) continue;
        if (start === 0) addMidnightSleep(date, end);
        else if (!(start < 720 && byDay.get(addDays(date, -1))?.some(wokeAtMidnight)))
          add(planned('sleep', date, slot.start, end - start));
      } else {
        // A night crossing midnight occupies two calendar columns. Both parts belong to the wake date.
        const tomorrow = byDay.get(addDays(date, 1)) ?? [];
        if (!onDay.some(x => isNightSleep(x) && evening(x)) && !tomorrow.some(x => isNightSleep(x) && morning(x) && x.done)) {
          add(planned('bed', date, slot.start, 1440 - start));
        }
        if (!onDay.some(x => isNightSleep(x) && morning(x))) addMidnightSleep(date, end);
      }
    }
  }
  return result;
}

export function hasSleepRecord(items: Item[], now = today()) {
  return items.some(x => x.done && isNightSleep(x) && ((x.date === now && (morning(x) || x.sleepWakeDate === now))
    || (x.sleepWakeDate === now && wokeAtMidnight(x))));
}

export const SLEEP_CHECK = 'sleep-check';
export const SLEEP_QUESTION = '어젯밤 몇 시에 주무셨어요? 오늘은 몇 시에 일어나셨어요?';
export const SKIP_SLEEP = '오늘 취침 기록 건너뛰기';
const timeWord = /(?<!\d)(오전|오후|새벽|아침|저녁|밤|낮)?\s*(\d{1,2})(?::(\d{2})(?!\d)|\s*시(?!간)(?:\s*(?:(\d{1,2})\s*분|(반)))?)/g;
const durationWord = /(?<![\d.])(\d{1,2})\s*시간(?:\s*(?:(\d{1,2})\s*분|(반)))?/g;
function parseClock(m: RegExpMatchArray, bedtime: boolean) {
  const [, period, h, mm, min, half] = m;
  let hour = Number(h);
  const minute = Number(mm ?? min ?? (half ? 30 : 0));
  if (hour === 24 && minute === 0 && !period) return 0;
  if (hour > 23 || minute > 59 || (period && hour > 12)) return null;
  if (period) {
    hour %= 12;
    if (/오후|저녁|낮/.test(period) || (period === '밤' && hour >= 6)) hour += 12;
  } else if (bedtime && !h.startsWith('0') && hour >= 7 && hour <= 12) {
    hour = (hour + 12) % 24;
  }
  return hour * 60 + minute;
}

/** Local check-in, including a one-time follow-up when only one clock was supplied. */
export function sleepReply(input: string, items: Item[], history: ChatEntry[], now = today()): AgentReply | undefined {
  const last = history.slice().reverse().find(e => !e.proactive || e.routine?.startsWith(SLEEP_CHECK + '@'));
  const previous = last?.role === 'agent' && Number.isFinite(last.at) && today(new Date(last.at)) === now
    ? /^(취침|기상) 시간은 (\d\d:\d\d)이에요\./.exec(last.text) : null;
  const asked = !!previous || history.slice(-5).reverse().some((e, i, seq) =>
    (e.routine?.startsWith(`${SLEEP_CHECK}@${now} `) || (e.role === 'agent' && e.text.includes(SLEEP_QUESTION)
      && Number.isFinite(e.at) && today(new Date(e.at)) === now)) && !seq.slice(0, i).some(p => !p.proactive));
  const answer = (text: string): AgentReply => ({by: '플롭', text});
  if (input.trim() === SKIP_SLEEP || input.trim() === '오늘 수면 기록 건너뛰기'
      || (asked && /^(?:오늘 (?:취침|수면) 기록 건너뛰기|건너뛰기|건너뛸게|오늘은? 패스|패스|모르겠어|기억 안 나)[.! ]*$/.test(input.trim()))) {
    return answer('오늘은 취침 기록을 건너뛸게요.');
  }
  if (/내일|모레|그제|그저께|예정|계획|알림|알람|예약|낮잠|취소|삭제|[?？]/.test(input)) return;
  if (/오늘\s*(?:밤|저녁)|오늘\s*(?:1[89]|2[0-3])\s*(?:시|:)|잘\s*예정|잘게|자려고|잘래/.test(input)) return;
  const text = input.replace(/수면/g, '취침').replace(/자정/g, '00:00').replace(/정오/g, '오후 12:00');
  const times = [...text.matchAll(timeWord)];
  const lengths = [...text.matchAll(durationWord)];
  const explicit = /잤|자고|잠들|잔다|일어났|일어남|깼|기상|취침/.test(text);
  const onlyTimes = !text.replace(timeWord, '').replace(durationWord, '').replace(/오늘|어제|부터|까지|쯤|에서|이요|요|[.,~–ㅡ\s/-]/g, '');
  if ((!times.length && !lengths.length) || (!explicit && !(asked && onlyTimes))) return;
  if (/약속|수업|회의|추가해|일정|운동|마감|할 일|브리핑|잠들기|일어나기|자고 싶|잘 거|일어날/.test(text)) return;
  const unclear = () => answer('잠든 시간과 일어난 시간을 알려 주세요. 예를 들어 “밤 11시 반에 자고 오전 7시에 일어났어요”처럼 답해 주세요.');
  if ((!times.length && !previous) || times.length > 2 || lengths.length > 1) return unclear();
  const length = lengths[0];
  const span = length && Number(length[1]) * 60 + Number(length[2] ?? (length[3] ? 30 : 0));
  if (length && (Number(length[2] ?? 0) >= 60 || span < 15 || span > 1080)) return unclear();
  const wakeFirst = /기상|일어났|일어남|깼/.test(text.split(/취침|잤|자고|잠들/)[0]);
  let bed: number | null = null, wake: number | null = null;
  if (times.length < 2) {
    const wakeOnly = times.length === 0 ? previous?.[1] === '기상' : wakeFirst
      || (length && length.index! < times[0].index! && /기상|일어났|일어남|깼/.test(text))
      || (previous?.[1] === '취침' && !/취침|잤|자고|잠들/.test(text));
    const value = times.length ? parseClock(times[0], !wakeOnly) : minutes(previous![2]);
    if (value === null) return unclear();
    if (length) {
      bed = wakeOnly ? (value - span + 1440) % 1440 : value;
      wake = wakeOnly ? value : (value + span) % 1440;
    } else {
      if (!previous || previous[1] === (wakeOnly ? '기상' : '취침')) {
        return answer(wakeOnly ? `기상 시간은 ${clock(value)}이에요. 몇 시에 주무셨어요?` : `취침 시간은 ${clock(value)}이에요. 오늘 몇 시에 일어나셨어요?`);
      }
      bed = wakeOnly ? minutes(previous[2]) : value;
      wake = wakeOnly ? value : minutes(previous[2]);
    }
  } else {
    bed = parseClock(times[wakeFirst ? 1 : 0], true);
    wake = parseClock(times[wakeFirst ? 0 : 1], false);
  }
  if (bed === null || wake === null) return unclear();
  const duration = (wake - bed + 1440) % 1440;
  if (duration < 15 || duration > 1080 || (length && duration !== span)) return unclear();

  const yesterday = addDays(now, -1);
  const relevant = items.filter(x => isNightSleep(x) && ((x.date === now && (morning(x) || x.sleepWakeDate === now))
    || (x.date === yesterday && (evening(x) || x.id === slotId(yesterday, 'bed')))));
  const parts: Item[] = [];
  if (bed > wake) parts.push(planned('bed', yesterday, clock(bed), 1440 - bed));
  if (wake > 0) parts.push(planned('sleep', now, clock(bed > wake ? 0 : bed), bed > wake ? wake : wake - bed));
  const originals = relevant.filter(x => !isDailyPlan(x));
  const matches = (x: Item) => parts.some(p => p.date === x.date && p.time === x.time && p.duration === x.duration);
  if (originals.length && hasSleepRecord(originals, now) && originals.every(x => x.done && matches(x)) && parts.every(p => originals.some(x => x.date === p.date))) {
    return answer('같은 시간에 이미 취침 기록이 있어요.');
  }
  // Manual entries may carry notes or other metadata. Never silently replace or remove one.
  if (new Set(originals.map(x => x.date)).size !== originals.length || originals.some(x => !isDaily(x) && !matches(x)) || parts.some(p => items.some(x => x.id === p.id && !relevant.includes(x)))) {
    return answer('이날에 직접 적은 취침 기록이 있어요. 시간표에서 기존 기록을 확인해 주세요.');
  }
  const stamp = new Date().toISOString();
  const updated = parts.map(p => {
    const before = originals.find(x => x.date === p.date);
    return {...(before ?? p), time: p.time, duration: p.duration, done: true, updatedAt: stamp,
      sleepWakeDate: p === parts.at(-1) ? now : undefined, source: before?.source || '취침 기록'};
  });
  const next = [...items.filter(x => !relevant.includes(x)), ...updated];
  const hours = Math.floor(duration / 60), mins = duration % 60;
  const amount = [hours && `${hours}시간`, mins && `${mins}분`].filter(Boolean).join(' ');
  return {
    text: `${clock(bed)}에 잠들고 ${clock(wake)}에 일어나셨어요. 총 ${amount} 주무신 것으로 기록했어요.`, by: '플롭', next,
    changes: [`${bed > wake ? '어제' : '오늘'} ${clock(bed)} – 오늘 ${clock(wake)}`],
    undo: {previous: originals, added: updated.filter(x => !originals.some(o => o.id === x.id)).map(x => x.id)},
  };
}
