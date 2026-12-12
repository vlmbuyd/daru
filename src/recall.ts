import {addDays, type Item} from './domain';

/**
 * What 플롭 can remember beyond the next few weeks. The chat model only sees the
 * records sent with each request, so a question about "8월" or "작년 여름" has to
 * bring those records along; otherwise 플롭 answers that it can't see them.
 */
export type Range = {from: string; to: string};

const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const monthRange = (y: number, m: number): Range => ({from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(lastDay(y, m))}`});
const mondayOf = (date: string) => addDays(date, -((new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7));

/** Periods the request names, read the way a person would say them in Korean. */
export function requestedRanges(input: string, now: string): Range[] {
  const year = Number(now.slice(0, 4)), month = Number(now.slice(5, 7));
  const out: Range[] = [];
  const monday = mondayOf(now);
  const shiftMonth = (back: number): [number, number] => { const t = year * 12 + (month - 1) - back; return [Math.floor(t / 12), t % 12 + 1]; };
  const yearWord = (s?: string) => s === '작년' || s === '지난해' ? year - 1 : s === '재작년' ? year - 2 : s === '내년' ? year + 1 : s === '올해' ? year : undefined;

  for (const m of input.matchAll(/(?:(\d{4})\s*년\s*|(재작년|작년|지난해|올해|내년)\s*)?(\d{1,2})\s*월(?:\s*(\d{1,2})\s*일)?/g)) {
    const mm = Number(m[3]);
    if (mm < 1 || mm > 12) continue;
    // A bare month means the most recent one: in December "8월" is this August, in March it is last year's.
    const yy = m[1] ? Number(m[1]) : yearWord(m[2]) ?? (mm <= month ? year : year - 1);
    if (m[4]) {
      const d = `${yy}-${pad(mm)}-${pad(Math.min(Number(m[4]), lastDay(yy, mm)))}`;
      out.push({from: d, to: d});
    } else out.push(monthRange(yy, mm));
  }
  for (const m of input.matchAll(/(\d{4})\s*년(?!\s*\d{1,2}\s*월)/g)) out.push({from: `${m[1]}-01-01`, to: `${m[1]}-12-31`});
  for (const m of input.matchAll(/(재작년|작년|지난해|올해|내년)(?!\s*\d{1,2}\s*월)/g)) {
    const y = yearWord(m[1])!;
    const season = input.match(/봄|여름|가을|겨울|상반기|하반기/)?.[0];
    const span: Record<string, [number, number]> = {봄: [3, 5], 여름: [6, 8], 가을: [9, 11], 겨울: [12, 12], 상반기: [1, 6], 하반기: [7, 12]};
    const [a, b] = season ? span[season] : [1, 12];
    out.push({from: monthRange(y, a).from, to: season === '겨울' ? monthRange(y + 1, 2).to : monthRange(y, b).to});
  }
  if (/지난\s*달|저번\s*달/.test(input)) out.push(monthRange(month === 1 ? year - 1 : year, month === 1 ? 12 : month - 1));
  if (/이번\s*달/.test(input)) out.push(monthRange(year, month));
  if (/다음\s*달/.test(input)) out.push(monthRange(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1));
  if (/지난\s*주|저번\s*주/.test(input)) out.push({from: addDays(monday, -7), to: addDays(monday, -1)});
  if (/다음\s*주/.test(input)) out.push({from: addDays(monday, 7), to: addDays(monday, 13)});
  const recent = input.match(/(?:지난|최근)\s*(\d{1,3})\s*(일|주|개월|달)/);
  if (recent) {
    const n = Number(recent[1]);
    const days = recent[2] === '일' ? n : recent[2] === '주' ? n * 7 : n * 30;
    out.push({from: addDays(now, -days), to: now});
  }
  // “두 달 전”, “3주 전”, “한두 달 전”: the month or week that far back.
  const count = (w: string) => /^\d+$/.test(w) ? Number(w) : ({한: 1, 두: 2, 세: 3, 석: 3, 네: 4, 넉: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10} as Record<string, number>)[w];
  const ago = '(\\d{1,2}|한|두|세|석|네|넉|다섯|여섯|일곱|여덟|아홉|열)';
  const pair = input.match(/(한두|두세|서너)\s*(달|개월|주)\s*(?:정도\s*)?전/);
  if (pair) {
    const [a, b] = pair[1] === '한두' ? [1, 2] : pair[1] === '두세' ? [2, 3] : [3, 4];
    if (pair[2] === '주') out.push({from: addDays(monday, -7 * b), to: addDays(monday, -7 * (a - 1) - 1)});
    else {
      const start = shiftMonth(b), end = shiftMonth(a);
      out.push({from: monthRange(start[0], start[1]).from, to: monthRange(end[0], end[1]).to});
    }
  } else {
    for (const m of input.matchAll(new RegExp(ago + '\\s*(달|개월|주|일)\\s*(?:정도\\s*|쯤\\s*)?(?:전|前)', 'g'))) {
      const n = count(m[1]);
      if (!n) continue;
      if (m[2] === '일') out.push({from: addDays(now, -n), to: addDays(now, -n)});
      else if (m[2] === '주') out.push({from: addDays(monday, -7 * n), to: addDays(monday, -7 * n + 6)});
      else { const [y, mm] = shiftMonth(n); out.push(monthRange(y, mm)); }
    }
  }
  if (/몇\s*(?:달|개월)\s*전/.test(input)) out.push({from: addDays(now, -184), to: addDays(now, -28)});
  if (/어제/.test(input)) out.push({from: addDays(now, -1), to: addDays(now, -1)});
  for (const m of input.matchAll(/(\d{4}-\d{2}-\d{2})/g)) out.push({from: m[1], to: m[1]});
  return out;
}

const STOP = new Set(['일정', '할일', '요약', '정리', '알려줘', '보여줘', '주요', '이벤트', '언제', '했던', '했어', '있었던', '무엇', '뭐였지', '뭐야', '그때', '해줘', '수정', '삭제', '옮겨줘', '바꿔줘', '기록', '회고', '여름', '가을', '겨울', '상반기', '하반기']);

/** Title words worth searching for anywhere in the history, e.g. "토익 언제 봤지?" → 토익. */
export function searchTerms(input: string) {
  return [...new Set(input.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/)
    .map(w => w.replace(/(?:에서|으로|에게|까지|부터|이랑|하고|은|는|이|가|을|를|에|의|도|랑|로)$/u, ''))
    .filter(w => w.length >= 2 && !STOP.has(w) && !/^\d+(?:년|월|일|주|시)?$/.test(w) && !/^(?:지난|이번|다음|작년|올해|내년|재작년|저번|최근|어제|오늘|내일|모레)/.test(w)))];
}

/** Records the request reaches back (or forward) for: named periods first, then title matches. */
export function recalled(items: Item[], input: string, now: string, limit = 160) {
  const ranges = requestedRanges(input, now);
  const inRange = items.filter(x => x.date && ranges.some(r => x.date >= r.from && x.date <= r.to))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || ''));
  const terms = searchTerms(input);
  const found = terms.length ? items.filter(x => terms.some(t => x.title.includes(t))).slice(-40) : [];
  const picked = [...new Map([...found, ...thin(inRange, limit)].map(x => [x.id, x])).values()];
  return {ranges, items: picked.slice(0, limit + 40)};
}

/** Keeps a long period readable: the notable things first, routine meals and sleep last. */
function thin(list: Item[], limit: number) {
  if (list.length <= limit) return list;
  const routine = /^(?:아침|점심|저녁|식사|취침|수면|기상|샤워)/;
  const score = (x: Item) => (x.priority === '높음' ? 4 : 0) + (x.kind === 'event' ? 2 : 0) + (x.done ? 1 : 0) - (x.routine || routine.test(x.title) ? 6 : 0);
  return [...list].sort((a, b) => score(b) - score(a)).slice(0, limit)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * One line per month the person has records for, newest first: how much was
 * done and the titles that stood out. Lets 플롭 answer "올해 뭐 했지?" and know
 * which months to ask about, without sending every record.
 */
export function historyOverview(items: Item[], now: string, months = 36) {
  const from = addDays(now, -months * 31);
  const byMonth = new Map<string, Item[]>();
  for (const x of items) {
    if (!x.date || x.date < from || x.date > now) continue;
    const key = x.date.slice(0, 7);
    byMonth.set(key, [...byMonth.get(key) ?? [], x]);
  }
  const routine = /^(?:아침|점심|저녁|식사|취침|수면|기상|샤워)/;
  return [...byMonth.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([month, list]) => {
    const counts = new Map<string, number>();
    for (const x of list) if (!x.routine && !routine.test(x.title)) counts.set(x.title, (counts.get(x.title) ?? 0) + 1);
    const notable = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([t, n]) => n > 1 ? `${t}×${n}` : t);
    return {month, records: list.length, done: list.filter(x => x.done).length, notable};
  });
}

const routineTitle = /^(?:아침|점심|저녁|식사|취침|수면|기상|샤워)/;

/** A plain recap of a past period for when no model is connected: what stood out, then how much was done. */
export function periodRecap(items: Item[], input: string, now: string): string | undefined {
  if (!/요약|정리|뭐\s*(?:했|한)|무엇을\s*했|돌아보|회고|어땠|했던\s*일|한\s*일/.test(input)) return;
  const ranges = requestedRanges(input, now);
  if (!ranges.length) return;
  const r = {from: ranges.map(x => x.from).sort()[0], to: ranges.map(x => x.to).sort().at(-1)!};
  const list = items.filter(x => x.date >= r.from && x.date <= r.to && !x.routine && !routineTitle.test(x.title));
  const label = r.from.slice(0, 7) === r.to.slice(0, 7) ? `${Number(r.from.slice(5, 7))}월` : `${r.from.slice(5).replace('-', '/')}~${r.to.slice(5).replace('-', '/')}`;
  if (!list.length) return `${label}에는 남겨 둔 기록이 없어요.`;
  const counts = new Map<string, {n: number; first: string; important: boolean}>();
  for (const x of list) {
    const c = counts.get(x.title);
    counts.set(x.title, {n: (c?.n ?? 0) + 1, first: c?.first ?? x.date, important: !!c?.important || x.priority === '높음' || x.kind === 'event'});
  }
  const top = [...counts.entries()].sort((a, b) => Number(b[1].important) - Number(a[1].important) || b[1].n - a[1].n).slice(0, 6);
  const done = list.filter(x => x.done).length;
  return [`${label}에는 기록이 ${list.length}개 있고, 그중 ${done}개를 끝냈어요.`,
    ...top.map(([t, c]) => `· ${t}${c.n > 1 ? ` (${c.n}번)` : ` · ${Number(c.first.slice(5, 7))}월 ${Number(c.first.slice(8))}일`}`)].join('\n');
}
