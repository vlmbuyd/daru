import {addDays, categoryKey, categoryName, inMonthView, isBirthday, isCustomCategory, isDue, minutes, mondayOf, monthDates, shortDate, today, weekday, yearDates, type CategoryColors, type Item} from './domain';
import {isNightSleep, routineIcon, wokeAtMidnight} from './daily';

/**
 * Statistics are built from time that was actually spent: timed items marked done,
 * plus minutes written in a study log. Plans that were not done never count.
 */
export type Entry = {date: string; start: number | null; minutes: number; category: string; title: string; sleep: boolean};

export const FOCUS = ['공부', '프로젝트', '회의', '취업', '미분류'] as const;
const SLEEP = /취침|수면|낮잠|^잠$|잠자기|^밤잠$/;

export const isSleep = (title: string) => SLEEP.test(title);

export function entriesOf(items: Item[]): Entry[] {
  const list: Entry[] = [];
  // A check-in can reuse a manually entered slice, so IDs alone cannot identify a pair.
  const beforeMidnight = new Map<string, Item | null>();
  const afterMidnight = new Map<string, Item | null>();
  for (const x of items) {
    if (!x.done || !x.date || !isNightSleep(x) || wokeAtMidnight(x)) continue;
    if (minutes(x.time) + x.duration === 1440) {
      const wakeDate = addDays(x.date, 1);
      beforeMidnight.set(wakeDate, beforeMidnight.has(wakeDate) ? null : x);
    } else if (x.time === '00:00') {
      afterMidnight.set(x.date, afterMidnight.has(x.date) ? null : x);
    }
  }
  const joined = new Set<Item>();
  for (const [date, x] of afterMidnight) {
    const bed = beforeMidnight.get(date);
    if (bed && x && bed.duration + x.duration <= 1080) {
      list.push({date: x.date, start: minutes(bed.time), minutes: bed.duration + x.duration,
        category: categoryName(x.category), title: x.title, sleep: true});
      joined.add(bed);
      joined.add(x);
    }
  }
  for (const x of items) {
    if (x.kind === 'note') continue;
    const category = categoryName(x.category);
    if (x.done && x.date && x.time && !joined.has(x))
      list.push({date: wokeAtMidnight(x) ? x.sleepWakeDate! : x.date, start: minutes(x.time), minutes: x.duration, category, title: x.title, sleep: isSleep(x.title)});
    for (const [date, m] of Object.entries(x.studyLog ?? {}))
      if (m > 0) list.push({date, start: null, minutes: m, category: '공부', title: x.title, sleep: false});
  }
  return list;
}

export const isFocus = (e: Entry) => !e.sleep && ((FOCUS as readonly string[]).includes(e.category) || isCustomCategory(e.category));

// ---------------------------------------------------------------------------
// Periods
// ---------------------------------------------------------------------------

export type Scope = 'day' | 'week' | 'month' | 'year';

export type Period = {scope: Scope; dates: string[]; prev: string[]; label: string; prevLabel: string; current: boolean};

/**
 * While a period is still running, compare it with the same stretch of the one before
 * (Dec 1–9 against Nov 1–9), so a half-finished month never looks like a drop.
 */
export function periodOf(scope: Scope, anchor: string, now = today()): Period {
  const p = fullPeriod(scope, anchor, now);
  if (!p.current || scope === 'day') return p;
  const elapsed = p.dates.filter(d => d <= now).length;
  const prev = scope === 'year' ? p.prev.filter(d => d.slice(5) <= now.slice(5)) : p.prev.slice(0, elapsed);
  return {...p, prev, prevLabel: `${p.prevLabel} 이맘때`};
}

function fullPeriod(scope: Scope, anchor: string, now: string): Period {
  if (scope === 'day') {
    const current = anchor === now;
    return {scope, dates:[anchor], prev:[addDays(anchor,-1)], current, label:current ? '오늘' : shortDate(anchor), prevLabel:current ? '어제' : '전날'};
  }
  if (scope === 'week') {
    const start = mondayOf(anchor);
    const dates = Array.from({length: 7}, (_, i) => addDays(start, i));
    const current = dates.includes(now);
    return {scope, dates, prev: dates.map(d => addDays(d, -7)), current,
      label: current ? '이번 주' : `${Number(start.slice(5, 7))}월 ${Number(start.slice(8))}일 주`, prevLabel: current ? '지난주' : '그 전 주'};
  }
  if (scope === 'month') {
    const month = anchor.slice(0, 7);
    const dates = monthDates(month).filter(d => d.startsWith(month));
    const prevMonth = addDays(month + '-01', -1).slice(0, 7);
    const current = month === now.slice(0, 7);
    return {scope, dates, prev: monthDates(prevMonth).filter(d => d.startsWith(prevMonth)), current,
      label: current ? '이번 달' : `${Number(month.slice(5))}월`, prevLabel: current ? '지난달' : `${Number(prevMonth.slice(5))}월`};
  }
  const year = anchor.slice(0, 4);
  const current = year === now.slice(0, 4);
  return {scope, dates: yearDates(year), prev: yearDates(String(Number(year) - 1)), current,
    label: current ? '올해' : `${year}년`, prevLabel: current ? '작년' : `${Number(year) - 1}년`};
}

export function shiftPeriod(scope: Scope, anchor: string, direction: number) {
  if (scope === 'day') return addDays(anchor, direction);
  if (scope === 'week') return addDays(anchor, 7 * direction);
  if (scope === 'month') {
    const [y, m] = anchor.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1 + direction, 1)).toISOString().slice(0, 10);
  }
  return `${Number(anchor.slice(0, 4)) + direction}-01-01`;
}

/** Keep the selected calendar day when changing scope, clamping leap days and short months. */
export function shiftReview(scope: Scope, anchor: string, direction: number, now = today()) {
  let date = shiftPeriod(scope, anchor, direction);
  if (scope === 'month' || scope === 'year') {
    const month = scope === 'year' ? date.slice(0, 4) + anchor.slice(4, 7) : date.slice(0, 7);
    const last = addDays(shiftPeriod('month', month + '-01', 1), -1);
    const wanted = month + anchor.slice(7);
    date = wanted > last ? last : wanted;
  }
  return date > now ? now : date;
}

export type Highlight = {
  title:string; category:string; date:string; done:number; timed:number; logged:number; rank:number;
  days:Set<string>; lastDate:string;
};

/** A log records time on its own date. It is never evidence that the task was completed. */
/** A title without its episode numbers or quoted extras: "알고리즘 3문제 (BFS)" → "알고리즘 문제". */
export function plainTitle(title: string) {
  return title.trim().replace(/\s+/g, ' ')
    .replace(/[<《「“"(（\[][^>》」”")）\]]*[>》」”")）\]]$/, '')
    .replace(/\s*\d+\s*(?:회차|회|장|문제|강|일차|주차|번째|차|편|권|개|쪽|p)?(?=\s|$)/g, '')
    .replace(/\s+/g, ' ').trim() || title.trim();
}

/**
 * What a run of records was really about. A [tag] wins; otherwise a first word
 * shared by several different titles ("알고리즘 스터디", "알고리즘 문제 풀기")
 * becomes the theme, and a title used alone stays itself.
 */
export function themer(items: Item[]) {
  const firsts = new Map<string, Set<string>>();
  for (const x of items) {
    const plain = plainTitle(x.title.replace(/^\s*\[[^\]]+\]\s*/, ''));
    const first = plain.split(' ')[0];
    if (first.length >= 2 && plain.includes(' ')) firsts.set(first, (firsts.get(first) ?? new Set()).add(plain));
  }
  return (title: string) => {
    const tag = title.match(/^\s*\[([^\]]+)\]/)?.[1].trim();
    if (tag) return tag;
    const plain = plainTitle(title);
    const first = plain.split(' ')[0];
    return (firsts.get(first)?.size ?? 0) >= 2 ? first : plain;
  };
}

/** How much an activity mattered in a period: time spent and how often it came back count most. */
export const weightOf = (row: Pick<Highlight, 'timed' | 'logged' | 'days' | 'done' | 'rank'>) =>
  row.timed + row.logged + row.days.size * 40 + row.done * 15 + (row.rank >= 3 ? 30 : 0);

export function retrospective(items: Item[], dates: string[], now = today(), palette?: CategoryColors) {
  const days = new Set(dates.filter(date => date <= now));
  const theme = themer(items.filter(x => days.has(x.date)));
  const titles = new Map<string, Map<string, number>>();
  const groups = new Map<string, Highlight>();
  const completedDays = new Set<string>();
  const byCategory = new Map<string, number>();
  let completed = 0, logged = 0;
  function record(item: Item, date: string, add: number, done: boolean) {
    const category = !done ? '공부' : palette ? categoryKey(item.category, palette) : categoryName(item.category);
    const title = item.title.trim().replace(/\s+/g, ' ');
    const key = JSON.stringify([category, theme(title)]);
    let row = groups.get(key);
    if (!row) {
      row = {title, category, date, lastDate:date, done:0, timed:0, logged:0, rank:0, days:new Set()};
      groups.set(key, row);
    }
    const seen = titles.get(key) ?? new Map<string, number>();
    seen.set(title, (seen.get(title) ?? 0) + 1);
    titles.set(key, seen);
    // One title keeps its full name; several become their shared theme.
    row.title = seen.size > 1 ? JSON.parse(key)[1] : title;
    row.days.add(date);
    if (row.date > date) row.date = date;
    if (row.lastDate < date) row.lastDate = date;
    if (done) {
      row.done++;
      completed++;
      completedDays.add(date);
      byCategory.set(category, (byCategory.get(category) ?? 0) + 1);
      if (item.time) row.timed += item.duration;
      row.rank = Math.max(row.rank, isDue(item) || item.priority === '높음' ? 3 : inMonthView(item) ? 2 : 1);
    } else {
      logged += add;
      row.logged += add;
      row.rank = Math.max(row.rank, 1);
    }
  }
  for (const x of items) {
    if (x.kind === 'note' || isBirthday(x)) continue;
    const ordinary = (routineIcon(x) || x.routine) && !isDue(x) && x.priority !== '높음'
      && x.monthly !== true && x.category !== '회의' && x.category !== '개인 약속';
    if (x.done && days.has(x.date) && !ordinary) record(x, x.date, 0, true);
    for (const [date, m] of Object.entries(x.studyLog ?? {})) {
      if (days.has(date) && m > 0) record(x, date, m, false);
    }
  }
  // What you spent the most time on and kept coming back to leads; a one-off deadline doesn't.
  const highlights = [...groups.values()].sort((a,b) =>
    weightOf(b) - weightOf(a) || b.lastDate.localeCompare(a.lastDate) || a.title.localeCompare(b.title, 'ko'));
  return {completed, logged, highlights, completedDays: completedDays.size, byCategory};
}

// ---------------------------------------------------------------------------
// Summaries
// ---------------------------------------------------------------------------

export type Summary = {
  focus: number;
  byCategory: Record<string, number>;
  life: number;
  sleep: {nights: number; average: number; bedtime: number | null};
  /** Days with any focus time. */
  activeDays: number;
  /** Days that have passed (or all days, for a past period). */
  days: number;
  perDay: Map<string, number>;
};

/** Minutes after 18:00 the day before; 0시 30분 → 390, 23시 → 300. */
const nightClock = (start: number) => (start + 6 * 60) % 1440;

export function summarize(entries: Entry[], dates: string[], now = today()): Summary {
  const set = new Set(dates);
  const byCategory: Record<string, number> = {};
  const perDay = new Map<string, number>();
  let focus = 0, life = 0, sleepTotal = 0, nights = 0, bed = 0, bedCount = 0;
  for (const e of entries) {
    if (!set.has(e.date)) continue;
    if (e.sleep) {
      sleepTotal += e.minutes;
      nights += 1;
      if (e.start !== null) { bed += nightClock(e.start); bedCount += 1; }
    } else if (isFocus(e)) {
      focus += e.minutes;
      byCategory[e.category] = (byCategory[e.category] ?? 0) + e.minutes;
      perDay.set(e.date, (perDay.get(e.date) ?? 0) + e.minutes);
    } else life += e.minutes;
  }
  return {
    focus, byCategory, life, perDay,
    sleep: {nights, average: nights ? Math.round(sleepTotal / nights) : 0, bedtime: bedCount ? (Math.round(bed / bedCount) + 18 * 60) % 1440 : null},
    activeDays: perDay.size,
    days: dates.filter(d => d <= now).length || dates.length,
  };
}

/** Focus minutes per date for the whole history, for grass and streaks. */
export function focusByDate(entries: Entry[]) {
  const map = new Map<string, number>();
  for (const e of entries) if (isFocus(e)) map.set(e.date, (map.get(e.date) ?? 0) + e.minutes);
  return map;
}

export function focusLevel(m: number) {
  if (!m) return 0;
  if (m < 60) return 2;
  if (m < 150) return 3;
  if (m < 300) return 4;
  return 5;
}

/** Consecutive days with focus time, ending today (or yesterday, while today is still open). */
export function focusStreak(map: Map<string, number>, now = today()) {
  let day = map.get(now) ? now : addDays(now, -1), count = 0;
  while (map.get(day)) { count += 1; day = addDays(day, -1); }
  let best = 0, run = 0;
  for (const d of [...map.keys()].sort()) {
    run = map.get(addDays(d, -1)) ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return {current: count, best};
}

// ---------------------------------------------------------------------------
// Patterns across the whole history
// ---------------------------------------------------------------------------

/** Average focus minutes per weekday (0 = Monday), counting every day since the first record. */
export function weekdayPattern(entries: Entry[], until = today()) {
  const focus = entries.filter(isFocus);
  if (!focus.length) return null;
  const first = focus.reduce((a, e) => e.date < a ? e.date : a, until);
  const totals = Array(7).fill(0), counts = Array(7).fill(0);
  for (let d = first; d <= until; d = addDays(d, 1)) counts[(weekday(d) + 6) % 7] += 1;
  for (const e of focus) if (e.date <= until) totals[(weekday(e.date) + 6) % 7] += e.minutes;
  return totals.map((t, i) => counts[i] ? Math.round(t / counts[i]) : 0);
}

/** Focus minutes falling in each hour of the day. */
export function hourPattern(entries: Entry[], until = today()) {
  const hours = Array(24).fill(0);
  for (const e of entries) {
    if (!isFocus(e) || e.start === null || e.date > until) continue;
    for (let m = e.start; m < e.start + e.minutes; m += 1) hours[Math.floor(m / 60) % 24] += 1;
  }
  return hours;
}

/** The `width`-hour window holding the most focus time. */
export function peakWindow(hours: number[], width = 4) {
  const total = hours.reduce((a, b) => a + b, 0);
  if (!total) return null;
  let best = 0, at = 0;
  for (let h = 0; h < 24; h++) {
    if (!hours[h]) continue; // a window starts where focus starts
    let sum = 0;
    for (let k = 0; k < width; k++) sum += hours[(h + k) % 24];
    if (sum > best) { best = sum; at = h; }
  }
  return {start: at, end: (at + width) % 24, share: Math.round(best / total * 100)};
}

/** [미션] 페이먼츠 step2 → 미션; knot 기획 회의 → knot when knot is also used as a tag. */
export function topicOf(title: string, tags: Set<string>) {
  const tag = title.match(/^\s*\[([^\]]+)\]/);
  if (tag) return tag[1].trim();
  const word = title.trim().split(/\s+/)[0];
  return tags.has(word.toLowerCase()) ? word : title.trim();
}

export function topTopics(entries: Entry[], dates: string[], limit = 6) {
  const set = new Set(dates);
  const tags = new Set(entries.map(e => e.title.match(/^\s*\[([^\]]+)\]/)?.[1].trim().toLowerCase()).filter(Boolean) as string[]);
  const totals = new Map<string, {minutes: number; category: string; count: number}>();
  for (const e of entries) {
    if (!set.has(e.date) || !isFocus(e)) continue;
    const key = topicOf(e.title, tags);
    const row = totals.get(key) ?? {minutes: 0, category: e.category, count: 0};
    row.minutes += e.minutes;
    row.count += 1;
    totals.set(key, row);
  }
  return [...totals.entries()].map(([topic, r]) => ({topic, ...r})).sort((a, b) => b.minutes - a.minutes).slice(0, limit);
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

export const hm = (m: number) => {
  m = Math.round(m);
  if (m < 60) return `${m}분`;
  return `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}`;
};
/** 52.5 → "52.5시간" for big totals, otherwise 시간·분. */
export const hours = (m: number) => m >= 600 ? `${Math.round(m / 6) / 10}시간` : hm(m);
export const clockWord = (m: number) => {
  const h = Math.floor(m / 60) % 24, mm = m % 60;
  return `${h === 0 ? '밤' : h < 12 ? '오전' : '오후'} ${h % 12 || 12}시${mm ? ` ${mm}분` : ''}`;
};
const DAYS = ['월', '화', '수', '목', '금', '토', '일'];
/** Whether a Korean word ends in a final consonant, for 과/와 and 이었/였. */
const batchim = (word: string) => {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0;
};

/** A few plain sentences worth knowing, most useful first. */
export function insightsFor(period: Period, cur: Summary, prev: Summary, week: number[] | null, peak: ReturnType<typeof peakWindow>, streak: {current: number}) {
  const lines: string[] = [];
  if (cur.focus || prev.focus) {
    const diff = cur.focus - prev.focus;
    const rate = Math.min(diff < 0 && cur.focus ? 99 : Infinity, prev.focus ? Math.round(Math.abs(diff) / prev.focus * 100) : 0);
    if (!cur.focus) lines.push(`${period.label}에는 아직 집중 기록이 없어요. ${period.prevLabel}에는 ${hours(prev.focus)} 집중했어요.`);
    else if (!prev.focus) lines.push(`${period.label} 집중 시간은 ${hours(cur.focus)}이에요.`);
    else if (Math.abs(diff) < 30) lines.push(`${period.label} 집중 시간은 ${hours(cur.focus)}으로 ${period.prevLabel}${batchim(period.prevLabel) ? '과' : '와'} 비슷해요.`);
    else lines.push(`${period.label} 집중 시간은 ${hours(cur.focus)}으로 ${period.prevLabel}보다 ${hm(Math.abs(diff))}(${rate}%) ${diff > 0 ? '늘었어요' : '줄었어요'}.`);
  }
  const cats = Object.entries(cur.byCategory).sort((a, b) => b[1] - a[1]);
  if (cats.length && cur.focus) lines.push(`집중 시간의 ${Math.round(cats[0][1] / cur.focus * 100)}%는 ${cats[0][0]}${batchim(cats[0][0]) ? '이었어요' : '였어요'}.`);
  if (week && week.some(Boolean)) {
    const best = week.indexOf(Math.max(...week));
    const worst = week.indexOf(Math.min(...week));
    const times = week[worst] ? ` 가장 적은 ${DAYS[worst]}요일의 ${Math.round(week[best] / week[worst] * 10) / 10}배예요.` : '';
    lines.push(`${DAYS[best]}요일에 가장 많이 집중해요. 평균 ${hm(week[best])}으로,${times || ` ${DAYS[worst]}요일은 거의 기록이 없어요.`}`);
  }
  if (peak) lines.push(`집중 기록의 ${peak.share}%가 ${clockWord(peak.start * 60)}–${clockWord(peak.end * 60).replace(/^오[전후] /, '')} 사이에 몰려 있어요.`);
  if (cur.sleep.nights >= 3 && cur.sleep.bedtime !== null) lines.push(`평균 ${hm(cur.sleep.average)} 자고, 보통 ${clockWord(cur.sleep.bedtime)}쯤 잠들어요.`);
  if (streak.current >= 3) lines.push(`${streak.current}일 연속으로 집중 시간을 기록하고 있어요.`);
  return lines;
}

/** Drop trailing chapter ranges and parenthetical detail, never half a word. */
export function activityTitle(title: string) {
  const short = title.replace(/\s*[（(][^()（）]*[）)]\s*$/, '')
    .replace(/\s+\d+(?:[-.]\d+)?\s*[~–—]\s*\d+(?:[-.]\d+)?(?:강|장|절)?$/, '').trim();
  return short || title;
}

/** A recap based on recorded activity, without turning future plans into accomplishments. */
export function narrativeRecap(current: ReturnType<typeof retrospective>) {
  const rows = current.highlights;
  if (!rows.length) return ['아직 이 기간에 마친 활동이 없어요. 완료한 일과 기록한 시간이 쌓이면 함께 돌아볼 수 있어요.'];
  const selected: Highlight[] = [];
  const take = (row?: Highlight) => { if (row && !selected.includes(row)) selected.push(row); };
  take(rows[0]);
  take(rows.find(x => /영화|공연|전시|여행|수료|졸업|디프리|회식|축제|기념|데이트/.test(x.title)));
  for (const row of rows) if (selected.length < 5) take(row);
  const named = (x: Highlight) => '‘' + activityTitle(x.title) + '’';
  const ongoing = selected.filter(x => x.days.size > 1);
  const completed = selected.filter(x => x.done && !ongoing.includes(x));
  const logged = selected.filter(x => !x.done && !ongoing.includes(x));
  const lines: string[] = [];
  if (ongoing.length) lines.push(ongoing.map(named).join(', ') + ' 같은 활동을 여러 날에 걸쳐 이어 갔어요.');
  if (completed.length) lines.push(completed.map(named).join(', ') + (ongoing.length ? ' 같은 활동도 마쳤어요.' : ' 같은 활동을 마쳤어요.'));
  if (logged.length) lines.push(logged.map(named).join(', ') + '에 시간을 들인 기록도 남겼어요.');
  if (selected.length > 1) {
    const groups = new Set(selected.map(x => x.category));
    lines.push(groups.size > 1 ? (ongoing.length ? '꾸준히 한 일과 기억할 만한 활동이 함께 쌓인 시간이었어요.' : '여러 관심사에 시간을 나누어 쓴 기간이었어요.') : '‘' + activityTitle(rows[0].title) + '’을 중심으로 활동을 쌓아 갔어요.');
  }
  return lines;
}
