import {blank, overlaps, validate, type Item} from './domain';
import type {Draft} from './commands';
import {OVERLAP} from './commands';

/**
 * Shared rules for changes proposed by a model (in-app chat today, MCP later).
 * A proposal never writes by itself: it becomes drafts that the person reviews
 * and that are saved through the same validated path as typed input.
 */
export const EDITABLE_FIELDS = ['title', 'kind', 'date', 'time', 'duration', 'done'] as const;
export const MAX_ACTIONS = 5;

type RawAction = {op?: unknown; id?: unknown; fields?: unknown};

export function actionToDraft(action: RawAction, shared: Item[], all: Item[], index = 0, source = 'ChatGPT 제안'): Draft | undefined {
  const target = typeof action.id === 'string' ? shared.find(item => item.id === action.id) : undefined;
  if (action.op !== 'create' && (action.op !== 'update' || !target)) return undefined;
  const fields = action.fields as Record<string, unknown> | undefined;
  if (!fields || typeof fields !== 'object' || Array.isArray(fields) || !Object.keys(fields).length
    || Object.keys(fields).some(key => !(EDITABLE_FIELDS as readonly string[]).includes(key))) return undefined;
  const base = action.op === 'create' ? {...blank(), source} : target!;
  const item = {...base, ...fields, source: base.source} as Item;
  try { validate([item]); } catch { return undefined; }
  const warnings = overlaps(item, all) ? [OVERLAP] : [];
  return {key: `model-${index}-${item.id}`, line: action.op === 'create' ? '추가' : '수정', item, warnings, before: target};
}

export function readSuggestion(reply: string, shared: Item[], all: Item[] = shared): {text: string; draft?: Item; drafts?: Draft[]} {
  let value;
  try { value = JSON.parse(reply.trim().replace(/^\x60\x60\x60(?:json)?\s*/, '').replace(/\s*\x60\x60\x60$/, '')); }
  catch { return {text: reply}; }
  if (!value || typeof value.message !== 'string') return {text: reply};
  const actions: RawAction[] = Array.isArray(value.actions) ? value.actions : value.action ? [value.action] : [];
  if (!actions.length) return {text: value.message};
  const fail = {text: '변경할 항목을 확인할 수 없어요. 원하는 날짜와 제목을 알려 주세요.'};
  if (actions.length > MAX_ACTIONS) return fail;
  const drafts = actions.map((action, i) => actionToDraft(action, shared, all, i));
  if (drafts.some(d => !d)) return fail;
  return {text: value.message, draft: drafts[0]!.item, drafts: drafts as Draft[]};
}

export function describeDraft(draft: Draft) {
  const x = draft.item, before = draft.before;
  const when = x.date ? `${x.date}${x.time ? ' ' + x.time : ''}` : '날짜 없음';
  if (!before) return `추가 · ${x.title} · ${when}`;
  const changes: string[] = [];
  if (before.title !== x.title) changes.push(`제목 → ${x.title}`);
  if (before.date !== x.date || before.time !== x.time) changes.push(`시간 → ${when}`);
  if (before.duration !== x.duration) changes.push(`길이 → ${x.duration}분`);
  if (before.done !== x.done) changes.push(x.done ? '완료' : '완료 취소');
  if (before.kind !== x.kind) changes.push('종류 변경');
  return `수정 · ${before.title} · ${changes.join(', ') || '변경 없음'}`;
}
