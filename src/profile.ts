import {isWorkingInstruction, memoryInput, type MemoryInput} from './memoryPolicy';
/**
 * What Daru remembers about the person, and the routines it runs on its own.
 * Stored next to the records (profile.json) so the app, the small windows and every
 * AI connected over MCP read the same memory and follow the same routines.
 */
import {addDays, categoryLabel, categoryName, koreanTime, minutes, today, type Item} from './domain';
import {inputCategoryLabels} from './prefs';
import {entriesOf, hm, hours, hourPattern, isFocus, isSleep, peakWindow, topTopics, weekdayPattern, clockWord} from './insights';
import {reminder} from './reminders';
import {overdue, plan} from './rules';
import {cleanDaily, dailyKeys, dailyLabels, defaultDaily, displayDailyItem, SLEEP_CHECK, SLEEP_QUESTION, type DailySettings} from './daily';
import {cleanGuidance, type ReplyGuidance} from './replyGuidance';

export type Memory = {id: string; text: string; source: 'auto' | 'me' | 'conversation'; at: string; kind?: 'personal' | 'commitment'; topic?: string; until?: string; archived?: 'instruction' | 'ended'};

export type RoutineAction = 'brief' | 'backlog' | 'upcoming' | 'remind' | 'ask';
export type Routine = {
  id: string;
  title: string;
  on: boolean;
  /** daily at `time`; weekly on `days` (0 = Sunday) at `time`; every `every` hours between `time` and `until`. */
  repeat: 'daily' | 'weekly' | 'interval';
  time: string;
  days?: number[];
  every?: number;
  until?: string;
  action: RoutineAction;
  /** For 'remind': the message. For 'ask': the request the agent runs. */
  text?: string;
  notify: boolean;
  /** Last time it ran, as "YYYY-MM-DD HH:MM". */
  lastRun?: string;
};

export function displayName(name?: string) {
  return name ? (name.endsWith('님') ? name : name + '님') + ', ' : '';
}

export type Profile = {name?: string; replyGuidance?: ReplyGuidance; daily: DailySettings; memory: Memory[]; hidden: string[]; routines: Routine[]; learnedAt?: string};

const uid = () => Math.random().toString(36).slice(2, 10);

const sleepCheck: Routine = {
  id: SLEEP_CHECK, title: '취침 시간 묻기', on: true, repeat: 'daily', time: '07:30',
  action: 'remind', text: SLEEP_QUESTION, notify: true,
};

const upcoming: Routine = {
  id: 'week-ahead', title: '이번 주 일정과 마감', on: true, repeat: 'interval',
  time: '09:00', every: 4, until: '21:00', action: 'upcoming', notify: false,
};

export const DEFAULT_ROUTINES: Routine[] = [
  upcoming,
  sleepCheck,
  {id: 'morning-brief', title: '오늘 할 일 브리핑', on: true, repeat: 'daily', time: '08:00', action: 'brief', notify: true},
  {id: 'evening-backlog', title: '하루 마무리 못 한 일 정리', on: true, repeat: 'daily', time: '22:00', action: 'backlog', notify: true},
  {id: 'weekly-review', title: '한 주 돌아보기', on: false, repeat: 'weekly', days: [0], time: '20:00', action: 'ask',
    text: '이번 주에 한 일과 못 끝낸 일을 돌아보고 다음 주 계획을 제안해 줘', notify: true},
];

export const emptyProfile = (): Profile => ({daily: defaultDaily(), memory: [], hidden: [], routines: DEFAULT_ROUTINES.map(r => ({...r}))});

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const ACTIONS: Record<RoutineAction, string> = {upcoming: '주요 일정과 마감 알림', brief: '오늘 브리핑', backlog: '못 끝낸 일 정리', remind: '알림만 보내기', ask: '플롭에게 요청'};

/** Keeps only well-formed data; anything odd is dropped rather than trusted. */
export function cleanProfile(raw: unknown): Profile {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Partial<Profile>;
  const memory = (Array.isArray(v.memory) ? v.memory : [])
    .filter(m => m && typeof m.text === 'string' && m.text.trim() && ['auto','me','conversation'].includes(m.source))
    .map(m => {
      const text = m.text.trim().slice(0,300), meta = memoryInput({...m,text});
      const archived = isWorkingInstruction(text) ? 'instruction' as const : m.archived === 'ended' ? 'ended' as const : undefined;
      return {id:String(m.id || uid()),text,source:m.source,at:String(m.at || ''),...meta,...(archived ? {archived} : {})};
    })
    .slice(0, 120);
  const routines = (Array.isArray(v.routines) ? v.routines : emptyProfile().routines)
    .filter(r => r && typeof r.title === 'string' && r.title.trim() && TIME.test(r.time) && ['daily', 'weekly', 'interval'].includes(r.repeat) && r.action in ACTIONS)
    .map(r => r.id === SLEEP_CHECK && r.repeat === 'interval' ? {...r, repeat: 'daily' as const} : r)
    .map(r => ({
      id: String(r.id || uid()),
      title: r.id === SLEEP_CHECK && r.title.trim() === '수면 시간 묻기' ? sleepCheck.title : r.title.trim().slice(0, 80),
      on: r.on !== false, repeat: r.repeat, time: r.time,
      ...(r.repeat === 'weekly' ? {days: [...new Set((r.days ?? []).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort()} : {}),
      ...(r.repeat === 'interval' ? {every: Math.min(12, Math.max(1, Math.round(Number(r.every) || 3))), until: TIME.test(r.until ?? '') ? r.until : '22:00'} : {}),
      action: r.action, ...(typeof r.text === 'string' && r.text.trim() ? {text: r.text.trim().slice(0, 500)} : {}),
      notify: r.notify !== false, ...(typeof r.lastRun === 'string' ? {lastRun: r.lastRun} : {}),
    }))
    .slice(0, 42);
  const hidden = (Array.isArray(v.hidden) ? v.hidden : []).filter(x => typeof x === 'string').slice(0, 200);
  // Previous versions stored only reminder routines. Once the new settings exist,
  // never add a deleted check-in again.
  if (!v.daily && !routines.some(r => r.id === SLEEP_CHECK)) routines.push({...sleepCheck});
  if (!v.daily && !routines.some(r => r.id === upcoming.id)) routines.push({...upcoming});
  const name = typeof v.name === 'string' ? v.name.trim().replace(/\s+/g, ' ').slice(0, 30) : undefined;
  const replyGuidance = cleanGuidance(v.replyGuidance);
  return {name, ...(replyGuidance ? {replyGuidance} : {}), daily: cleanDaily(v.daily), memory, hidden, routines, ...(typeof v.learnedAt === 'string' ? {learnedAt: v.learnedAt} : {})};
}

// ---------------------------------------------------------------------------
// Routines
// ---------------------------------------------------------------------------

const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
const korTime = koreanTime;

export function describeSchedule(r: Routine) {
  if (r.repeat === 'interval') return `매 ${r.every}시간, ${korTime(r.time)} – ${korTime(r.until ?? '22:00')}`;
  if (r.repeat === 'weekly') {
    const days = r.days ?? [];
    const label = days.length === 7 ? '매일' : days.join() === '1,2,3,4,5' ? '평일' : days.join() === '0,6' ? '주말' : `매주 ${days.map(d => DAY_NAMES[d]).join('·')}요일`;
    return `${label} ${korTime(r.time)}`;
  }
  return `매일 ${korTime(r.time)}`;
}

const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

/** Scheduled minutes of the day for this routine on `date`. */
function slots(r: Routine, date: string) {
  if (r.repeat === 'weekly' && !(r.days ?? []).includes(weekdayOf(date))) return [];
  const start = minutes(r.time);
  if (r.repeat !== 'interval' || r.id === SLEEP_CHECK) return [start];
  const end = minutes(r.until ?? '22:00'), step = (r.every ?? 3) * 60, list: number[] = [];
  for (let m = start; m <= end; m += step) list.push(m);
  return list;
}

const stamp = (date: string, m: number) => `${date} ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/**
 * The slot a routine should run for now, if any: the latest one already passed today,
 * not run yet, and at most `grace` minutes late (so a Mac that was asleep still catches up).
 */
export function dueSlot(r: Routine, date: string, clock: number, grace = 180) {
  if (!r.on) return undefined;
  if (r.action === 'upcoming' && r.repeat === 'interval' && clock > minutes(r.until ?? '22:00')) return undefined;
  if (r.id === SLEEP_CHECK) {
    if (r.lastRun?.startsWith(date + ' ')) return undefined;
    grace = 6 * 60;
  }
  const passed = slots(r, date).filter(m => m <= clock && clock - m <= grace);
  if (!passed.length) return undefined;
  const at = stamp(date, passed[passed.length - 1]);
  return r.lastRun && r.lastRun >= at ? undefined : at;
}

export function nextRun(r: Routine, date: string, clock: number) {
  if (!r.on) return undefined;
  for (let i = 0; i < 8; i++) {
    const d = addDays(date, i);
    if (r.id === SLEEP_CHECK && r.lastRun?.startsWith(d + ' ')) continue;
    const m = slots(r, d).find(x => i > 0 || x > clock);
    if (m !== undefined) return stamp(d, m);
  }
  return undefined;
}

/** One line for a system notification when a routine runs. */
export function routineNotice(r: Routine, items: Item[], date = today(), clock = -1) {
  // Scheduled desktop notifications read the file directly, outside the renderer.
  items = items.map(displayDailyItem);
  if (r.action === 'upcoming') return {title: r.title, body: reminder(items, date, clock)?.text ?? ''};
  if (r.action === 'brief') {
    const p = plan(items, date, clock);
    const head = p.open.length ? `오늘 남은 일 ${p.open.length}개` : '오늘 잡힌 일이 없어요';
    const next = p.next ? ` · 다음 ${koreanTime(p.next.time)} ${p.next.title}` : p.open[0] ? ` · ${p.open[0].title}` : '';
    return {title: r.title, body: head + next + (p.backlog.length ? ` · 못 끝낸 일 ${p.backlog.length}개` : '')};
  }
  if (r.action === 'backlog') {
    const {all: left} = overdue(items, date, clock);
    return {title: r.title, body: left.length ? `시간이 지났는데 못 끝낸 일 ${left.length}개 · ‘${left[0].title}’` : '오늘 할 일을 모두 끝냈어요. 수고했어요!'};
  }
  return {title: r.title, body: r.text ?? '플롭이 할 일을 준비했어요.'};
}

// ---------------------------------------------------------------------------
// Memory: what the records say about the person, refreshed as they change
// ---------------------------------------------------------------------------

/** The middle value: one odd day (a nap, a late lunch) does not move it. */
const median = (list: number[]) => {
  const sorted = [...list].sort((a, b) => a - b), mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const DAYS_MON = ['월', '화', '수', '목', '금', '토', '일'];

/** Plain facts learned from the last 8 weeks of records, each keyed so it can be replaced or hidden. */
export function learnFacts(items: Item[], now = today()): {key: string; text: string}[] {
  const facts: {key: string; text: string}[] = [];
  const from = addDays(now, -56);
  const recent = items.filter(x => x.date >= from && x.date <= now);
  const entries = entriesOf(recent);
  const focus = entries.filter(isFocus);
  const days = new Set(focus.map(e => e.date)).size;

  if (days >= 5) {
    const total = focus.reduce((a, e) => a + e.minutes, 0);
    facts.push({key: 'focus-daily', text: `최근 8주 동안 ${days}일 집중했고, 집중한 날 평균 ${hm(total / Math.max(1, days))} 했어요.`});
    const peak = peakWindow(hourPattern(entries, now));
    if (peak) facts.push({key: 'focus-peak', text: `${clockWord(peak.start * 60)}–${clockWord(peak.end * 60)}에 집중 기록이 가장 많아요 (집중 시간의 ${peak.share}%).`});
    const week = weekdayPattern(entries, now);
    if (week && days >= 21 && new Set(focus.map(e => weekdayOf(e.date))).size === 7 && new Set(week).size > 1) {
      const order = week.map((m, i) => [m, i]).sort((a, b) => b[0] - a[0]);
      facts.push({key: 'focus-weekday', text: `최근 기록에서는 ${DAYS_MON[order[0][1]]}요일에 집중 시간이 가장 길고, ${DAYS_MON[order[6][1]]}요일에 가장 짧아요.`});
    }
    const dates = Array.from({length: 57}, (_, i) => addDays(from, i));
    const topics = topTopics(entries, dates, 3);
    if (topics.length) facts.push({key: 'focus-topics', text: `요즘 많이 하는 일: ${topics.map(t => `${t.topic}(${hours(t.minutes)})`).join(', ')}.`});
  }

  // Sleep and meals: when they usually happen.
  // Night sleep only (8 PM–6 AM), counted from noon so 11 PM and 1 AM sit side by side.
  const sleep = entries.filter(e => e.sleep && e.start !== null && (e.start >= 20 * 60 || e.start < 6 * 60)).map(e => (e.start! + 12 * 60) % 1440);
  if (sleep.length >= 5) facts.push({key: 'sleep', text: `보통 ${clockWord((Math.round(median(sleep) / 15) * 15 + 12 * 60) % 1440)}쯤 잠들어요.`});
  const meals = recent.filter(x => x.done && x.time && /점심|저녁|아침|식사/.test(x.title));
  for (const [word, label] of [['점심', '점심'], ['저녁', '저녁']] as const) {
    const list = meals.filter(x => x.title.includes(word)).map(x => minutes(x.time));
    if (list.length >= 4) facts.push({key: `meal-${word}`, text: `${label}은 보통 ${clockWord(Math.round(median(list) / 15) * 15)}에 먹어요.`});
  }

  // Routines the person keeps: titles that repeat at about the same time.
  const repeated = new Map<string, number[]>();
  for (const x of recent) if (x.done && x.time && x.kind !== 'note' && !isSleep(x.title) && (x.routine || /기상|운동|산책|헬스|러닝|요가/.test(x.title))) {
    const key = x.title.replace(/\s+/g, ' ').trim();
    repeated.set(key, [...(repeated.get(key) ?? []), minutes(x.time)]);
  }
  const habits = [...repeated.entries()].filter(([, list]) => list.length >= 4).sort((a, b) => b[1].length - a[1].length).slice(0, 4);
  if (habits.length) facts.push({key: 'habits', text: `자주 지키는 루틴: ${habits.map(([t, list]) => `${t} ${clockWord(Math.round(median(list) / 15) * 15)}`).join(', ')}.`});

  // How plans hold up.
  const planned = recent.filter(x => x.kind === 'task' && x.date < now && !x.routine);
  if (planned.length >= 10) {
    const done = planned.filter(x => x.done).length;
    const byCat = new Map<string, {all: number; done: number}>();
    for (const x of planned) {
      const c = categoryName(x.category), row = byCat.get(c) ?? {all: 0, done: 0};
      row.all += 1; if (x.done) row.done += 1;
      byCat.set(c, row);
    }
    const slip = [...byCat.entries()].filter(([, r]) => r.all >= 4).sort((a, b) => a[1].done / a[1].all - b[1].done / b[1].all)[0];
    facts.push({key: 'follow-through', text: `계획한 할 일 ${planned.length}개 중 ${done}개를 끝냈어요.${slip && slip[1].done / slip[1].all < done / planned.length ? ` ${categoryLabel(slip[0], inputCategoryLabels())} 일이 가장 자주 밀려요.` : ''}`});
  }
  return facts;
}

/** Replaces the learned facts, keeping what the person wrote and what they asked to forget. */
export function refreshMemory(profile: Profile, items: Item[], now = today()): Profile {
  const at = new Date().toISOString();
  const auto = learnFacts(items, now).filter(f => !profile.hidden.includes(f.key))
    .map(f => ({id: `auto:${f.key}`, text: f.text, source: 'auto' as const, at}));
  return {...profile, memory: [...retireMemories(cleanProfile(profile),items,now).memory.filter(m => m.source !== 'auto'), ...auto], learnedAt: now};
}

export const shouldRelearn = (profile: Profile, now = today()) => profile.learnedAt !== now;

/** End only on an explicit end date or a completed record about the same activity. */
export function retireMemories(profile: Profile, items: Item[], now = today()): Profile {
  let changed = false;
  const memory = profile.memory.map(m => {
    if (m.archived || m.kind !== 'commitment') return m;
    const ended = (m.until && m.until < now) || (m.topic && items.some(x => x.done && x.date <= now && x.date >= m.at.slice(0,10)
      && x.title.includes(m.topic!) && /종료|수료|종강|해산|마지막 모임/.test(x.title)));
    if (!ended) return m;
    changed = true; return {...m, archived:'ended' as const};
  });
  return changed ? {...profile,memory} : profile;
}

export function addMemory(profile: Profile, input: MemoryInput, source: 'me' | 'conversation' = 'me'): Profile {
  const clean = memoryInput(input);
  if (!clean || profile.memory.some(m => !m.archived && m.text === clean.text)) return profile;
  return {...profile, memory: [...profile.memory, {id: uid(), ...clean, source, at: new Date().toISOString()}]};
}

/** What an AI gets: the memory as short lines and the active routines. */
export function profileForAgent(profile: Profile) {
  return {
    ...(profile.name ? {preferred_name: displayName(profile.name).slice(0, -2)} : {}),
    about_me: cleanProfile(profile).memory.filter(m => !m.archived && (!m.until || m.until >= today())).map(m => m.text),
    daily_schedule: dailyKeys.filter(k => profile.daily.slots[k].on).map(k => {
      const {start, end} = profile.daily.slots[k];
      return `${dailyLabels[k]} ${start}–${end}`;
    }),
    routines: profile.routines.filter(r => r.on).map(r => `${r.title} (${describeSchedule(r)})`),
  };
}
