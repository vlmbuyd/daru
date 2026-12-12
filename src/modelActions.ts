import {blank, categories, categoryLabel, categoryName, isCustomCategory, overlaps, validate, type CategoryLabels, type Item} from './domain';
import {inputCategoryLabels} from './prefs';
import {classify} from './rules';
import type {Draft} from './commands';
import {OVERLAP} from './commands';

/**
 * Shared rules for changes proposed by a model (in-app chat today, MCP later).
 * A proposal never writes by itself: it becomes drafts that the person reviews
 * and that are saved through the same validated path as typed input.
 */
export const EDITABLE_FIELDS = ['title', 'kind', 'date', 'time', 'duration', 'done', 'category', 'priority', 'monthly', 'deadline', 'dueTime', 'routine', 'yearly'] as const;
export const MAX_ACTIONS = 40;

type RawAction = {op?: unknown; id?: unknown; fields?: unknown};

/** Only display names leave the app. Map a reply to the exact keys offered in this turn. */
export function modelCategories(labels: CategoryLabels) {
  const grouped = labels.공부 === '학습·성장' || labels.프로젝트 === '일·프로젝트';
  const keys = [...Object.keys(categories).filter(k => !grouped || !['취업','회의'].includes(k)), ...Object.keys(labels).filter(isCustomCategory)];
  return new Map(keys.map(key => [categoryLabel(key, labels), key]));
}
const defaults = modelCategories({});

export function actionToDraft(action: RawAction, shared: Item[], all: Item[], index = 0, source = 'ChatGPT 제안', allowed: ReadonlyMap<string, string> = defaults): Draft | undefined {
  if (!action || typeof action !== 'object') return undefined;
  const target = action.op !== 'create' && typeof action.id === 'string' ? shared.find(item => item.id === action.id) : undefined;
  if (action.op === 'delete' && target) return {
    key: 'delete-' + target.id, line: '삭제', item: target, before: target, remove: true, warnings: [],
  };
  if (action.op !== 'create' && (action.op !== 'update' || !target)) return undefined;
  const fields = action.fields as Record<string, unknown> | undefined;
  if (!fields || typeof fields !== 'object' || Array.isArray(fields) || !Object.keys(fields).length
    || Object.keys(fields).some(key => !(EDITABLE_FIELDS as readonly string[]).includes(key))) return undefined;
  // Older replies may still use the stored name of a built-in category.
  const category = typeof fields.category !== 'string' ? undefined : allowed.get(fields.category) ??
    (['취업','회의'].includes(fields.category) && [...allowed.values()].includes('프로젝트') ? '프로젝트' : undefined) ??
    (fields.category === '생활·식사' && [...allowed.values()].includes('생활·식사') ? '생활·식사' : undefined);
  if ('category' in fields && !category) return undefined;
  if ('priority' in fields && fields.priority !== '보통' && fields.priority !== '높음') return undefined;
  const base = action.op === 'create' ? {...blank(), source} : target!;
  const item = {...base, ...fields, source: base.source} as Item;
  if (typeof fields.title === 'string') item.title = fields.title.replace(/\s+/g, ' ').trim();
  if (fields.deadline === false) delete item.dueTime;
  if (category) item.category = category;
  if (action.op === 'create' && !item.category && typeof item.title === 'string') item.category = classify(item.title, all);
  try { validate([item]); } catch { return undefined; }
  const warnings = overlaps(item, all) ? [OVERLAP] : [];
  return {key: `model-${index}-${item.id}`, line: action.op === 'create' ? '추가' : '수정', item, warnings, before: target};
}

/**
 * The JSON object in a model reply. Models sometimes write a sentence first or wrap
 * the object in a code fence; the object is still the answer, and its message is
 * what the person reads. Plain text without an object returns undefined.
 */
export function replyObject(reply: string): Record<string, unknown> | undefined {
  const text = reply.trim().replace(/^\x60\x60\x60(?:json)?\s*/, '').replace(/\s*\x60\x60\x60$/, '');
  const asObject = (raw: string) => {
    try { const v = JSON.parse(raw); return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : undefined; } catch { return undefined; }
  };
  const whole = asObject(text);
  if (whole) return whole;
  // Scan for balanced objects, aware of strings, and keep the last one that looks like a reply.
  let found: Record<string, unknown> | undefined;
  for (let start = text.indexOf('{'); start >= 0; start = text.indexOf('{', start + 1)) {
    let depth = 0, inString = false, escaped = false, end = -1;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (inString) { if (escaped) escaped = false; else if (c === '\\') escaped = true; else if (c === '"') inString = false; continue; }
      if (c === '"') inString = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) { end = i; break; }
    }
    if (end < 0) continue;
    const value = asObject(text.slice(start, end + 1));
    if (value && ['message', 'actions', 'categories', 'lookup', 'app', 'remember'].some(k => k in value)) { found = value; start = end; }
  }
  return found;
}

export function readSuggestion(reply: string, shared: Item[], all: Item[] = shared, source = 'ChatGPT 제안', allowed: ReadonlyMap<string, string> = defaults): {text: string; draft?: Item; drafts?: Draft[]; remember?: string} {
  const read = readSuggestionBody(reply, shared, all, source, allowed);
  let remember: string | undefined;
  const value = replyObject(reply);
  if (typeof value?.remember === 'string' && value.remember.trim()) remember = value.remember.trim().slice(0, 200);
  return remember ? {...read, remember} : read;
}

function readSuggestionBody(reply: string, shared: Item[], all: Item[], source: string, allowed: ReadonlyMap<string, string>): {text: string; draft?: Item; drafts?: Draft[]} {
  const value = replyObject(reply) as {message?: unknown; actions?: unknown; action?: unknown} | undefined;
  if (!value) return {text: reply};
  if (typeof value.message !== 'string' && !['actions', 'action', 'categories', 'app'].some(k => k in value)) return {text: reply};
  const message = typeof value.message === 'string' ? value.message : '';
  const actions: RawAction[] = Array.isArray(value.actions) ? value.actions : value.action ? [value.action as RawAction] : [];
  if (!actions.length) return {text: message};
  const fail = {text: '변경할 항목을 확인할 수 없어요. 원하는 날짜와 제목을 알려 주세요.'};
  if (actions.length > MAX_ACTIONS) return fail;
  const drafts = actions.map((action, i) => actionToDraft(action, shared, all, i, source, allowed));
  if (drafts.some(d => !d) || new Set(drafts.map(d => d?.item.id)).size !== drafts.length) return fail;
  return {text: message, draft: drafts[0]!.item, drafts: drafts as Draft[]};
}

export function describeDraft(draft: Draft) {
  const x = draft.item, before = draft.before;
  const when = x.date ? `${x.date}${x.time ? ' ' + x.time : ''}` : '날짜 없음';
  if (draft.remove) return '삭제할 일정  ' + x.title + '  ' + when;
  if (!before) return `추가 · ${x.title} · ${when}`;
  const changes: string[] = [];
  if (before.title !== x.title) changes.push(`제목 → ${x.title}`);
  if (before.date !== x.date || before.time !== x.time) changes.push(`시간 → ${when}`);
  if (before.duration !== x.duration) changes.push(`길이 → ${x.duration}분`);
  if (before.done !== x.done) changes.push(x.done ? '완료' : '완료 취소');
  if (before.kind !== x.kind) changes.push(x.kind === 'task' ? '할 일로' : '종류 변경');
  if (before.category !== x.category) changes.push(`분류 → ${categoryLabel(categoryName(x.category), inputCategoryLabels())}`);
  if (before.monthly !== x.monthly) changes.push(x.monthly ? '월간에 표시' : '월간에서 숨김');
  if (before.deadline !== x.deadline) changes.push(x.deadline ? '마감 설정' : '마감 해제');
  if (before.routine !== x.routine) changes.push(x.routine ? '일상 루틴' : '루틴 해제');
  if (before.priority !== x.priority) changes.push(x.priority === '높음' ? '중요' : '중요 해제');
  return `수정 · ${before.title} · ${changes.join(', ') || '변경 없음'}`;
}
