/**
 * The in-app agent. Without a model it still briefs, ranks the backlog and saves
 * typed plans by Daru's own rules; with ChatGPT or Claude it hands the request and
 * the relevant records to the model and applies what comes back, with an undo.
 */
import {addDays, endTime, koreanTime, nowMinutes, overlaps, today, weekdayName, type Item} from './domain';
import {applyDrafts, needsReview, openIssues, planInput, type Draft} from './commands';
import {describeDraft, readSuggestion} from './modelActions';
import {backlog, byTime, organize, plan, urgency, urgencyLabel} from './rules';
import type {ChatEntry, Chip, Undo} from './chatStore';
import {profileForAgent, type Profile, type Routine} from './profile';

export type Provider = 'local' | 'chatgpt' | 'claude';
export type Choice = {provider: Provider; model: string};
export type Option = Choice & {label: string};

const CHOICE_KEY = 'daru.agent.choice';
export function loadChoice(): Choice {
  try {
    const v = JSON.parse(localStorage.getItem(CHOICE_KEY) || '{}');
    if (['local', 'chatgpt', 'claude'].includes(v.provider) && typeof v.model === 'string') return v;
  } catch {}
  return {provider: 'local', model: ''};
}
export function saveChoice(choice: Choice) {
  try { localStorage.setItem(CHOICE_KEY, JSON.stringify(choice)); } catch {}
}

export type AgentReply = {
  text: string;
  by?: string;
  next?: Item[];
  undo?: Undo;
  changes?: string[];
  chips?: Chip[];
  review?: Draft[];
  error?: boolean;
  /** A fact the person asked Daru to remember. */
  remember?: string;
};

const span = (x: Item) => x.time ? `${koreanTime(x.time)}–${koreanTime(endTime(x)).replace(/^오[전후] /, '')}` : '시간 미정';
const daysLate = (date: string, now: string) => Math.round((Date.parse(now) - Date.parse(date)) / 86400000);

// ---------------------------------------------------------------------------
// Things the agent can say on its own
// ---------------------------------------------------------------------------

export function briefingText(items: Item[], now = today(), clock = nowMinutes()): {text: string; chips: Chip[]} {
  const p = plan(items, now, clock);
  const lines: string[] = [];
  if (!p.todays.length) lines.push('오늘은 잡힌 일정이 없어요.');
  else if (!p.open.length) lines.push(`오늘 할 일 ${p.todays.length}개를 모두 끝냈어요. 수고했어요!`);
  else lines.push(`오늘 남은 일이 ${p.open.length}개예요.`);
  if (p.current) lines.push(`지금은 ‘${p.current.title}’ 시간이에요 (${span(p.current)}).`);
  else if (p.next) lines.push(`다음은 ${koreanTime(p.next.time)} ‘${p.next.title}’이에요.`);
  for (const x of p.open.slice(0, 6)) lines.push(`· ${x.time ? koreanTime(x.time) : '언제든'}  ${x.title}`);
  if (p.open.length > 6) lines.push(`· 외 ${p.open.length - 6}개`);
  const chips: Chip[] = [];
  if (p.backlog.length) {
    const top = p.backlog[0];
    lines.push(`못 끝낸 일이 ${p.backlog.length}개 있어요. 가장 급한 건 ‘${top.title}’(${daysLate(top.date, now)}일 지남)이에요.`);
    chips.push({label: `급한 ${Math.min(3, p.backlog.length)}개 오늘로 옮기기`, action: 'move-backlog'});
  }
  if (p.notes.length) {
    lines.push(`오늘 적어 둔 메모가 ${p.notes.length}개 있어요.`);
    chips.push({label: '메모를 할 일로 정리', prompt: '오늘 브레인 덤프 메모를 할 일로 정리하고 비어 있는 시간에 배치해 줘'});
  }
  if (!p.open.length && p.upcoming.length) lines.push(`다음 일정은 ${weekdayName(p.upcoming[0].date)}요일 ‘${p.upcoming[0].title}’이에요.`);
  return {text: lines.join('\n'), chips};
}

/** What the agent says first when the day starts, or nothing when there is nothing to say. */
export function greeting(items: Item[], now = today(), clock = nowMinutes()) {
  const p = plan(items, now, clock);
  if (!p.open.length && !p.backlog.length) return null;
  const hello = clock < 11 * 60 ? '좋은 아침이에요.' : clock < 18 * 60 ? '오늘도 잘 하고 있어요.' : '오늘 하루 마무리해 볼까요?';
  const brief = briefingText(items, now, clock);
  return {text: `${hello} ${brief.text}`, chips: [{label: '자세히 브리핑', action: 'brief'} as Chip, ...brief.chips]};
}

/** Moves the most urgent past tasks to today, keeping times that are still free. */
export function moveBacklog(items: Item[], now = today(), count = 3) {
  const picked = backlog(items, now).slice(0, count);
  const stamp = new Date().toISOString();
  let next = items;
  const moved: Item[] = [];
  for (const x of picked) {
    let item: Item = {...x, date: now, updatedAt: stamp};
    if (item.time && overlaps(item, next.filter(y => y.id !== x.id))) item = {...item, time: ''};
    next = next.map(y => y.id === x.id ? item : y);
    moved.push(item);
  }
  return {next, moved, previous: picked};
}

/** Sorts uncategorized records; returns undefined when there is nothing to sort. */
export function organizeAll(items: Item[]) {
  const changes = organize(items);
  if (!changes.length) return undefined;
  const stamp = new Date().toISOString();
  const byId = new Map(changes.map(c => [c.item.id, c.category]));
  return {
    next: items.map(x => byId.has(x.id) ? {...x, category: byId.get(x.id), updatedAt: stamp} : x),
    previous: changes.map(c => c.item),
    lines: changes.slice(0, 8).map(c => `‘${c.item.title}’ → ${c.category}`),
  };
}

// ---------------------------------------------------------------------------
// Answering
// ---------------------------------------------------------------------------

const BRIEF = /브리핑|요약|오늘.*(할\s?일|일정|계획|뭐)|뭐\s?(해야|하지|할까)|계획\s?(세워|짜)/;
const TOMORROW = /내일.*(일정|할\s?일|계획|뭐)/;
const BACKLOG = /(밀린|못\s?(한|끝낸)|미완료|지난).*(옮|가져|정리|넣)/;
const ORGANIZE = /(자동\s?)?분류(해|좀|정리)/;
const REMEMBER = /^\s*(?:기억해(?:\s?줘)?|기억할\s?것|메모리)\s*[:：]?\s*(.+)$/s;

function listDay(items: Item[], date: string, label: string) {
  const list = items.filter(x => x.date === date && x.kind !== 'note' && !x.done).sort(byTime);
  if (!list.length) return `${label}은 아직 비어 있어요.`;
  return [`${label} 일정 ${list.length}개예요.`, ...list.slice(0, 8).map(x => `· ${x.time ? koreanTime(x.time) : '언제든'}  ${x.title}`)].join('\n');
}

/** Records a model gets: around today, the backlog, undated tasks and today's notes. */
export function agentRecords(items: Item[], now = today()) {
  const from = addDays(now, -7), to = addDays(now, 21);
  const near = items.filter(x => x.date && x.date >= from && x.date <= to);
  const late = backlog(items, now).filter(x => x.date < from).slice(0, 30);
  const undated = items.filter(x => !x.date && !x.done && x.kind !== 'event').slice(0, 30);
  const picked = [...new Map([...near, ...late, ...undated].map(x => [x.id, x])).values()];
  // Nearest first, so trimming drops the far edges.
  return picked.sort((a, b) => Math.abs(Date.parse(a.date || now) - Date.parse(now)) - Math.abs(Date.parse(b.date || now) - Date.parse(now)));
}

function payloadFor(input: string, items: Item[], now: string, profile?: Profile) {
  const records = agentRecords(items, now);
  const clock = nowMinutes();
  const stamp = `${now} ${String(Math.floor(clock / 60)).padStart(2, '0')}:${String(clock % 60).padStart(2, '0')} (${weekdayName(now)})`;
  const shape = (x: Item) => ({id: x.id, title: x.title, kind: x.kind, date: x.date, time: x.time, duration: x.duration, done: x.done,
    category: x.category ?? '미분류', ...(x.priority === '높음' ? {priority: '높음'} : {}),
    ...(x.date && x.date < now && !x.done && x.kind === 'task' ? {backlog: urgencyLabel(urgency(x, now))} : {})});
  let shared = records;
  const about = profile ? profileForAgent(profile) : {};
  const build = () => JSON.stringify({request: input, now: stamp, ...about, records: shared.map(shape)});
  let text = build();
  while (text.length > 26000 && shared.length > 10) {
    shared = shared.slice(0, Math.floor(shared.length * 0.8));
    text = build();
  }
  return {text, shared};
}

/** Applies drafts unless something still needs the person; returns the reply parts. */
function apply(items: Item[], drafts: Draft[]): Pick<AgentReply, 'next' | 'undo' | 'changes' | 'review'> | {blocked: string} {
  const blocking = drafts.flatMap(d => openIssues(d, items, drafts).blocking);
  if (blocking.length) return {review: drafts};
  try {
    const next = applyDrafts(items, drafts);
    return {
      next,
      undo: {previous: drafts.filter(d => d.before).map(d => d.before!), added: drafts.filter(d => !d.before).map(d => d.item.id)},
      changes: drafts.map(describeDraft),
    };
  } catch (e) {
    return {blocked: (e as Error).message};
  }
}

export async function runAgent(input: string, items: Item[], choice: Choice, history: ChatEntry[], label = '', profile?: Profile): Promise<AgentReply> {
  const now = today();
  const desktop = window.daru;
  if (choice.provider !== 'local' && desktop) {
    const {text, shared} = payloadFor(input, items, now, profile);
    const past = history.filter(e => !e.error && !e.proactive).slice(-8).map(e => ({
      role: e.role === 'user' ? 'user' as const : 'assistant' as const, content: e.text.slice(0, 2000),
    }));
    while (past.length && past[0].role !== 'user') past.shift();
    try {
      const reply = await desktop.askAgent(choice.provider, [...past, {role: 'user', content: text}], choice.model);
      const suggestion = readSuggestion(reply, shared, items, `${label || choice.provider} (다루 채팅)`);
      if (!suggestion.drafts?.length) return {text: suggestion.text, by: label};
      const result = apply(items, suggestion.drafts);
      if ('blocked' in result) return {text: `${suggestion.text}\n\n적용하지 못했어요. ${result.blocked}`, by: label, error: true};
      return {text: suggestion.text, by: label, ...result};
    } catch (e) {
      return {text: (e as Error).message, by: label, error: true};
    }
  }

  // Daru on its own.
  const remember = input.match(REMEMBER)?.[1]?.trim();
  if (remember) return {text: `기억할게요. 설정 > 다루가 기억하는 나에서 보고 고칠 수 있어요.\n· ${remember}`, by: '다루', remember};
  if (BRIEF.test(input)) return {...briefingText(items, now), by: '다루'};
  if (TOMORROW.test(input)) return {text: listDay(items, addDays(now, 1), '내일'), by: '다루'};
  if (BACKLOG.test(input)) {
    const {next, moved, previous} = moveBacklog(items, now);
    if (!moved.length) return {text: '옮길 미완료 할 일이 없어요.', by: '다루'};
    return {text: `급한 순서로 ${moved.length}개를 오늘로 옮겼어요.`, by: '다루', next,
      undo: {previous, added: []}, changes: moved.map(x => `‘${x.title}’ → 오늘${x.time ? ' ' + koreanTime(x.time) : ''}`)};
  }
  if (ORGANIZE.test(input)) {
    const sorted = organizeAll(items);
    if (!sorted) return {text: '새로 분류할 항목이 없어요.', by: '다루'};
    return {text: `${sorted.previous.length}개를 분류했어요.`, by: '다루', next: sorted.next, undo: {previous: sorted.previous, added: []}, changes: sorted.lines};
  }
  const planned = planInput(items, input);
  if (planned.type === 'command') {
    const r = planned.result;
    return r.changed ? {text: r.reply, by: '다루', next: r.items, undo: {previous: items.filter(x => r.items.some(y => y.id === x.id && y !== x)), added: []}} : {text: r.reply, by: '다루'};
  }
  if (needsReview(planned.drafts)) return {text: '확인이 필요한 부분이 있어요. 아래에서 골라 주세요.', by: '다루', review: planned.drafts};
  const result = apply(items, planned.drafts);
  if ('blocked' in result) return {text: result.blocked, by: '다루', error: true};
  const saved = planned.drafts.map(d => d.item);
  const head = saved.length === 1 ? `‘${saved[0].title}’ 저장했어요.` : `${saved.length}개 저장했어요.`;
  return {text: head, by: '다루', ...result};
}

/** Undo that restores earlier versions and removes added records, keeping other later edits. */
export function undoChanges(current: Item[], undo: Undo) {
  const map = new Map(undo.previous.map(x => [x.id, x]));
  return [
    ...current.filter(x => !undo.added.includes(x.id)).map(x => map.get(x.id) ?? x),
    ...undo.previous.filter(p => !current.some(x => x.id === p.id)),
  ];
}

// ---------------------------------------------------------------------------
// Routines: what the agent says when one runs
// ---------------------------------------------------------------------------

export function routineMessage(r: Routine, items: Item[], now = today(), clock = nowMinutes()): {text: string; chips: Chip[]} {
  if (r.action === 'brief') {
    const b = briefingText(items, now, clock);
    return {text: `‘${r.title}’ 시간이에요.\n${b.text}`, chips: b.chips};
  }
  if (r.action === 'backlog') {
    const p = plan(items, now, clock);
    const left = [...p.open, ...p.backlog];
    if (!left.length) return {text: `‘${r.title}’ 시간이에요. 오늘 할 일을 모두 끝냈어요. 수고했어요!`, chips: []};
    const lines = [`‘${r.title}’ 시간이에요. 아직 남은 일이 ${left.length}개예요.`,
      ...left.slice(0, 6).map(x => `· ${x.title}${x.date < now ? ` (${daysLate(x.date, now)}일 지남)` : ''}`)];
    return {text: lines.join('\n'), chips: [
      {label: '내일로 미루고 정리해 줘', prompt: '오늘 못 끝낸 일을 급한 순서대로 내일 이후 빈 시간에 다시 배치해 줘'},
      {label: '급한 일 오늘로', action: 'move-backlog'},
    ]};
  }
  if (r.action === 'ask') return {text: `‘${r.title}’ 시간이에요.${r.text ? `\n${r.text}` : ''}`, chips: r.text ? [{label: '지금 하기', prompt: r.text}] : []};
  return {text: r.text ? `${r.title}\n${r.text}` : `‘${r.title}’ 시간이에요.`, chips: []};
}
