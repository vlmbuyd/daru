/**
 * What the chat model can do beyond the records sent with a request:
 * look records up anywhere in the history, and change the app itself
 * (daily sleep and meal times, routines, memory) or open a screen.
 */
import {categoryLabel, categoryName, compactCategory, isDue, validDate, type CategoryLabels, type Item} from './domain';
import {dailyKeys, dailyLabels, type DailyKey} from './daily';
import {ACTIONS, cleanProfile, describeSchedule, type Profile, type Routine, type RoutineAction} from './profile';

// ---------------------------------------------------------------------------
// Looking records up
// ---------------------------------------------------------------------------

export type LookupQuery = {
  text?: string; from?: string; to?: string; category?: string;
  done?: boolean; kind?: 'task' | 'event' | 'note'; deadline?: boolean; important?: boolean;
  order?: 'asc' | 'desc'; limit?: number;
};
export const MAX_LOOKUPS = 4;
export const MAX_ROUNDS = 3;
const MAX_FOUND = 120;

const norm = (s: string) => s.normalize('NFC').toLowerCase().replace(/\s+/g, '');

/** Records matching one query, newest first unless asked otherwise, with how many matched in all. */
export type LookupResult = {query: Partial<LookupQuery>; total: number; match?: 'all' | 'any'; records: Item[]; note?: string};

export function lookup(items: Item[], raw: unknown, labels: CategoryLabels = {}): LookupResult {
  const q = (raw && typeof raw === 'object' ? raw : {}) as LookupQuery;
  const text = typeof q.text === 'string' ? q.text.trim().slice(0, 80) : '';
  const from = typeof q.from === 'string' && validDate(q.from) ? q.from : '';
  const to = typeof q.to === 'string' && validDate(q.to) ? q.to : '';
  const category = typeof q.category === 'string' ? compactCategory(q.category) : '';
  const query = {...(text ? {text} : {}), ...(from ? {from} : {}), ...(to ? {to} : {}), ...(category ? {category: q.category} : {}),
    ...(typeof q.done === 'boolean' ? {done: q.done} : {}), ...(q.kind ? {kind: q.kind} : {}),
    ...(typeof q.deadline === 'boolean' ? {deadline: q.deadline} : {}), ...(typeof q.important === 'boolean' ? {important: q.important} : {})};
  if (!Object.keys(query).length) return {query, total: 0, records: [], note: '찾을 조건이 없어요. text, from/to, category 중 하나는 주세요.'};
  const words = text ? text.split(/\s+/).map(norm).filter(Boolean) : [];
  const haystack = (x: Item) => norm(`${x.title} ${x.tags ?? ''} ${categoryLabel(categoryName(x.category), labels)}`);
  const base = items.filter(x =>
    (!from || (!!x.date && x.date >= from)) && (!to || (!!x.date && x.date <= to))
    && (!category || compactCategory(categoryLabel(categoryName(x.category), labels)) === category || compactCategory(categoryName(x.category)) === category)
    && (typeof q.done !== 'boolean' || x.done === q.done)
    && (!q.kind || x.kind === q.kind)
    && (typeof q.deadline !== 'boolean' || isDue(x) === q.deadline)
    && (typeof q.important !== 'boolean' || (x.priority === '높음') === q.important));
  // Every word first; if nothing has all of them, any word, so “포폴 면접” still finds both.
  let matched = words.length ? base.filter(x => words.every(w => haystack(x).includes(w))) : base;
  let match: 'all' | 'any' | undefined = words.length ? 'all' : undefined;
  if (words.length > 1 && !matched.length) { matched = base.filter(x => words.some(w => haystack(x).includes(w))); match = 'any'; }
  const asc = q.order === 'asc';
  const sorted = [...matched].sort((a, b) => {
    const c = (a.date || '9999').localeCompare(b.date || '9999') || (a.time || '').localeCompare(b.time || '');
    return asc ? c : -c;
  });
  const limit = Math.max(1, Math.min(MAX_FOUND, Math.round(Number(q.limit) || 60)));
  return {query, total: matched.length, ...(match ? {match} : {}), records: sorted.slice(0, limit)};
}

// ---------------------------------------------------------------------------
// Changing the app
// ---------------------------------------------------------------------------

export const VIEWS = ['day', '5day', 'week', 'month', 'year', 'stats', 'routines', 'settings', 'chat'] as const;
export type AppView = typeof VIEWS[number];
export type NavTarget = {view: AppView; date?: string};
export type AppOp = {op?: unknown; [key: string]: unknown};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const uid = () => Math.random().toString(36).slice(2, 10);
const viewNames: Record<AppView, string> = {day: '하루 보기', '5day': '5일 보기', week: '주간 보기', month: '월간 달력', year: '연간 달력', stats: '통계', routines: '루틴', settings: '설정', chat: '플롭 탭'};

/** The parts of the profile the model may see and change, with ids to name them by. */
export function appState(profile: Profile) {
  return {
    daily_slots: Object.fromEntries(dailyKeys.map(k => [k, {...profile.daily.slots[k], label: dailyLabels[k]}])),
    routines: profile.routines.map(r => ({id: r.id, title: r.title, on: r.on, repeat: r.repeat, time: r.time,
      ...(r.days ? {days: r.days} : {}), ...(r.every ? {every: r.every, until: r.until} : {}), action: r.action,
      ...(r.text ? {text: r.text} : {}), notify: r.notify, schedule: describeSchedule(r)})),
    memory: profile.memory.filter(m => !m.archived).map(m => ({id: m.id, text: m.text})),
  };
}

function routineFields(op: AppOp, base: Partial<Routine>): Partial<Routine> | string {
  const next: Partial<Routine> = {...base};
  if (op.title !== undefined) { if (typeof op.title !== 'string' || !op.title.trim()) return '루틴 이름을 적어 주세요.'; next.title = op.title.trim().slice(0, 80); }
  if (op.repeat !== undefined) { if (!['daily', 'weekly', 'interval'].includes(op.repeat as string)) return '반복은 daily, weekly, interval 중 하나예요.'; next.repeat = op.repeat as Routine['repeat']; }
  if (op.time !== undefined) { if (typeof op.time !== 'string' || !TIME.test(op.time)) return '시각은 HH:mm 형식이에요.'; next.time = op.time; }
  if (op.days !== undefined) { if (!Array.isArray(op.days) || !op.days.every(d => Number.isInteger(d) && d >= 0 && d <= 6)) return '요일은 0(일)~6(토) 숫자예요.'; next.days = op.days as number[]; }
  if (op.every !== undefined) { if (!Number.isInteger(op.every) || (op.every as number) < 1 || (op.every as number) > 12) return '간격은 1~12시간이에요.'; next.every = op.every as number; }
  if (op.until !== undefined) { if (typeof op.until !== 'string' || !TIME.test(op.until)) return '끝 시각은 HH:mm 형식이에요.'; next.until = op.until; }
  if (op.action !== undefined) { if (!((op.action as string) in ACTIONS)) return '루틴 동작을 알 수 없어요.'; next.action = op.action as RoutineAction; }
  if (op.text !== undefined) { if (typeof op.text !== 'string') return '루틴 내용은 글이에요.'; next.text = op.text.trim().slice(0, 500) || undefined; }
  if (op.notify !== undefined) { if (typeof op.notify !== 'boolean') return '알림 여부는 true나 false예요.'; next.notify = op.notify; }
  if (op.on !== undefined) { if (typeof op.on !== 'boolean') return '켜기 여부는 true나 false예요.'; next.on = op.on; }
  if (next.repeat === 'weekly' && !next.days?.length) return '매주 루틴은 요일을 하나 이상 골라 주세요.';
  if ((next.action === 'remind' || next.action === 'ask') && !next.text) return '알림이나 요청 루틴은 내용(text)이 필요해요.';
  return next;
}

/**
 * Applies app changes to a profile in order. Nothing is applied when one is invalid.
 * Returns the lines to show and, if asked, the screen to open.
 */
export function applyAppOps(profile: Profile, ops: unknown): {profile: Profile; lines: string[]; open?: NavTarget} | {error: string} {
  if (!Array.isArray(ops) || !ops.length) return {error: '바꿀 내용이 없어요.'};
  if (ops.length > 10) return {error: '앱 설정은 한 번에 10개까지 바꿀 수 있어요.'};
  let next: Profile = {...profile, daily: {...profile.daily, slots: {...profile.daily.slots}}, routines: [...profile.routines], memory: [...profile.memory]};
  const lines: string[] = [];
  let open: NavTarget | undefined;
  for (const op of ops as AppOp[]) {
    if (!op || typeof op !== 'object') return {error: '앱 변경 내용을 읽지 못했어요.'};
    if (op.op === 'daily') {
      const key = op.slot as DailyKey;
      if (!dailyKeys.includes(key)) return {error: '생활 시간은 sleep, breakfast, lunch, dinner 중 하나예요.'};
      const slot = {...next.daily.slots[key]};
      for (const f of ['start', 'end'] as const) if (op[f] !== undefined) {
        if (typeof op[f] !== 'string' || !TIME.test(op[f] as string)) return {error: '시각은 HH:mm 형식이에요.'};
        slot[f] = op[f] as string;
      }
      if (op.on !== undefined) { if (typeof op.on !== 'boolean') return {error: '켜기 여부는 true나 false예요.'}; slot.on = op.on; }
      if (slot.start === slot.end) return {error: '시작과 끝 시각이 같아요.'};
      next.daily.slots[key] = slot;
      lines.push(`${dailyLabels[key]} · ${slot.on ? `${slot.start}–${slot.end}` : '끔'}`);
    } else if (op.op === 'routine_add') {
      if (next.routines.length >= 40) return {error: '루틴은 40개까지 만들 수 있어요.'};
      const fields = routineFields(op, {on: true, notify: true});
      if (typeof fields === 'string') return {error: fields};
      if (!fields.title || !fields.repeat || !fields.time || !fields.action) return {error: '새 루틴은 title, repeat, time, action이 필요해요.'};
      const routine = {...fields, id: uid()} as Routine;
      next.routines.push(routine);
      lines.push(`루틴 추가 · ${routine.title} · ${describeSchedule(routine)}`);
    } else if (op.op === 'routine_update' || op.op === 'routine_delete') {
      const index = next.routines.findIndex(r => r.id === op.id);
      if (index < 0) return {error: '바꿀 루틴을 찾지 못했어요.'};
      const before = next.routines[index];
      if (op.op === 'routine_delete') { next.routines.splice(index, 1); lines.push(`루틴 삭제 · ${before.title}`); continue; }
      const fields = routineFields(op, before);
      if (typeof fields === 'string') return {error: fields};
      const routine = fields as Routine;
      next.routines[index] = routine;
      lines.push(`루틴 수정 · ${routine.title} · ${routine.on ? describeSchedule(routine) : '끔'}`);
    } else if (op.op === 'forget') {
      const index = next.memory.findIndex(m => m.id === op.id);
      if (index < 0) return {error: '지울 기억을 찾지 못했어요.'};
      lines.push(`기억 지움 · ${next.memory[index].text}`);
      next.memory.splice(index, 1);
    } else if (op.op === 'open') {
      if (!VIEWS.includes(op.view as AppView)) return {error: '열 수 있는 화면이 아니에요.'};
      if (op.date !== undefined && (typeof op.date !== 'string' || !validDate(op.date))) return {error: '날짜는 YYYY-MM-DD 형식이에요.'};
      open = {view: op.view as AppView, ...(op.date ? {date: op.date as string} : {})};
      lines.push(`화면 열기 · ${viewNames[open.view]}${open.date ? ' ' + open.date : ''}`);
    } else return {error: '알 수 없는 앱 변경이에요.'};
  }
  // The same checks as loading the profile, so the app never holds a shape it cannot read.
  const cleaned = cleanProfile(next);
  if (cleaned.routines.length !== next.routines.length) return {error: '루틴 내용을 확인해 주세요.'};
  next = {...next, routines: cleaned.routines, daily: cleaned.daily};
  return {profile: next, lines, ...(open ? {open} : {})};
}

/** The undo snapshot for app changes: only what applyAppOps can touch. */
export const appSnapshot = (p: Profile) => ({daily: p.daily, routines: p.routines, memory: p.memory});
export type AppSnapshot = ReturnType<typeof appSnapshot>;

// ---------------------------------------------------------------------------
// Opening a screen from any window
// ---------------------------------------------------------------------------

export const NAVIGATE_EVENT = 'daru-navigate';
export function navigate(target: NavTarget) {
  if (typeof window === 'undefined') return;
  // Every other channel object hears it, the main window's own listener included.
  if (typeof BroadcastChannel === 'function') { const channel = new BroadcastChannel(NAVIGATE_EVENT); channel.postMessage(target); channel.close(); }
  else window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, {detail: target}));
}
