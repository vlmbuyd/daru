import {allChatEntries, loadChats, pushChat, type ChatEntry} from './chatStore';
import {deadlineCandidates} from './deadlineReview';
import {deadlineTime, koreanTime, today, type Item} from './domain';

export type DeadlineQuestion = {
  day: string;
  id: string;
  title: string;
  version: string;
  evidence: {id: string; version: string}[];
  answer?: 'done' | 'keep';
};
type Source = ReturnType<typeof deadlineCandidates>[number];

const keyFor = (x: Item) => 'deadline-check@' + x.date + '/' + x.id;
const quote = (x: Item) => '‘' + x.title + '’';

function question({deadline, evidence}: Source, day: string) {
  const shown = evidence.slice(0, 2);
  const prev = shown.map(x => (x.date === day ? '오늘 ' : '어제 ') + quote(x)).join(', ');
  const when = deadlineTime(deadline) ? ' ' + koreanTime(deadlineTime(deadline)).replace(':00', '시').replace(/:(\d\d)/, '시 $1분') : '';
  const text = quote(deadline) + ' 마감이 오늘' + when + (when.endsWith('시') ? '예요.\n' : '이에요.\n') +
    prev + ' 작업을 마치셨어요. 마감도 완료로 표시할까요?';
  const check: DeadlineQuestion = {
    day, id: deadline.id, title: deadline.title, version: deadline.updatedAt,
    evidence: shown.map(x => ({id: x.id, version: x.updatedAt})),
  };
  return {text, check};
}

/** A question is a local message, never a model request or an implicit write. */
export function askAboutDeadlines(items: Item[], day = today()) {
  const candidates = deadlineCandidates(items, day);
  if (!candidates.length) return;
  const asked = new Set(allChatEntries().map(e => e.routine));
  let first: ChatEntry | undefined;
  for (const candidate of candidates) {
    const key = keyFor(candidate.deadline);
    if (asked.has(key)) continue;
    const message = pushChat({role: 'agent', by: '플롭', proactive: true, routine: key, ...question(candidate, day)});
    first ??= message;
  }
  return first;
}

// Recheck both sides even if a second window edited an item while this bubble was visible.
export function pendingDeadline(entry: ChatEntry, items: Item[], day = today()) {
  const q = entry.check;
  if (!q || q.answer || q.day !== day) return;
  const stored = loadChats().threads.flatMap(t => t.entries).find(e => e.id === entry.id)?.check;
  if (!stored || stored.answer || stored.id !== q.id) return;
  const candidate = deadlineCandidates(items, day).find(({deadline}) => deadline.id === q.id);
  if (!candidate || candidate.deadline.updatedAt !== q.version || candidate.deadline.title !== q.title) return;
  if (!q.evidence.every(proof => candidate.evidence.some(x => x.id === proof.id && x.updatedAt === proof.version))) return;
  return candidate.deadline;
}

export function deadlineAnswer(input: string) {
  const text = input.trim().replace(/[.!,~\s]+/g, '');
  if (/^(네|예|응|그래|맞아|(?:네|예|응)?(?:세편모두|모두|다|전부)?(?:했어|했어요|완료했어|완료했어요)|완료(로)?(처리|표시)?해(줘|주세요)?)$/.test(text)) return 'done';
  if (/^(아니|아니요|아직|아직이야|아직이에요|그대로(둘게|둬|두세요)|남겨(줘|주세요))$/.test(text)) return 'keep';
}
