import {memoryInput, type MemoryInput} from './memoryPolicy';
import {getPersona} from './persona';
import {askCloud} from './cloud/client';
import {workspaceStorage as localStorage} from './workspaceStorage';
/**
 * The in-app agent. Without a model it still briefs, ranks the backlog and saves
 * typed plans by Daru's own rules; with ChatGPT or Claude it hands the request and
 * the relevant records to the model and applies what comes back, with an undo.
 */
import {iconText} from './lineIcons';
import {recalled, historyOverview, periodRecap} from './recall';
import {isDue, addDays, categoryLabel, categoryName, deadlineTime, endTime, koreanTime, nowMinutes, overlaps, timeRange, today, weekdayName, type Item} from './domain';
import {categorySet, inputCategoryLabels, type CategorySet} from './prefs';
import {applyCategoryOps, categoryCommand, moveToCategory, readCategoryOps, resolveMove, type CategoryCommand} from './categoryOps';
import {applyDrafts, needsReview, openIssues, planInput, type Draft} from './commands';
import {describeDraft, modelCategories, readSuggestion, replyObject} from './modelActions';
import {backlog, byTime, organize, overdue, plan, urgency, urgencyLabel} from './rules';
import type {ChatEntry, Chip, Undo} from './chatStore';
import {isDaily, sleepReply, SKIP_SLEEP, SLEEP_CHECK, SLEEP_QUESTION} from './daily';
import {reminder, weekText} from './reminders';
import {profileForAgent, type Profile, type Routine} from './profile';
import {guidanceRequest, type ReplyGuidance} from './replyGuidance';
import {appState, applyAppOps, lookup, MAX_LOOKUPS, MAX_ROUNDS, type NavTarget} from './agentTools';

export type Provider = 'local' | 'chatgpt' | 'claude' | 'cloud';
export type Choice = {provider: Provider; model: string};
export type Option = Choice & {label: string};

const CHOICE_KEY = 'daru.agent.choice';
export function loadChoice(): Choice {
  try {
    const v = JSON.parse(localStorage.getItem(CHOICE_KEY) || '{}');
    if (['local', 'chatgpt', 'claude', 'cloud'].includes(v.provider) && typeof v.model === 'string') return v;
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
  remember?: MemoryInput;
  guidance?: ReplyGuidance | null;
  localOnly?: boolean;
  /** Category names, colors and icons to save, with the set to restore on undo. */
  categories?: {next: CategorySet; previous: CategorySet};
  /** Daily times, routines, memory or a screen to open, checked against the profile the model saw. */
  app?: {ops: unknown[]; lines: string[]; open?: NavTarget};
};

const daysLate = (date: string, now: string) => Math.round((Date.parse(now) - Date.parse(date)) / 86400000);

function agendaLine(x: Item, status = '') {
  const due = isDue(x);
  const end = deadlineTime(x);
  const work = x.time && (!due || x.time !== end) ? timeRange(x.time, endTime(x)) : '';
  const deadline = due ? [end && koreanTime(end), '**마감**'].filter(Boolean).join(' ') : '';
  return ['·', status, work || (!due ? '시간 미정' : ''), !work && deadline, x.title,
    work && deadline && `(${deadline})`].filter(Boolean).join(' ');
}

// ---------------------------------------------------------------------------
// Things the agent can say on its own
// ---------------------------------------------------------------------------

export function briefingText(items: Item[], now = today(), clock = nowMinutes()): {text: string; chips: Chip[]} {
  const p = plan(items, now, clock);
  const lines: string[] = [];
  if (!p.todays.length) lines.push('오늘은 잡힌 일정이 없어요.');
  else if (!p.open.length) lines.push(`오늘 할 일 ${p.todays.length}개를 모두 끝냈어요.`);
  else {
    lines.push(`오늘 할 일이 ${p.open.length}개 남았어요.`);
    // Surface the current and next commitments even when earlier tasks are unfinished.
    const focus = [p.current, p.next].filter((x): x is Item => !!x);
    const due = p.open.filter(isDue).sort((a, b) => (deadlineTime(a) || '24:00').localeCompare(deadlineTime(b) || '24:00'));
    const shown = [...new Set([...focus, ...due, ...p.open])].slice(0, 5).sort(byTime);
    for (const x of shown) lines.push(agendaLine(x, x === p.current ? '**지금**' : x === p.next ? '**다음**' : ''));
    if (p.open.length > shown.length) lines.push(`외 ${p.open.length - shown.length}개`);
  }
  const chips: Chip[] = [];
  if (p.backlog.length) {
    const top = p.backlog[0];
    lines.push(`**밀린 일 ${p.backlog.length}개** 중 ‘${top.title}’부터 챙겨 보세요. (${daysLate(top.date, now)}일 지남)`);
    chips.push({label: `밀린 일 ${Math.min(3, p.backlog.length)}개 오늘로 가져오기`, action: 'move-backlog'});
  }
  if (p.notes.length) {
    lines.push(`오늘 메모는 ${p.notes.length}개예요.`);
    chips.push({label: '메모를 할 일로 바꾸기', prompt: '오늘 메모를 할 일로 정리하고 비어 있는 시간에 배치해 줘'});
  }
  if (!p.open.length && p.upcoming.length) lines.push(`다음 일정은 ${weekdayName(p.upcoming[0].date)}요일 ‘${p.upcoming[0].title}’이에요.`);
  return {text: lines.join('\n'), chips};
}

/** What the agent says first when the day starts, or nothing when there is nothing to say. */
export function greeting(items: Item[], now = today(), clock = nowMinutes()) {
  const p = plan(items, now, clock);
  if (!p.open.length && !p.backlog.length) return null;
  const hello = clock < 11 * 60 ? '좋은 아침이에요. ' : '';
  const brief = briefingText(items, now, clock);
  return {text: hello + brief.text, chips: [{label: '이번 주 일정', prompt: '이번 주에 뭐 있어요?'} as Chip, ...brief.chips]};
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
  const labels = inputCategoryLabels();
  return {
    next: items.map(x => byId.has(x.id) ? {...x, category: byId.get(x.id), updatedAt: stamp} : x),
    previous: changes.map(c => c.item),
    lines: changes.slice(0, 8).map(c => `‘${c.item.title}’ → ${categoryLabel(c.category, labels)}`),
  };
}

// ---------------------------------------------------------------------------
// Answering
// ---------------------------------------------------------------------------

const QUESTION = /[?？]|알려|보여|브리핑|요약|뭐|무엇|어떤|언제|어떻게|몇\s*(개|건|시)|있(?:어|나|니|을까)|없(?:어|나|니)|인가요|할까|해도\s*돼/;
const WEEK = /이번\s*주(?!말)/;
const DUE = /마감|기한/;
const SELECTED = /^(?:선택한\s*날짜|선택한\s*날|이날|그날)에?/;
const NOTE = /^(메모|아이디어)\s*[:：]/;
const ADD = /^(.*?)(?:(?:일정|할\s*일)\s*)?(?:추가|등록|저장)(?:해\s*(?:줘요?|주세요)?)?[.!]?$/;
const REMOVE = /^(.*?)\s*(?:삭제(?:해)?|지워|지우기)\s*(?:줘요?|주세요)?[.!]?$/;
const QUICK = /^(?:목록$|(?:완료|되돌리기) .+|수정 .+?\s*=>\s*\S)/;
const INCOMPLETE = /^(?:수정|완료|되돌리기|변경|취소|추가|등록|저장)(?:\s|$)|(?:삭제|지워|수정|취소|변경|완료|옮겨|미뤄|바꿔|추가|등록|저장)(?:해|해줘|할래|해줘요)?[.!]?$|(?:줘요?|주세요|줄래요?)[.!]?$/;
const BACKLOG = /(밀린|못\s?(한|끝낸)|미완료|지난).*(옮|가져|정리|넣)/;
const ORGANIZE = /(자동\s?)?분류(해|좀|정리)/;
const REMEMBER = /^\s*(?:기억해(?:\s?줘)?|기억할\s?것|메모리)\s*[:：]?\s*(.+)$/s;

function listDay(items: Item[], date: string, label: string) {
  const list = items.filter(x => x.date === date && x.kind !== 'note' && !x.done).sort(byTime);
  if (!list.length) return `${label} 일정은 없어요.`;
  return [`${label} 일정은 ${list.length}개예요.`, ...list.slice(0, 8).map(x => agendaLine(x)),
    ...(list.length > 8 ? [`외 ${list.length - 8}개`] : [])].join('\n');
}

function localQuery(input: string, items: Item[], now: string, contextDate?: string): AgentReply | undefined {
  const question = QUESTION.test(input);
  const selected = contextDate && SELECTED.test(input) ? contextDate : undefined;
  const subject = input.replace(SELECTED, '').trim();
  const bare = /^(?:(?:이번\s*주|오늘|내일|모레)(?:에|은|는|까지)?\s*)?(?:주요\s*)?(?:일정|할\s*일|계획|마감(?:할\s*일)?|기한)[.!]?$/.test(subject);
  if (!question && !bare && !/계획\s*(세워|짜)/.test(input)) return;
  const deadline = DUE.test(input) || /(?:오늘|내일|모레|이번\s*주)까지/.test(input);
  if (WEEK.test(input)) return {text: weekText(items, now, nowMinutes(), deadline), by: '플롭'};
  const day = input.match(/오늘|내일|모레/)?.[0];
  const date = selected ?? addDays(now, day === '내일' ? 1 : day === '모레' ? 2 : 0);
  const label = selected ?? day ?? '오늘';
  if (deadline) {
    const due = reminder(items, date)?.due ?? [];
    const text = due.length ? [`${label} 마감은 ${due.length}건이에요.`,
      ...due.map(x => `· ${deadlineTime(x) ? koreanTime(deadlineTime(x)) + ' ' : ''}${x.title}`)].join('\n') : `${label} 마감할 일이 없어요.`;
    return {text, by: '플롭'};
  }
  if (selected || day === '내일' || day === '모레') return {text: listDay(items, date, label), by: '플롭'};
  if (day || bare || /브리핑|요약|일정|할\s*일|뭐\s?(해야|하지|할까)|계획\s?(세워|짜)/.test(input))
    return {...briefingText(items, now), by: '플롭'};
}

function deletionTarget(target: string, items: Item[], now: string, contextDate?: string) {
  const prefix = target.match(/^(오늘|내일|모레|어제|\d{4}-\d{2}-\d{2})(?:에)?\s+/);
  const day = prefix?.[1];
  const selected = contextDate && SELECTED.test(target);
  const date = selected ? contextDate : day && (/^\d/.test(day) ? day
    : addDays(now, day === '어제' ? -1 : day === '내일' ? 1 : day === '모레' ? 2 : 0));
  const title = (selected ? target.replace(SELECTED, '') : target.slice(prefix?.[0].length ?? 0)).trim();
  const candidates = items.filter(x => !date || x.date === date);
  // Prefer a literal title (e.g. '가을') before treating its last syllable as a particle.
  const exact = candidates.filter(x => x.title === title);
  if (exact.length) return exact;
  const plain = title.replace(/[을를]$/, '').trim().replace(/^[‘“"'](.+)[’”"']$/, '$1');
  return candidates.filter(x => x.title === plain);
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

const PAYLOAD_LIMIT = 28000;

/** One record as the model sees it. */
function shapeRecord(x: Item, labels: ReturnType<typeof inputCategoryLabels>, now: string) {
  return {id: x.id, title: x.title, kind: x.kind, date: x.date, time: x.time, duration: x.duration, done: x.done,
    deadline: isDue(x), dueTime: x.dueTime, routine: x.routine, monthly: x.monthly, ...(x.yearly ? {yearly: true} : {}),
    category: categoryLabel(categoryName(x.category), labels), ...(x.priority === '높음' ? {priority: '높음'} : {}),
    ...(x.date && x.date < now && !x.done && x.kind === 'task' ? {backlog: urgencyLabel(urgency(x, now))} : {})};
}

function payloadFor(input: string, items: Item[], now: string, profile?: Profile, selected_date?: string) {
  const labels = inputCategoryLabels();
  const allowed = modelCategories(labels);
  const selected = selected_date ? items.filter(x => x.date === selected_date) : [];
  // Periods and titles the request names come first, so trimming never drops what was asked about.
  const asked = recalled(items, input, now);
  const records = [...new Set([...asked.items, ...selected, ...agentRecords(items, now)])];
  const history = historyOverview(items, now);
  const clock = nowMinutes();
  const stamp = `${now} ${String(Math.floor(clock / 60)).padStart(2, '0')}:${String(clock % 60).padStart(2, '0')} (${weekdayName(now)})`;
  const shape = (x: Item) => shapeRecord(x, labels, now);
  let shared = records;
  const about = profile ? profileForAgent(profile) : {};
  const reply_preferences = profile?.replyGuidance?.enabled ? profile.replyGuidance.text : undefined;
  const icons = categorySet().categoryIcons;
  const category_details = [...allowed].map(([name, key]) => ({name, ...(icons[key] ? {icon: icons[key]} : {}), builtin: !key.startsWith('custom:')}));
  const app_state = profile ? appState(profile) : undefined;
  const build = () => JSON.stringify({request: input, assistant_name:getPersona().name, now: stamp, selected_date, category_options: [...allowed.keys()], category_details, ...about, reply_preferences,
    ...(app_state ? {app_state} : {}), ...(asked.ranges.length ? {requested_ranges: asked.ranges} : {}), history, records: shared.map(shape)});
  let text = build();
  // The model bridges take at most 30,000 characters a message.
  while (text.length > PAYLOAD_LIMIT && shared.length > 10) {
    shared = shared.slice(0, Math.floor(shared.length * 0.8));
    text = build();
  }
  return {text, shared, allowed, stamp, labels};
}

/** Applies drafts unless something still needs the person; returns the reply parts. */
function apply(items: Item[], drafts: Draft[]): Pick<AgentReply, 'next' | 'undo' | 'changes' | 'review'> | {blocked: string} {
  const issues = drafts.map(d => openIssues(d, items, drafts));
  if (drafts.some(d => d.remove) || issues.some(issue => issue.notes.length || issue.blocking.length)) return {review: drafts};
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

export async function runAgent(input: string, items: Item[], choice: Choice, history: ChatEntry[], label = '', profile?: Profile, contextDate?: string, signal?: AbortSignal): Promise<AgentReply> {
  const now = today();
  signal?.throwIfAborted();
  const preference = guidanceRequest(input, profile?.replyGuidance);
  if (preference) return {...preference, by: '플롭', localOnly: true};
  const sleep = sleepReply(input, items, history, now);
  if (sleep) return sleep;
  const reviewDelete = (review: Draft[]): AgentReply => review.some(d => d.remove && isDaily(d.item))
    ? {text: '매일 반복하는 일정은 시간표에서 선택한 날만 삭제할 수 있어요.', by: '플롭'}
    : {text: '삭제할 일정과 날짜를 확인해 주세요.', by: '플롭', review};
  const desktop = window.daru;
  if (choice.provider !== 'local' && (desktop || choice.provider === 'cloud')) {
    const ask = (messages: {role:'user'|'assistant';content:string}[], requestId: string) => choice.provider === 'cloud' ? askCloud(messages,signal) : desktop!.askAgent(choice.provider as 'chatgpt'|'claude',messages,choice.model,requestId);
    const {text, shared: sent, allowed, stamp, labels} = payloadFor(input, items, now, profile, contextDate);
    const shared = [...sent];
    const past = history.filter(e => !e.error && !e.proactive && !e.localOnly).slice(-8).map(e => ({
      role: e.role === 'user' ? 'user' as const : 'assistant' as const, content: e.text.slice(0, 2000),
    }));
    while (past.length && past[0].role !== 'user') past.shift();
    let requestId = crypto.randomUUID();
    const cancel = () => void desktop?.cancelAgent?.(requestId).catch(() => {});
    signal?.addEventListener('abort', cancel, {once: true});
    try {
      // The model may look records up before it answers: Daru runs each lookup and asks again.
      const messages: {role: 'user' | 'assistant'; content: string}[] = [...past, {role: 'user', content: text}];
      let reply = await ask(messages, requestId);
      signal?.throwIfAborted();
      for (let round = 1; ; round++) {
        const queries = replyObject(reply)?.lookup;
        if (!Array.isArray(queries) || !queries.length) break;
        if (round > MAX_ROUNDS) return {text: '기록을 여러 번 찾아봤지만 답을 정리하지 못했어요. 기간이나 제목을 조금 더 알려 주세요.', by: label, error: true};
        const results = queries.slice(0, MAX_LOOKUPS).map(q => lookup(items, q, labels));
        for (const r of results) for (const x of r.records) if (!shared.some(y => y.id === x.id)) shared.push(x);
        const shaped = results.map(r => ({...r, records: r.records.map(x => shapeRecord(x, labels, now))}));
        const note = round === MAX_ROUNDS ? 'This was the last lookup. Answer the original request now with what you found.'
          : 'Answer the original request now, or look up again if something is still missing.';
        let content = JSON.stringify({lookup_results: shaped, now: stamp, note});
        // Keep the message within what the model bridges accept.
        while (content.length > PAYLOAD_LIMIT && shaped.some(r => r.records.length > 5)) {
          for (const r of shaped) r.records = r.records.slice(0, Math.max(5, Math.floor(r.records.length * 0.7)));
          content = JSON.stringify({lookup_results: shaped, now: stamp, note});
        }
        messages.push({role: 'assistant', content: reply.slice(0, 4000)}, {role: 'user', content});
        requestId = crypto.randomUUID();
        reply = await ask(messages, requestId);
        signal?.throwIfAborted();
      }
      const current = modelCategories(inputCategoryLabels());
      for (const [name, key] of allowed) if (current.get(name) !== key) allowed.delete(name);
      const ops = readCategoryOps(reply);
      const before = categorySet();
      const sorted = ops ? applyCategoryOps(before, ops) : undefined;
      if (sorted && !('error' in sorted)) {
        for (const [name, key] of sorted.names) allowed.set(name, key);
        for (const [name, key] of allowed) if (sorted.removed.includes(key)) allowed.delete(name);
      }
      const categories = sorted && !('error' in sorted) ? {categories: {next: sorted.set, previous: before}} : {};
      const categoryLines = sorted && !('error' in sorted) ? sorted.lines : [];
      const categoryNote = sorted && 'error' in sorted ? `\n\n분류는 바꾸지 못했어요. ${sorted.error}` : '';
      // App changes are checked here against the profile the model saw, then applied again to the latest one.
      const appOps = replyObject(reply)?.app;
      const checked = appOps !== undefined && profile ? applyAppOps(profile, appOps) : undefined;
      const app = checked && !('error' in checked) ? {app: {ops: appOps as unknown[], lines: checked.lines, ...(checked.open ? {open: checked.open} : {})}} : {};
      const appLines = checked && !('error' in checked) ? checked.lines.filter(l => !l.startsWith('화면 열기')) : [];
      const appNote = checked && 'error' in checked ? `\n\n앱 설정은 바꾸지 못했어요. ${checked.error}` : '';
      const extraLines = [...categoryLines, ...appLines];
      const suggestion = readSuggestion(reply, shared, items, `${label || choice.provider} (플롭 채팅)`, allowed);
      const remember = suggestion.remember;
      const fallback = suggestion.text || (extraLines.length ? '바꿔 두었어요.' : '');
      if (!suggestion.drafts?.length) return {text: fallback + categoryNote + appNote, by: label, ...categories, ...app,
        ...(extraLines.length ? {changes: extraLines} : {}), ...(remember ? {remember} : {})};
      if (suggestion.drafts.some(d => d.remove)) return {...reviewDelete(suggestion.drafts), ...categories, ...app};
      const result = apply(items, suggestion.drafts);
      if ('blocked' in result) return {text: `${suggestion.text}\n\n적용하지 못했어요. ${result.blocked}`, by: label, error: true};
      return {text: (result.review ? '저장하기 전에 일정과 시간을 확인해 주세요.' : suggestion.text) + categoryNote + appNote, by: label, ...result, ...categories, ...app,
        ...(result.changes ? {changes: [...extraLines, ...result.changes]} : {}), ...(remember ? {remember} : {})};
    } catch (e) {
      return {text: (e as Error).message, by: label, error: true};
    } finally { signal?.removeEventListener('abort', cancel); }
  }
  if (choice.provider !== 'local') return {text: '설정에서 구독 계정을 연결한 뒤 다시 시도해 주세요.', error: true};

  // Daru on its own.
  input = input.trim();
  const asked = categoryCommand(input, categorySet());
  if (asked) return categoryReply(asked, items);
  const remember = input.match(REMEMBER)?.[1]?.trim();
  if (remember && !memoryInput(remember)) return {text: '이 요청은 개인 기억에 넣지 않아요. 일정의 변경이나 답변 방식 설정으로 적용해 주세요.', by:'플롭'};
  if (remember) return {text: `기억할게요. 설정 → 기억에서 확인하고 수정할 수 있어요.\n· ${remember}`, by: '플롭', remember};
  const single = !input.includes('\n') && !NOTE.test(input);
  const quick = single && QUICK.test(input);
  const deletion = single && !quick && (input.match(REMOVE) ?? input.match(/^(?:삭제(?:해)?|지워)\s*(?:줘요?|주세요)?\s+(.+)$/));
  if (deletion) {
    if (!deletion[1].trim()) return {text: '삭제할 일정의 제목을 알려 주세요.', by: '플롭'};
    const found = deletionTarget(deletion[1].trim(), items, now, contextDate);
    if (found.length !== 1) return {text: found.length ? '같은 제목이 여러 개예요. 일정 패널에서 날짜를 확인하고 삭제해 주세요.' : '제목이 일치하는 일정을 찾지 못했어요.', by: '플롭'};
    const x = found[0];
    return reviewDelete([{key: x.id, line: input, item: x, before: x, remove: true, warnings: []}]);
  }
  const addition = single && !quick && input.match(ADD);
  const request = single && !addition && !quick;
  if (request) {
    const recap = periodRecap(items, input, now);
    if (recap) return {text: recap, by: '플롭'};
    const answer = localQuery(input, items, now, contextDate);
    if (answer) return answer;
  }
  if (request && !QUESTION.test(input) && BACKLOG.test(input)) {
    const {next, moved, previous} = moveBacklog(items, now);
    if (!moved.length) return {text: '옮길 미완료 할 일이 없어요.', by: '플롭'};
    return {text: `급한 순서로 ${moved.length}개를 오늘로 옮겼어요.`, by: '플롭', next,
      undo: {previous, added: []}, changes: moved.map(x => `‘${x.title}’ → 오늘${x.time ? ' ' + koreanTime(x.time) : ''}`)};
  }
  if (request && !QUESTION.test(input) && ORGANIZE.test(input)) {
    const sorted = organizeAll(items);
    if (!sorted) return {text: '새로 분류할 항목이 없어요.', by: '플롭'};
    return {text: `${sorted.previous.length}개를 분류했어요.`, by: '플롭', next: sorted.next, undo: {previous: sorted.previous, added: []}, changes: sorted.lines};
  }
  // planInput accepts any text as a title. Keep unresolved requests out of that path,
  // including when one of several pasted lines is a question or an incomplete command.
  const unclear = (line: string) => !NOTE.test(line) && (QUESTION.test(line) || INCOMPLETE.test(line)
    || /삭제|지워|지우기|(?:변경|취소|수정|추가|완료)해/.test(line));
  const clarify = {text: '일정을 바꾸지 않았어요. 일정을 보려면 “오늘 일정 알려 줘”, 추가하려면 “내일 오후 3시 회의”처럼 적어 주세요.', by: '플롭'};
  if (addition) input = addition[1].trim();
  if (!input || (addition && /^(?:수정|완료|되돌리기|목록)(?:\s|$)/.test(input))
    || (!addition && !quick && input.split('\n').some(line => unclear(line.trim())))) return clarify;
  if (contextDate && !quick) input = input.replace(SELECTED, contextDate + ' ');
  const planned = planInput(items, input);
  if (planned.type === 'command') {
    const r = planned.result;
    return r.changed ? {text: r.reply, by: '플롭', next: r.items, undo: {previous: items.filter(x => r.items.some(y => y.id === x.id && y !== x)), added: []}} : {text: r.reply, by: '플롭'};
  }
  if (planned.drafts.some(d => (d.item.date || d.item.time) && d.item.title === d.line))
    return {text: '추가할 일정의 제목도 함께 적어 주세요.', by: '플롭'};
  if (needsReview(planned.drafts)) return {text: '확인이 필요한 부분이 있어요. 아래에서 골라 주세요.', by: '플롭', review: planned.drafts};
  const result = apply(items, planned.drafts);
  if ('blocked' in result) return {text: result.blocked, by: '플롭', error: true};
  const saved = planned.drafts.map(d => d.item);
  const head = saved.length === 1 ? `‘${saved[0].title}’ 저장했어요.` : `${saved.length}개 저장했어요.`;
  return {text: head, by: '플롭', ...result};
}

/** A category request Daru understood without a model: change the categories and move records. */
function categoryReply(command: CategoryCommand, items: Item[]): AgentReply {
  if (command.reply !== undefined) return {text: command.reply, by: '플롭'};
  const previous = categorySet();
  let set = previous;
  const changes: string[] = [], said: string[] = [];
  if (command.ops?.length) {
    const result = applyCategoryOps(set, command.ops);
    if ('error' in result) return {text: result.error, by: '플롭'};
    set = result.set;
    changes.push(...result.lines);
    for (const op of command.ops) {
      const name = op.new_name ?? op.name;
      if (op.op === 'create') said.push(op.icon?.includes(':') ? `‘${name}’ 분류를 만들고 ${iconText(op.icon)}을 붙였어요.` : `‘${op.icon ? op.icon + ' ' : ''}${name}’ 분류를 만들었어요.`);
      else if (op.op === 'delete') said.push(`‘${op.name}’ 분류를 지웠어요. 이 분류였던 일정은 미분류로 보여요.`);
      else if (op.icon !== undefined && !op.new_name && !op.color) said.push(op.icon ? `‘${name}’ 분류 아이콘을 ${op.icon.includes(':') ? iconText(op.icon) + '으' : op.icon}로 바꿨어요.` : `‘${name}’ 분류 아이콘을 없앴어요.`);
      else said.push(`‘${name}’ 분류를 바꿨어요.`);
    }
  }
  let moved: Pick<AgentReply, 'next' | 'undo'> = {};
  if (command.move) {
    const target = resolveMove(set, command.move);
    if ('error' in target) {
      if (!changes.length) return {text: target.error, by: '플롭'};
      said.push(target.error);
    } else {
      const {next, previous: before} = moveToCategory(items, set.palette, target.to, target.match);
      const name = categoryLabel(target.to, set.categoryLabels);
      if (before.length) {
        moved = {next, undo: {previous: before, added: []}};
        changes.push(`${target.label} ${before.length}개 → ${name}`);
        said.push(`${target.label} ${before.length}개를 ‘${name}’ 분류로 옮겼어요.`);
      } else said.push(`‘${name}’로 옮길 일정이 없어요.`);
    }
  }
  if (command.note) said.push(command.note);
  else if (command.ops?.some(op => op.op === 'create')) said.push('할 일 패널의 ‘관리’나 설정 → 분류에서 색과 아이콘을 고칠 수 있어요.');
  return {text: said.join('\n'), by: '플롭', ...(changes.length ? {changes} : {}), ...moved,
    ...(set !== previous ? {categories: {next: set, previous}} : {})};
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
  if (r.id === SLEEP_CHECK) return {text: SLEEP_QUESTION, chips: [{label: '오늘은 건너뛰기', prompt: SKIP_SLEEP}]};
  if (r.action === 'upcoming') {
    const next = reminder(items, now, clock);
    return {text: next?.text ?? '이번 주에 남은 주요 일정이 없어요.', chips: next ? [{label: '이번 주 일정', prompt: '이번 주에 뭐 있어요?'}] : []};
  }
  if (r.action === 'brief') {
    const b = briefingText(items, now, clock);
    return {text: `‘${r.title}’ 시간이에요.\n${b.text}`, chips: b.chips};
  }
  if (r.action === 'backlog') {
    const {all: left, backlog: late} = overdue(items, now, clock);
    if (!left.length) return {text: `‘${r.title}’ 시간이에요. 시간이 지났는데 못 끝낸 일은 없어요. 수고했어요!`, chips: []};
    const lines = [`‘${r.title}’ 시간이에요. 시간이 지났는데 아직 완료하지 않은 일이 ${left.length}개 있어요.`,
      ...left.slice(0, 6).map(x => `· ${x.title}${x.date < now ? ` (${daysLate(x.date, now)}일 지남)` : x.time ? ` (${x.time})` : ''}`),
      '끝낸 일은 체크해 주시고, 못 한 일은 옮겨 드릴게요.'];
    const chips: Chip[] = [{label: '못 한 일 내일로 옮기기', prompt: '시간이 지났는데 아직 완료하지 않은 일을 내일 빈 시간으로 옮겨 줘'}];
    if (late.length) chips.push({label: `밀린 일 ${Math.min(3, late.length)}개 오늘로 가져오기`, action: 'move-backlog'});
    return {text: lines.join('\n'), chips};
  }
  if (r.action === 'ask') return {text: `‘${r.title}’ 시간이에요.${r.text ? `\n${r.text}` : ''}`, chips: r.text ? [{label: '지금 하기', prompt: r.text}] : []};
  return {text: r.text ? `${r.title}\n${r.text}` : `‘${r.title}’ 시간이에요.`, chips: []};
}
