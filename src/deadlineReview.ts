import {addDays, validDate, type Item} from './domain';
import {isDaily, routineIcon} from './daily';
import {isDue} from './reminders';
import {byTime} from './rules';

type Candidate = {deadline: Item; evidence: Item[]};
type Title = {subject: string; labels: string[]; members: string[]};

// Keep episode, revision and assignment numbers. Only explicit dates and clock
// times are metadata. In particular, a bare "3편" is not a date or a tag.
const date = /(?<![\p{L}\d.])(?:(?:\d{4}[-/])?\d{1,2}[-/]\d{1,2}|\d{4}\.\d{1,2}\.\d{1,2}|\d{2}\.\d{2}|(?:\d{4}년\s*)?\d{1,2}월\s*\d{1,2}일)(?!\d|\.\d|편|화|차|부|회|번|강)(?:\s*\([월화수목금토일]\))?(?:\s*까지)?/gu;
const time = /(?<!\d)(?:(?:오전|오후)\s*)?\d{1,2}(?::\d{2}(?!\d)|시(?!간|즌)(?:\s*\d{1,2}분|\s*반)?)(?:\s*까지)?/g;
const action = /(?:및|하고|후)?(?:마감일?|제출기한|납부기한|기한|업로드|검수|편집|제출|게시|발행|전송|올리기|작업|완료|최종본?|하기|끝)$/;
const compact = (value: string) => value.replace(/[^\p{L}\p{N}]/gu, '');

function subjectOf(value: string) {
  let key = compact(value.replace(/^(?:오늘|어제|내일|금일|마감)\s*/u, ''));
  while (action.test(key)) key = key.replace(action, '');
  return key;
}

function titleOf(item: Item): Title {
  const labels: string[] = [];
  let members: string[] = [];
  const label = (raw: string) => {
    const key = subjectOf(raw);
    if (key && !/^(공부|프로젝트|업무|개인|일상|중요|할일|취업)$/.test(key)) labels.push(key);
  };
  for (const tag of item.tags.normalize('NFKC').toLowerCase().split(/[,#]/)) label(tag.trim());
  const text = item.title.normalize('NFKC').toLowerCase().replace(date, ' ').replace(time, ' ')
    .replace(/\[([^\]]+)\]|(?:^|\s)#([\p{L}][\p{L}\p{N}_-]*)/gu, (_, bracket, tag) => {
      const raw = bracket ?? tag;
      if (/\d/.test(raw)) return raw;
      label(raw);
      return ' ';
    })
    .replace(/\(([^()]+)\)/g, (match, group: string) => {
      const parts = group.split(/[·ㆍᆞ•∙⋅,\/|&]+/).map(compact);
      if (parts.length < 2 || members.length || parts.some(x => !x) || new Set(parts).size !== parts.length) return match;
      members = parts;
      return ' ';
    });
  let subject = subjectOf(text.trim());
  if (members.length) {
    // With an explicit list, "3편" describes its size, not episode number 3.
    const count = /(?<![제\d])(?:총)?(\d+)(?:편|건|개|명|팀)/.exec(subject);
    if (count) subject = Number(count[1]) === members.length ? subject.replace(count[0], '') : '';
  }
  return {subject, members, labels};
}

const specific = (key: string) => key.length >= 3 && /\p{L}/u.test(key)
  && !/^(?:프로젝트|콘텐츠|자료|보고서|발표회|발표자료|동영상|영상|과제|회의록|디자인|썸네일|기획안|포트폴리오|업무|블로그|유튜브)$/.test(key);

/** Suggest a review only. A completed part never establishes that the deadline itself is done. */
export function deadlineCandidates(items: Item[], day: string): Candidate[] {
  if (!validDate(day)) return [];
  const yesterday = addDays(day, -1);
  const recent = items.filter(x => (x.date === day || x.date === yesterday) && x.kind !== 'note'
    && !x.routine && !isDaily(x) && !routineIcon(x));
  const index = new Map<string, {candidate: Candidate; labels: string[]; member?: string}[]>();
  const candidates: Candidate[] = [];
  for (const deadline of recent) {
    if (deadline.date !== day || deadline.done || !isDue(deadline)) continue;
    const {subject, labels, members} = titleOf(deadline);
    if (!subject || (!members.length && !specific(subject))) continue;
    const candidate: Candidate = {deadline, evidence: []};
    const add = (key: string, member?: string) => {
      const list = index.get(key) ?? [];
      list.push({candidate, labels, member});
      index.set(key, list);
    };
    if (members.length) {
      if (subject.length < 2 || !/\p{L}/u.test(subject) || subject === '프로젝트') continue;
      for (const member of members) {
        add(member + subject, member);
        add(subject + member, member);
      }
    } else add(subject);
    candidates.push(candidate);
  }
  if (!candidates.length) return [];
  for (const item of recent) {
    if (!item.done || isDue(item)) continue;
    const {subject, labels, members} = titleOf(item);
    if (!subject || members.length) continue;
    const matches = new Set<Candidate>();
    for (const key of [subject, ...labels.map(x => x + subject)]) {
      for (const {candidate, labels: project, member} of index.get(key) ?? []) {
        if (item.id === candidate.deadline.id || (key !== subject && !labels.includes(member ?? ''))) continue;
        const context = labels.filter(x => x !== member);
        if (project.length && context.length && !project.some(x => context.includes(x))) continue;
        matches.add(candidate);
      }
    }
    // One generic completion must not be assigned to multiple outstanding deadlines.
    if (matches.size === 1) [...matches][0].evidence.push(item);
  }
  return candidates.filter(c => c.evidence.length).sort((a, b) => byTime(a.deadline, b.deadline));
}
