import {parse, overlaps, validate, today, type Item} from './domain';
import {classify} from './rules';
import {inputCategoryLabels} from './prefs';

export type QuickResult = {items: Item[]; reply: string; changed: boolean};

const COMMAND = /^(목록$|완료 |되돌리기 |수정 )/;

/** Rule commands that act on existing records by exact title. */
export function quickCommand(items: Item[], text: string): QuickResult {
  const input = text.trim();
  const unchanged = (reply: string) => ({items, reply, changed: false});
  if (!input) return unchanged('내용을 입력해 주세요.');
  if (input === '목록') {
    if (!items.length) return unchanged('아직 할 일이 없어요.');
    return unchanged(items.map(x => `${x.done ? '완료' : '할 일'} · ${x.title}`).slice(0, 3).join(' / ') + (items.length > 3 ? ` 외 ${items.length - 3}개` : ''));
  }
  const done = input.match(/^(완료|되돌리기)\s+(.+)$/);
  const rename = input.match(/^수정\s+(.+?)\s*=>\s*(.+)$/);
  if (done || rename) {
    const title = (done?.[2] || rename?.[1] || '').trim();
    const found = items.filter(x => x.title === title);
    if (found.length !== 1) return unchanged(found.length ? '같은 제목이 여러 개예요. 항목에서 직접 골라 주세요.' : '일치하는 제목이 없어요. 제목을 정확히 입력해 주세요.');
    const next = items.map(x => x.id === found[0].id
      ? {...x, ...(done ? {done: done[1] === '완료'} : {title: rename![2].trim()}), updatedAt: new Date().toISOString()}
      : x);
    validate(next);
    return {items: next, reply: done ? '완료 상태를 저장했어요.' : '제목을 수정했어요.', changed: true};
  }
  const parsed = parse(input, today(), input.includes('#') ? inputCategoryLabels() : {});
  if (parsed.warnings.length) return unchanged(parsed.warnings[0] + ' 명확한 날짜·시간으로 다시 입력해 주세요.');
  if (overlaps(parsed.item, items)) return unchanged('같은 시간의 일정이 있어요. 다른 시간으로 입력하거나 시간표에서 확인해 주세요.');
  parsed.item.category ??= classify(parsed.item.title, items);
  const next = [...items, parsed.item];
  validate(next);
  return {items: next, reply: '저장했어요.', changed: true};
}

/** One line of a quick input, or one model suggestion, waiting to be saved. */
export type Draft = {
  key: string;
  line: string;
  item: Item;
  warnings: string[];
  timeChoices?: string[];
  /** Set when the draft edits an existing record. */
  before?: Item;
  remove?: boolean;
};

export type Plan =
  | {type: 'command'; result: QuickResult}
  | {type: 'drafts'; drafts: Draft[]};

export const OVERLAP = '같은 시간에 다른 일정이 있어요. 기존 일정은 옮기지 않아요.';

/**
 * Turns typed text into drafts. Nothing is written here: a single clear line is
 * saved by the caller, anything with a warning waits for review, and a
 * multi-line input is saved all at once or not at all.
 */
export function planInput(items: Item[], text: string, base = today()): Plan {
  const input = text.trim();
  if (!input.includes('\n') && COMMAND.test(input)) return {type: 'command', result: quickCommand(items, input)};
  const lines = input.split(/\n+/).map(line => line.trim()).filter(Boolean);
  const labels = input.includes('#') ? inputCategoryLabels() : {};
  const drafts: Draft[] = [];
  for (const [index, line] of lines.entries()) {
    const {item, warnings, timeChoices} = parse(line, base, labels);
    item.source = line;
    if (!item.category) item.category = classify(item.title, items);
    const draft: Draft = {key: `${index}-${item.id}`, line, item, warnings: [...warnings], timeChoices};
    if (overlaps(item, [...items, ...drafts.map(d => d.item)])) draft.warnings.push(OVERLAP);
    drafts.push(draft);
  }
  return {type: 'drafts', drafts};
}

export const needsReview = (drafts: Draft[]) => drafts.some(d => d.warnings.length || d.timeChoices?.length);

/** What still blocks or deserves a look after the user's edits in review. */
export function openIssues(draft: Draft, items: Item[], others: Draft[]) {
  const blocking: string[] = [];
  const notes: string[] = [];
  if (draft.timeChoices?.length) blocking.push('시간을 골라 주세요.');
  if (!draft.item.title.trim()) blocking.push('제목을 입력해 주세요.');
  if (draft.item.time && !draft.item.date) blocking.push('날짜를 골라 주세요.');
  if (draft.remove) {
    if (!draft.before || !items.some(x => x.id === draft.before?.id)) blocking.push('삭제할 일정을 찾지 못했어요.');
    return {blocking, notes};
  }
  const rest = [...items.filter(x => x.id !== draft.item.id), ...others.filter(o => o !== draft && !o.remove).map(o => o.item)];
  if (overlaps(draft.item, rest)) notes.push(OVERLAP);
  return {blocking, notes};
}

/** Applies drafts in one validated write. Existing ids are replaced, new ones appended. */
export function applyDrafts(items: Item[], drafts: Draft[]) {
  const stamp = new Date().toISOString();
  if (new Set(drafts.map(d => d.item.id)).size !== drafts.length) throw Error('같은 일정을 두 번 변경할 수 없어요.');
  const removed = new Set(drafts.filter(d => d.remove).map(d => {
    if (!d.before || d.before.id !== d.item.id || !items.some(x => x.id === d.item.id && x.updatedAt === d.before?.updatedAt))
      throw Error('삭제할 일정이 바뀌었어요. 다시 확인해 주세요.');
    return d.item.id;
  }));
  const byId = new Map(drafts.filter(d => !d.remove).map(d => [d.item.id, {...d.item, title: d.item.title.trim(), updatedAt: stamp}]));
  const next = [
    ...items.filter(x => !removed.has(x.id)).map(x => byId.get(x.id) ?? x),
    ...[...byId.values()].filter(x => !items.some(y => y.id === x.id)),
  ];
  validate(next);
  return next;
}
