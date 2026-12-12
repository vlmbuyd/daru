import {addDays, clock, minutes, parse, validDate, validate, type Item} from './domain';
import {dailyItems, isDaily, routineIcon} from './daily';
import {inputCategoryLabels} from './prefs';
import type {Profile} from './profile';
import {isDue} from './reminders';
import {classify} from './rules';

export type MorningProposal = {
  item: Item;
  before?: Item;
  reason?: string;
  /** Minutes in the day being planned. Keep these bounds when editing the preview. */
  notBefore?: number;
  finishBy?: number;
};
type Input = {items: Item[]; profile: Profile; day: string; now: number; start: string; selected: string[]; lines: string};
type Block = {start: number; end: number; title: string};
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const nextQuarter = (minute: number) => Math.ceil(minute / 15) * 15;
export const titleKey = (title: string) => title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const selectable = (x: Item, day: string) => (x.kind === 'task' || x.kind === 'note') && !x.done && !x.routine && !isDaily(x) && !x.google?.readOnly
  && !routineIcon(x) && validDate(day);

function block(item: Item, offset = 0): Block {
  const start = minutes(item.time) + offset;
  return {start, end: start + item.duration, title: item.title};
}

export function reservations(items: Item[], profile: Profile, day: string, replaced: Set<string>) {
  const yesterday = addDays(day, -1);
  const busy: Block[] = [];
  for (const x of dailyItems(items, profile, [day], day)) {
    if (replaced.has(x.id) || x.kind === 'note' || !x.time) continue;
    if (x.date === day) busy.push(block(x));
    else if (x.date === yesterday && minutes(x.time) + x.duration > 1440) busy.push(block(x, -1440));
  }
  return busy;
}

function conflict(p: MorningProposal, busy: Block[]) {
  if (!p.item.time) return;
  if (!timePattern.test(p.item.time)) return '시작 시각을 확인해 주세요.';
  const b = block(p.item);
  const unchanged = p.before?.date === p.item.date && p.before.time === p.item.time;
  if (!unchanged && b.start < (p.notBefore ?? 0)) return `${clock(p.notBefore!)}부터 시작할 수 있어요.`;
  if (b.end > 1440) return '오늘 안에 끝낼 시간이 부족해요.';
  const finishBy = p.item.dueTime ? minutes(p.item.dueTime) : p.finishBy;
  if (finishBy !== undefined && b.end > finishBy) return `${clock(finishBy)} 마감 전에 끝내기 어려워요.`;
  const overlap = busy.find(x => x.start < b.end && b.start < x.end);
  if (overlap) return `‘${overlap.title}’ 일정과 겹쳐요.`;
}

export function firstGap(busy: Block[], p: MorningProposal) {
  let start = nextQuarter(p.notBefore ?? 0);
  for (const x of busy.sort((a, b) => a.start - b.start)) {
    if (start + p.item.duration <= x.start) break;
    if (x.end > start) start = nextQuarter(x.end);
  }
  return start + p.item.duration <= (p.finishBy ?? 1440) ? clock(start) : '';
}

/** Parse a single entry in the context of today's plan, without executing commands. */
function fromLine(raw: string, items: Item[], day: string): MorningProposal | string {
  const line = raw.replace(/^(?:[-*•]|\d+[.)])\s+/, '')
    .replace(/(\d+)\s*시간\s*반/g, '$1시간 30분')
    .replace(/(?:예상\s*(?:시간|소요)?|소요\s*시간)\s*[:：]?\s*(?=\d+\s*(?:분|시간))/, '');
  const {item, warnings} = parse(line, day, inputCategoryLabels());
  if (item.kind === 'note') return '메모는 일정에 배치할 수 없어요.';
  if ((item.date && item.date !== day) || /어제|그제|내일|모레|글피|다음\s*(?:달|주|날)|내년|지난\s*주/.test(line)
    || /\d{4}\s*(?:[./년]|-(?!\d\d-\d\d))\s*\d|(?<!\d)\d{1,2}\.\d{1,2}(?=\.?(?:\s|$|까지|에))/.test(line))
    return '오늘 할 일만 입력해 주세요. 다른 날짜의 일정은 옮기지 않았어요.';
  const warning = warnings.find(w => !w.startsWith('날짜가 없어 오늘로'));
  if (warning) return warning;
  const range = /(?:시(?:\s*\d+분|\s*반)?|:\d{2})\s*(?:부터|~|-|–)\s*(?:오전|오후|아침|저녁|밤|낮|새벽)?\s*\d{1,2}(?:시(?!간)|:\d\d)/.test(line);
  const estimates = [...line.matchAll(/(\d+(?:\.\d+)?)\s*시간(?:\s*(\d+)\s*분)?|(?<!시\s*)(?<!\d)(\d+)\s*분/g)];
  if (estimates.length > 1 || (range && estimates.length)) return '시간 범위나 예상 시간 중 하나만 적어 주세요.';
  if (/\d+\s*(?:시간|분)\s*(?:후|뒤|전)/.test(line)) return '시작할 시각을 직접 적어 주세요.';
  const estimate = estimates[0];
  if (estimate && !range) {
    const duration = Number(estimate[1] ?? 0) * 60 + Number(estimate[2] ?? estimate[3] ?? 0);
    if (!Number.isInteger(duration) || duration < 15 || duration > 1440) return '예상 시간은 15분에서 24시간 사이로 적어 주세요.';
    item.duration = duration;
  }
  const exactRange = line.match(/(\d{1,2}:\d\d)\s*(?:부터|~|-|–)\s*(\d{1,2}:\d\d)/);
  if (exactRange && !/오전|오후/.test(line)) {
    const duration = minutes(exactRange[2].padStart(5, '0')) - minutes(exactRange[1].padStart(5, '0'));
    if (duration < 15) return '종료 시각을 시작보다 15분 이상 늦게 정해 주세요.';
    item.duration = duration;
  }
  item.title = item.title.replace(/\(\s*\)|\[\s*\]/g, '').replace(/\s+/g, ' ').trim();
  if (!titleKey(item.title) || /^(?:#\S+|오늘|중요|마감|까지|부터|정오|자정|\d+(?:시간|분|시|:\d\d)|오전|오후|\s)+$/.test(item.title))
    return '할 일의 제목을 적어 주세요.';
  item.date = day;
  item.category ??= classify(item.title, items);
  item.source = raw;
  if (item.time && !range && (isDue(item) || /(?:시|분|반|:\d\d|정오|자정)\s*까지/.test(line))) {
    item.deadline = true;
    item.dueTime = /자정/.test(line) ? '24:00' : item.time;
    item.time = '';
  }
  return {item};
}

export function planMorning({items, profile, day, now, start, selected, lines}: Input): {proposals: MorningProposal[]; errors: string[]} {
  if (!validDate(day) || !Number.isInteger(now) || now < 0 || now > 1440 || !timePattern.test(start))
    return {proposals: [], errors: ['날짜와 작업 시작 시각을 확인해 주세요.']};
  const notBefore = Math.max(now, minutes(start));
  const proposals: MorningProposal[] = [], errors: string[] = [];
  const names = new Set<string>(), ids = new Set<string>();
  const existing = items.filter(x => x.date === day && x.kind !== 'note');
  const byId = new Map(items.map(x => [x.id, x]));
  const add = (p: MorningProposal) => {
    const title = titleKey(p.item.title);
    if (names.has(title) || ids.has(p.item.id) || existing.some(x => x.id !== p.item.id && titleKey(x.title) === title)) {
      errors.push(`‘${p.item.title}’은 오늘 일정에 이미 있어요.`);
      return;
    }
    names.add(title);
    ids.add(p.item.id);
    proposals.push({...p, notBefore, ...(p.item.dueTime ? {finishBy: minutes(p.item.dueTime)} : {})});
  };
  for (const id of selected) {
    const before = byId.get(id);
    if (!before || !selectable(before, day)) {
      errors.push('아직 끝내지 않은 할 일이나 메모를 다시 선택해 주세요.');
      continue;
    }
    add({before, item: {...before, kind: before.kind === 'note' ? 'task' : before.kind, date: day, time: before.date === day ? before.time : ''}});
  }
  for (const [index, raw] of lines.split(/\r?\n/).entries()) {
    if (!raw.trim()) continue;
    const p = fromLine(raw.trim(), items, day);
    if (typeof p === 'string') errors.push(`${index + 1}번째 줄 · ${p}`);
    else add(p);
  }
  const busy = reservations(items, profile, day, ids);
  // Reserve fixed times before filling any gaps. Never silently move a fixed appointment.
  const flexible = proposals.filter(p => !p.item.time);
  for (const p of proposals) {
    if (!p.item.time) continue;
    const reason = conflict(p, busy);
    if (reason && !p.before) {
      p.reason = `${p.item.time} · ${reason}`;
      p.item.time = '';
    } else {
      if (reason) errors.push(`‘${p.item.title}’ · ${reason}`);
      busy.push(block(p.item));
    }
  }
  const priority = (p: MorningProposal) => p.finishBy ?? (isDue(p.item) ? 1440 : p.item.priority === '높음' ? 1441 : 1442);
  for (const p of flexible.sort((a, b) => priority(a) - priority(b))) {
    p.item.time = firstGap(busy, p);
    if (p.item.time) busy.push(block(p.item));
    else p.reason = p.finishBy === undefined ? '오늘 비어 있는 시간이 부족해요.' : `${clock(p.finishBy)} 마감 전에는 시간이 부족해요.`;
  }
  return {proposals, errors};
}

/** Check the edited preview against the latest records and the other proposals. */
export function morningConflicts(items: Item[], profile: Profile, day: string, proposals: MorningProposal[]): string[] {
  if (!validDate(day)) return ['날짜를 확인해 주세요.'];
  const errors: string[] = [];
  const replaced = new Set(proposals.flatMap(p => p.before ? [p.before.id] : []));
  const busy = reservations(items, profile, day, replaced);
  const names = new Set(items.filter(x => x.date === day && x.kind !== 'note' && !replaced.has(x.id)).map(x => titleKey(x.title)));
  const current = new Map(items.map(x => [x.id, x]));
  const ids = new Set<string>();
  for (const p of proposals) {
    const {item, before} = p;
    const original = current.get(item.id);
    if (ids.has(item.id) || names.has(titleKey(item.title))) errors.push(`‘${item.title}’ 일정이 중복돼요.`);
    ids.add(item.id);
    names.add(titleKey(item.title));
    if (before ? (!original || original.id !== before.id || original.updatedAt !== before.updatedAt || !selectable(original, day)) : !!original)
      errors.push(`‘${item.title}’ 일정이 달라졌어요. 다시 확인해 주세요.`);
    if (item.date !== day || item.kind === 'note' || item.done) errors.push(`‘${item.title}’은 오늘 할 일이 아니에요.`);
    try { validate([item]); } catch { errors.push(`‘${item.title}’의 제목과 시간을 확인해 주세요.`); continue; }
    const reason = conflict(p, busy);
    if (reason) errors.push(`‘${item.title}’ · ${reason}`);
    if (item.time) busy.push(block(item));
  }
  return errors;
}

/** One line from the planner's input box, read the same way as a line of the old list. */
export function morningEntry(raw: string, items: Item[], day: string): MorningProposal | string {
  return raw.trim() ? fromLine(raw.trim(), items, day) : '할 일을 적어 주세요.';
}

/**
 * Fill the planner rows that still have no time into today's free time, earliest deadline first.
 * Placed rows stay where the person put them.
 */
export function autoPlace(items: Item[], profile: Profile, day: string, now: number, rows: MorningProposal[]): MorningProposal[] {
  const notBefore = nextQuarter(now);
  const replaced = new Set(rows.flatMap(r => r.before ? [r.before.id] : []));
  const busy = reservations(items, profile, day, replaced);
  for (const r of rows) if (r.item.time) busy.push(block(r.item));
  const priority = (p: MorningProposal) => p.finishBy ?? (isDue(p.item) ? 1440 : p.item.priority === '높음' ? 1441 : 1442);
  const next = rows.map(r => ({...r, item: {...r.item}}));
  for (const p of next.filter(r => !r.item.time).sort((a, b) => priority(a) - priority(b))) {
    p.notBefore = Math.max(p.notBefore ?? 0, notBefore);
    p.item.time = firstGap(busy, p);
    if (p.item.time) { busy.push(block(p.item)); delete p.reason; }
    else p.reason = p.finishBy === undefined ? '오늘 비어 있는 시간이 부족해요.' : `${clock(p.finishBy)} 마감 전에는 시간이 부족해요.`;
  }
  return next;
}
