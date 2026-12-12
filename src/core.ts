/**
 * Record operations shared by the desktop app and the local MCP server.
 * Every write goes through the same rules as quick input: clear input saves,
 * ambiguous or overlapping input comes back for confirmation, and existing
 * items are never moved to make room.
 */
import {isDue, addDays, today, validate, type Item} from './domain';
import {applyDrafts, needsReview, planInput, type Draft} from './commands';
import {actionToDraft, EDITABLE_FIELDS} from './modelActions';

export {validate, EDITABLE_FIELDS};
export {RECAP_RULES} from './recapRules';
import {displayDailyItem} from './daily';
export {displayDailyItem};
export {hasSleepRecord} from './daily';
export {AGENT_RULES, CATEGORY_NAMES, organize, plan, urgency, urgencyLabel} from './rules';
export {addMemory, retireMemories, cleanProfile, dueSlot, emptyProfile, profileForAgent, routineNotice} from './profile';
import {organize, plan, urgency, urgencyLabel} from './rules';

const SOURCE = 'Claude (MCP)';
const MAX_LINES = 20;

export type Outcome = {saved: boolean; next?: Item[]; message: string; items: object[]};

const brief = (x: Item) => ({
  id: x.id, title: displayDailyItem(x).title, kind: x.kind, date: x.date || null, time: x.time || null,
  duration: x.time ? x.duration : null, done: x.done, category: x.category || null,
  ...(x.monthly !== undefined ? {monthly: x.monthly} : {}), ...(x.routine ? {routine: true} : {}),
  ...(x.priority === '높음' ? {important: true} : {}), ...(isDue(x) ? {deadline: true} : {}), ...(x.dueTime ? {dueTime: x.dueTime} : {}),
});

/** Today's plan and the ranked backlog, the same view the in-app agent briefs from. */
export function briefing(items: Item[], base = today(), clock = -1) {
  const p = plan(items, base, clock);
  return {
    date: base,
    today: p.todays.map(brief),
    now: p.current ? brief(p.current) : null,
    next: p.next ? brief(p.next) : null,
    backlog: p.backlog.slice(0, 15).map(x => ({...brief(x), urgency: urgencyLabel(urgency(x, base))})),
    notes: p.notes.map(brief),
    upcoming: p.upcoming.slice(0, 20).map(brief),
  };
}

/** Sorts uncategorized records by the person's own history. */
export function organizeItems(items: Item[]): Outcome {
  const changes = organize(items);
  if (!changes.length) return {saved: false, message: '새로 분류할 항목이 없어요.', items: []};
  const stamp = new Date().toISOString();
  const byId = new Map(changes.map(c => [c.item.id, c.category]));
  const next = items.map(x => byId.has(x.id) ? {...x, category: byId.get(x.id), updatedAt: stamp} : x);
  validate(next);
  return {saved: true, next, message: `${changes.length}개를 분류했어요.`, items: changes.map(c => ({...brief(c.item), category: c.category}))};
}
const draftBrief = (d: Draft) => ({
  ...brief(d.item), line: d.line, warnings: d.warnings,
  ...(d.timeChoices?.length ? {time_choices: d.timeChoices} : {}),
});

export function listItems(items: Item[], query: {from?: string; to?: string; include_done?: boolean; include_undated?: boolean; search?: string} = {}, base = today()) {
  const from = query.from || base, to = query.to || addDays(from, 6);
  const words = (query.search || '').trim().toLowerCase();
  return items
    .filter(x => query.include_done || !x.done)
    .filter(x => x.date ? x.date >= from && x.date <= to : query.include_undated !== false)
    .filter(x => !words || `${x.title} ${x.tags ?? ''}`.toLowerCase().includes(words))
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || (a.time || '99').localeCompare(b.time || '99'))
    .map(brief);
}

/** Natural-language lines, or structured items when the caller already resolved them. */
export function addItems(items: Item[], input: {text?: string; items?: Record<string, unknown>[]; confirm?: boolean}, base = today()): Outcome {
  let drafts: Draft[];
  if (input.items?.length) {
    if (input.items.length > MAX_LINES) return {saved: false, message: `한 번에 ${MAX_LINES}개까지 추가할 수 있어요.`, items: []};
    const made = input.items.map((fields, i) => actionToDraft({op: 'create', fields}, items, items, i, SOURCE));
    const bad = made.findIndex(d => !d);
    if (bad >= 0) return {saved: false, message: `${bad + 1}번째 항목을 저장할 수 없어요. 허용 필드: ${EDITABLE_FIELDS.join(', ')}. 날짜는 YYYY-MM-DD, 시간은 HH:mm, 길이는 15~1440분이에요.`, items: []};
    drafts = made as Draft[];
  } else {
    const text = (input.text || '').trim();
    if (!text) return {saved: false, message: 'text나 items 중 하나가 필요해요.', items: []};
    if (text.split('\n').filter(l => l.trim()).length > MAX_LINES) return {saved: false, message: `한 번에 ${MAX_LINES}줄까지 추가할 수 있어요.`, items: []};
    const plan = planInput(items, text, base);
    if (plan.type !== 'drafts') return {saved: false, message: '목록, 완료, 수정 명령은 daru_list, daru_complete, daru_update 도구를 쓰세요.', items: []};
    drafts = plan.drafts.map(d => ({...d, item: {...d.item, source: `${SOURCE}: ${d.line}`}}));
  }
  const unresolvedTime = drafts.some(d => d.timeChoices?.length && !d.item.time);
  if (unresolvedTime) {
    return {saved: false, message: '오전인지 오후인지 정해야 해요. 사용자에게 물은 뒤 items에 time을 넣어 다시 호출하세요. 아무것도 저장하지 않았어요.', items: drafts.map(draftBrief)};
  }
  if (needsReview(drafts) && !input.confirm) {
    return {saved: false, message: '확인이 필요한 줄이 있어 아무것도 저장하지 않았어요. 사용자에게 경고를 보여 주고, 그대로 저장하려면 confirm: true로 다시 호출하세요. 기존 일정은 옮기지 않아요.', items: drafts.map(draftBrief)};
  }
  const next = applyDrafts(items, drafts);
  return {saved: true, next, message: `${drafts.length}개를 저장했어요.`, items: drafts.map(draftBrief)};
}

export function updateItem(items: Item[], id: string, fields: Record<string, unknown>, confirm = false): Outcome {
  const draft = actionToDraft({op: 'update', id, fields}, items, items.filter(x => x.id !== id), 0, SOURCE);
  if (!draft) return {saved: false, message: `id가 없거나 바꿀 수 없는 값이에요. 허용 필드: ${EDITABLE_FIELDS.join(', ')}.`, items: []};
  if (draft.warnings.length && !confirm) {
    return {saved: false, message: '바꾸면 다른 일정과 시간이 겹쳐요. 아무것도 저장하지 않았어요. 사용자가 원하면 confirm: true로 다시 호출하세요.', items: [draftBrief(draft)]};
  }
  const next = applyDrafts(items, [draft]);
  return {saved: true, next, message: `‘${draft.item.title}’을 바꿨어요.`, items: [draftBrief(draft)]};
}

export function completeItem(items: Item[], id: string, done = true): Outcome {
  return updateItem(items, id, {done}, true);
}
