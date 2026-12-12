export type Kind = 'task' | 'event' | 'note';
export type Priority = '보통' | '높음';

export type Item = {
  id: string;
  title: string;
  kind: Kind;
  date: string;
  time: string;
  duration: number;
  list: string;
  tags: string;
  priority: Priority;
  done: boolean;
  source: string;
  updatedAt: string;
  /** User-defined order within a day's list, independent of timetable time. */
  listOrder?: number;
  category?: string;
  color?: string;
  google?: {id: string; etag: string; account: string; readOnly?: boolean};
  monthly?: boolean;
  routine?: boolean;
  deadline?: boolean;
  dueTime?: string;
  seriesId?: string;
  continuationOf?: string;
  sleepWakeDate?: string;
  studyLog?: Record<string, number>;
  /** A day to remember every year, such as an anniversary. Birthdays are found by their title. */
  yearly?: boolean;
};

export const TIME_ZONE = 'Asia/Seoul';

export const deadlineTime = (x: Item) => isDue(x) ? x.dueTime ?? x.time : x.time;
export const isDue = (x: Pick<Item, 'deadline' | 'title'>) => x.deadline ?? /마감|제출\s*기한|납부\s*기한/.test(x.title);

// Local all-day days to remember recur every year: birthdays by their title, other days by the yearly flag.
// Timed parties, gifts and imported events do not.
export const isBirthday = (x: Item) => x.kind === 'event' && !x.time && !!x.date && !x.google &&
  !x.seriesId && !x.routine && !isDue(x) && (x.yearly === true || (x.yearly !== false && /.+\s(?:생일|생신)$/.test(x.title.trim())));
/** Same rule under the name the 챙길 날 screen uses. */
export const isAnnual = isBirthday;
export const BIRTHDAY_PINK = '#F398BF';
export const today = (now = new Date()) =>
  new Intl.DateTimeFormat('sv-SE', {timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);

/** Minutes since midnight in Seoul. */
export function nowMinutes(now = new Date()) {
  const [h, m] = new Intl.DateTimeFormat('en-GB', {timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'})
    .format(now).split(':').map(Number);
  return h * 60 + m;
}

export const addDays = (date: string, n: number) =>
  new Date(Date.parse(date + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);

/** 0 = Sunday. */
export const weekday = (date: string) => new Date(date + 'T12:00:00Z').getUTCDay();

export const mondayOf = (date: string) => addDays(date, -((weekday(date) + 6) % 7));

export function validDate(s: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
}

export function blank(date = '', time = ''): Item {
  return {
    id: crypto.randomUUID(), title: '', kind: time ? 'event' : 'task', date, time, duration: 60,
    list: '기본 목록', tags: '', priority: '보통', done: false, source: '직접 입력', updatedAt: new Date().toISOString(),
  };
}

export const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export const clock = (value: number) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
export const endTime = (item: Item) => clock(Math.min(1440, minutes(item.time) + item.duration));

const WEEKDAYS = '일월화수목금토';
export const weekdayName = (date: string) => WEEKDAYS[weekday(date)];
export const shortDate = (date: string) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일`;
export const longDate = (date: string) => `${shortDate(date)} (${weekdayName(date)})`;

/** 오후 3:00 style label used in review and agenda rows. */
export function koreanTime(time: string) {
  const m = minutes(time), h = Math.floor(m / 60);
  if (m >= 1440) return '자정';
  return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(m % 60).padStart(2, '0')}`;
}

/** 오후 3:00–4:30, dropping the repeated 오전/오후 on the end time. */
export function timeRange(start: string, end: string) {
  const a = koreanTime(start), b = koreanTime(end);
  return a.slice(0, 2) === b.slice(0, 2) ? `${a}–${b.slice(3)}` : `${a}–${b}`;
}

// ---------------------------------------------------------------------------
// Quick input parsing
// ---------------------------------------------------------------------------

export type ParseResult = {
  item: Item;
  warnings: string[];
  /** Candidate start times when 오전/오후 is missing. Nothing is chosen for the user. */
  timeChoices?: string[];
};

export const AMBIGUOUS_DATE = '상대 날짜·요일·연도 없는 날짜는 직접 확인해 주세요.';
export const AMBIGUOUS_HALF = '오전·오후가 모호합니다. 시간을 골라 주세요.';
const TIME_TOKEN = String.raw`(?:(오전|오후|아침|새벽|저녁|밤|낮)\s*)?(\d{1,2})(?::(\d{2})|시(?!간)(?:\s*(\d{1,2})분|\s*(반))?)`;

type TimeToken = {hour: number; minute: number; half?: '오전' | '오후'; colon: boolean; valid: boolean};

function readTime(match: RegExpMatchArray, offset: number): TimeToken {
  const word = match[offset];
  const hour = Number(match[offset + 1]);
  const minute = match[offset + 4] ? 30 : Number(match[offset + 2] || match[offset + 3] || 0);
  const half = !word ? undefined : /오전|아침|새벽/.test(word) ? '오전' : '오후';
  const colon = match[offset + 2] !== undefined;
  const explicit = word === '오전' || word === '오후';
  const valid = hour <= 23 && minute <= 59 && (!explicit || (hour >= 1 && hour <= 12));
  return {hour, minute, half, colon, valid};
}

/** One 24h minute when clear, or two candidates when 오전/오후 is missing. */
function resolveTime(t: TimeToken): number[] {
  if (t.half && t.hour <= 12) return [((t.hour % 12) + (t.half === '오후' ? 12 : 0)) * 60 + t.minute];
  if (t.half || t.colon || t.hour === 0 || t.hour > 12) return [t.hour * 60 + t.minute];
  return [(t.hour % 12) * 60 + t.minute, ((t.hour % 12) + 12) * 60 + t.minute];
}

function nextWeekday(base: string, target: number) {
  return addDays(base, (target - weekday(base) + 7) % 7);
}

export function parse(line: string, base = today(), labels: CategoryLabels = {}): ParseResult {
  const source = line.trim();
  const item = blank();
  item.source = line;
  item.title = source;
  const warnings: string[] = [];
  let rest = ' ' + source + ' ';
  const cut = (text: string) => { rest = rest.replace(text, ' '); };

  const note = source.match(/^(메모|아이디어)\s*[:：]\s*/);
  if (note) {
    item.kind = 'note';
    item.title = source.slice(note[0].length).trim() || source;
    return {item, warnings};
  }
  item.kind = /회의|약속|미팅|면접|진료|예약|수업|강의/.test(source) ? 'event' : 'task';
  item.routine = /매일|매주|루틴|반복/.test(source);
  if (isDue({title: source})) item.deadline = true;
  if (/중요|급함/.test(source) || /!\s*$/.test(source)) item.priority = '높음';
  rest = rest.replace(/!+\s*$/, ' ');

  // #공부 → category, other #words → tags
  const tags: string[] = [];
  for (const m of source.matchAll(/#(개인\s+약속(?=\s|#|$)|[^\s#]+)/g)) {
    const category = categoryFromWord(m[1], labels);
    if (category && !item.category) item.category = category;
    else tags.push(m[1]);
    cut(m[0]);
  }
  item.tags = tags.join(', ');

  // ---- dates
  const dates: string[] = [];
  let guessed = false;
  for (const [word, n] of [['오늘', 0], ['내일', 1], ['모레', 2], ['글피', 3]] as const) {
    const re = new RegExp(`(^|\\s)${word}(?=$|\\s|에|은|는|까지|부터|도)`);
    if (re.test(source)) { dates.push(addDays(base, n)); cut(word); }
  }
  const after = source.match(/(\d{1,2})\s*일\s*(후|뒤)/);
  if (after) { dates.push(addDays(base, Number(after[1]))); cut(after[0]); }
  for (const date of source.match(/\d{4}-\d{2}-\d{2}/g) || []) {
    if (validDate(date)) dates.push(date); else warnings.push('유효하지 않은 날짜입니다.');
    cut(date);
  }
  const withoutIso = source.replace(/\d{4}-\d{2}-\d{2}/g, ' ');
  for (const m of withoutIso.matchAll(/(\d{1,2})\s*월\s*(\d{1,2})\s*일|(?<![\d:])(\d{1,2})\/(\d{1,2})(?![\d/])/g)) {
    const month = Number(m[1] || m[3]), day = Number(m[2] || m[4]);
    let date = `${base.slice(0, 4)}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (validDate(date) && date < addDays(base, -60)) date = `${Number(base.slice(0, 4)) + 1}-${date.slice(5)}`;
    if (validDate(date)) { dates.push(date); guessed = true; } else warnings.push('유효하지 않은 날짜입니다.');
    cut(m[0]);
  }
  const week = source.match(/(다다음\s*주|다음\s*주|이번\s*주|담주)?\s*([월화수목금토일])요일/);
  if (week) {
    const target = WEEKDAYS.indexOf(week[2]);
    const shift = !week[1] ? null : /다다음/.test(week[1]) ? 14 : /다음|담주/.test(week[1]) ? 7 : 0;
    dates.push(shift === null ? nextWeekday(base, target) : addDays(mondayOf(base), shift + (target + 6) % 7));
    guessed = true;
    cut(week[0]);
  } else if (/주말/.test(source)) {
    dates.push(nextWeekday(base, 6)); guessed = true; cut('주말');
  } else if (/다음\s*주|이번\s*주|다다음\s*주|담주/.test(source)) {
    guessed = true; // a week without a day: never invent the day
  }
  const unique = [...new Set(dates)];
  if (unique.length === 1) item.date = unique[0];
  else if (unique.length > 1) warnings.push('날짜 표현이 충돌합니다. 날짜를 골라 주세요.');
  if (guessed) warnings.push(AMBIGUOUS_DATE);

  // ---- times
  let timeChoices: string[] | undefined;
  const range = source.match(new RegExp(`${TIME_TOKEN}\\s*(?:부터|~|-|–)\\s*${TIME_TOKEN}\\s*(?:까지)?`));
  const singles = [...source.replace(/\d{4}-\d{2}-\d{2}/g, ' ').matchAll(new RegExp(TIME_TOKEN, 'g'))];
  const special = source.match(/정오|자정/);
  if (range) {
    const a = readTime(range, 1), b = readTime(range, 6);
    if (!a.half && b.half && b.hour !== 12) a.half = b.half;
    if (!a.valid || !b.valid) warnings.push('시간 범위를 확인해 주세요.');
    else {
      const starts = resolveTime(a);
      const start = starts[0];
      const ends = resolveTime(b).flatMap(e => [e, e + 720, e + 1440]).sort((x, y) => x - y);
      const end = ends.find(e => e >= start + 15) ?? start + 60;
      item.duration = Math.min(1440, Math.max(15, Math.round((end - start) / 15) * 15));
      const fitting = starts.filter(s => s + item.duration <= 1440);
      if (fitting.length === 1) item.time = clock(fitting[0]);
      else if (!fitting.length) warnings.push('시간 범위를 확인해 주세요.');
      else { timeChoices = fitting.map(clock); warnings.push(AMBIGUOUS_HALF); }
    }
    cut(range[0]);
  } else if (singles.length === 1) {
    const t = readTime(singles[0], 1);
    if (!t.valid) warnings.push('시간 범위를 확인해 주세요.');
    else {
      const options = resolveTime(t);
      if (options.length === 1) item.time = clock(options[0]);
      else { timeChoices = options.map(clock); warnings.push(AMBIGUOUS_HALF); }
    }
    cut(singles[0][0]);
  } else if (singles.length > 1) {
    warnings.push('여러 시간 표현은 직접 시작 시각과 길이를 정해 주세요.');
  } else if (special) {
    item.time = special[0] === '정오' ? '12:00' : '00:00';
    cut(special[0]);
  }

  const length = source.match(/(\d+(?:\.\d+)?)\s*시간(?:\s*(\d{1,2})\s*분)?(?!\s*(후|뒤|전))|(?<!시\s*)(?<!\d)(\d{2,3})\s*분\s*(?:동안|간)?/);
  if (length && !range) {
    const total = length[1] ? Number(length[1]) * 60 + Number(length[2] || 0) : Number(length[4]);
    if (total >= 15 && total <= 1440) item.duration = Math.round(total / 15) * 15;
    cut(length[0]);
  }

  if (!item.time && !timeChoices && /아침|저녁|점심|밤|언젠가|오전 중|오후 중/.test(source)) warnings.push('모호한 시간 표현을 확인해 주세요.');
  if ((item.time || timeChoices) && !item.date && !unique.length && !guessed) {
    item.date = base;
    warnings.push('날짜가 없어 오늘로 넣었어요. 날짜를 확인해 주세요.');
  }

  const title = rest
    .replace(/\s+/g, ' ')
    .split(' ')
    .filter(token => token && !/^(에|에는|부터|까지|쯤|동안|중요|급함|오전|오후)$/.test(token))
    .join(' ')
    .trim();
  if (title) item.title = title;
  return {item, warnings, timeChoices};
}

// ---------------------------------------------------------------------------
// Validation and queries
// ---------------------------------------------------------------------------

/** A night split at midnight can have a fragment as short as a minute. */
export const isSleepSlice = (x: Item) => /^daily:\d{4}-\d{2}-\d{2}:(bed|sleep)$/.test(x.id)
  && (x.time === '00:00' || (!!x.time && minutes(x.time) + x.duration === 1440));

export function validate(items: unknown): asserts items is Item[] {
  if (!Array.isArray(items)) throw Error('일정 파일 형식을 확인해 주세요.');
  if (items.length > 10000) throw Error('플롭에 저장할 수 있는 일정은 최대 10,000건이에요.');
  const ids = new Set();
  for (const x of items) {
    if (x?.listOrder !== undefined && (!Number.isSafeInteger(x.listOrder) || x.listOrder < 0)) throw Error('할 일 순서를 확인해 주세요.');
    if (x?.google !== undefined && (!x.google || typeof x.google.id !== 'string' || !x.google.id ||
      typeof x.google.account !== 'string' || !x.google.account || typeof x.google.etag !== 'string'
      || (x.google.readOnly !== undefined && typeof x.google.readOnly !== 'boolean'))) throw Error('Google 일정 정보를 확인해 주세요.');
    if (x?.studyLog !== undefined && (!x.studyLog || typeof x.studyLog !== 'object' || Array.isArray(x.studyLog)
      || Object.entries(x.studyLog).some(([date, n]) => !validDate(date) || typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 1440)))
      throw Error('공부 기록의 날짜와 시간을 확인해 주세요.');
    if ((x?.category !== undefined && typeof x.category !== 'string') || (x?.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(x.color))
      || (x?.monthly !== undefined && typeof x.monthly !== 'boolean') || (x?.routine !== undefined && typeof x.routine !== 'boolean')
      || (x?.continuationOf !== undefined && (typeof x.continuationOf !== 'string' || !x.continuationOf || x.continuationOf === x.id))
      || (x?.seriesId !== undefined && (typeof x.seriesId !== 'string' || !/^[a-f0-9-]{36}$/i.test(x.seriesId)))
      || (x?.sleepWakeDate !== undefined && (typeof x.sleepWakeDate !== 'string' || !validDate(x.sleepWakeDate)))
      || (x?.dueTime !== undefined && (typeof x.dueTime !== 'string' || !/^(?:([01]\d|2[0-3]):[0-5]\d|24:00)$/.test(x.dueTime)))
      || (x?.deadline !== undefined && typeof x.deadline !== 'boolean') || (x?.yearly !== undefined && typeof x.yearly !== 'boolean'))
      throw Error('분류 설정을 확인해 주세요.');
    if (!x || typeof x.id !== 'string' || ids.has(x.id) || typeof x.title !== 'string' || !x.title.trim() || x.title.length > 2000
      || !['task', 'event', 'note'].includes(x.kind) || typeof x.date !== 'string' || (x.date && !validDate(x.date))
      || typeof x.time !== 'string' || (x.time && (!x.date || !/^([01]\d|2[0-3]):[0-5]\d$/.test(x.time)))
      || !Number.isInteger(x.duration) || x.duration < (isSleepSlice(x) || x.google ? 1 : 15) || x.duration > 1440 || typeof x.done !== 'boolean'
      || !['보통', '높음'].includes(x.priority) || ['list', 'tags', 'source', 'updatedAt'].some(k => typeof x[k] !== 'string'))
      throw Error('항목의 제목·날짜·시간을 확인해 주세요.');
    ids.add(x.id);
  }
}

export type TaskFilter = '전체' | '오늘' | '이번 주' | '날짜 없음' | '시간 미정';
export const taskFilters: TaskFilter[] = ['전체', '오늘', '이번 주', '날짜 없음', '시간 미정'];

export function matches(x: Item, filter: string, base = today()) {
  const monday = mondayOf(base);
  return filter === '전체'
    || (filter === '오늘' && x.date === base)
    || (filter === '이번 주' && x.date >= monday && x.date <= addDays(monday, 6))
    || (filter === '날짜 없음' && !x.date)
    || (filter === '시간 미정' && !!x.date && !x.time);
}

/** Keep each stored record on its actual calendar day. Only for new, local items. */
export function splitAtMidnight(item: Item, continuationId: string): Item[] {
  const remaining = item.time ? 1440 - minutes(item.time) : 1440;
  if (!item.date || item.duration <= remaining) return [item];
  if (remaining < 15 || item.duration - remaining < 15) throw Error('자정 앞뒤로 각각 15분 이상이 되도록 시간을 조정해 주세요.');
  return [
    {...item, duration: remaining, deadline: false, dueTime: undefined},
    {...item, id: continuationId, continuationOf: item.id, date: addDays(item.date, 1), time: '00:00', duration: item.duration - remaining, studyLog: undefined},
  ];
}

export function overlaps(item: Item, items: Item[]) {
  return !!item.time && items.some(x => x.id !== item.id && !x.done && x.date === item.date && x.time
    && minutes(item.time) < minutes(x.time) + x.duration && minutes(x.time) < minutes(item.time) + item.duration);
}

export type DragMode = 'move' | 'resize' | 'resize-start';

export function changeTime(item: Item, mode: DragMode, date: string, minute: number): Item {
  const next = {...item, updatedAt: new Date().toISOString()};
  minute = Math.round(minute / 15) * 15;
  if (mode === 'move') {
    if (minute + item.duration > 1440) throw Error('다음 날까지 이어지는 이동은 아직 지원하지 않아요.');
    if (minute < 0 || minute > 1425) throw Error('시작 시간을 확인해 주세요.');
    next.date = date;
    next.time = clock(minute);
  } else {
    if (!item.time || date !== item.date) throw Error('같은 날짜 안에서 조절해 주세요.');
    const start = minutes(item.time), end = start + item.duration;
    if (mode === 'resize-start') {
      if (minute < 0 || minute > end - 15 || minute > 1425) throw Error('시작은 종료보다 빨라야 해요.');
      next.time = clock(minute);
      next.duration = end - minute;
    } else {
      if (minute < start + 15 || minute > 1440) throw Error('종료는 시작보다 늦어야 해요.');
      next.duration = minute - start;
    }
  }
  validate([next]);
  return next;
}

// ---------------------------------------------------------------------------
// Categories and colors
// ---------------------------------------------------------------------------

/** The same stable keys and colors drive the calendar, filters and reports. */
// One lightness and saturation for every category (OKLCH L 0.72, C 0.085); only the hue differs.
export const categories = {
  공부: '#85A6DA',
  취업: '#B197D0',
  프로젝트: '#79B58D',
  회의: '#5EB4C0',
  '개인 약속': '#D38E9A',
  '생활·식사': '#C89B69',
  미분류: '#989FA8',
} as const;
/** Default and swatch colors before they shared one tone, and what they became. */
export const retunedColors: Record<string, string> = {
  '#829BC9': categories.공부, '#AC93C3': categories.취업, '#76AA91': categories.프로젝트, '#6FAAB7': categories.회의,
  '#C68F9D': categories['개인 약속'], '#A89D8C': categories['생활·식사'], '#8E949D': categories.미분류,
  '#D381A0': '#CE8FAC', '#D68671': '#D49280', '#CEAC61': '#B5A465', '#66B1C6': '#6BAED1',
};
/** Earlier default colors; a saved palette still holding one follows the new default. */
export const previousDefaults: Record<string, string[]> = {
  공부: ['#70879D', '#5B7FDB'], 취업: ['#887998', '#9468D2'], 프로젝트: ['#708D7C', '#3E9E78'], '생활·식사': ['#9B876E', '#DC8546', '#D59C66'], 미분류: ['#899098', '#8C939C'],
};
export type CategoryColors = Record<string, string>;
export type CategoryLabels = Record<string, string>;
/** One emoji per category, shown before titles. */
export type CategoryIcons = Record<string, string>;
const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:\uFE0F|\u20E3|\p{Emoji_Modifier}|\u200D(?:\p{Extended_Pictographic}|\p{Regional_Indicator})|\p{Regional_Indicator})*$/u;
/** A drawn line icon: one SVG path in a 24×24 box, nothing but path commands and numbers. */
const DRAWN = /^svg:[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]{4,900}$/;
/** An emoji, a built-in line icon (line:name) or a drawn one (svg:path). */
export const isCategoryIcon = (value: unknown): value is string => typeof value === 'string' && (
  (value.length <= 16 && EMOJI.test(value)) || /^line:[a-z-]{2,20}$/.test(value) || (DRAWN.test(value) && /^svg:\s*[Mm]/.test(value)));
export const isCustomCategory = (key: string) => /^custom:[0-9a-f-]{36}$/.test(key);

/** Older records used 생활 for 생활·식사. */
export const categoryName = (category?: string) => !category ? '미분류' : category === '생활' ? '생활·식사' : category;

/** Keys stay stable through renames. A removed category looks unassigned until undo. */
export function categoryKey(category: string | undefined, palette: CategoryColors) {
  const key = categoryName(category);
  if (!Object.hasOwn(palette, key) && (key === '취업' || key === '회의') && Object.hasOwn(palette, '프로젝트')) return '프로젝트';
  return Object.hasOwn(palette, key) ? key : '미분류';
}

/** Built-in names shown differently from their stored key. */
export const builtinLabels: CategoryLabels = {'생활·식사': '생활'};

export function categoryLabel(key: string, labels: CategoryLabels = {}) {
  if (['취업','회의'].includes(key) && labels.프로젝트 === '일·프로젝트' && !labels[key]) return labels.프로젝트;
  return Object.hasOwn(labels, key) ? labels[key] : isCustomCategory(key) ? labels.미분류 ?? '미분류' : builtinLabels[key] ?? key;
}

export const compactCategory = (label: string) => label.normalize('NFC').replace(/\s/g, '').toLowerCase();

export function categoryFromWord(word: string, labels: CategoryLabels = {}) {
  const wanted = compactCategory(word);
  const custom = Object.keys(labels).find(key => compactCategory(labels[key]) === wanted);
  if (custom) return custom;
  const name = categoryName(word);
  if (Object.hasOwn(categories, name)) return name;
  if (wanted === '개인약속' || wanted === '약속') return '개인 약속';
  if (wanted === '미팅') return '회의';
  if (word === '식사') return '생활·식사';
  return undefined;
}

export function colorOf(item: Item, palette: CategoryColors = categories) {
  if (isBirthday(item) && !item.color) return BIRTHDAY_PINK;
  const name = categoryKey(item.category, palette);
  return item.color || palette[name] || (categories as CategoryColors)[name] || categories.미분류;
}

function mix(hex: string, target: number[], amount: number) {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return '#' + rgb.map((v, i) => Math.round(v + (target[i] - v) * amount).toString(16).padStart(2, '0')).join('');
}

/** On the dark glass: a deep tinted background, light tinted text and the color as border. */
export function toneDark(hex: string) {
  // Every category gets the same recipe, so no category reads louder or duller than another.
  return {bg: mix(hex, [30, 32, 38], 0.58), text: mix(hex, [255, 255, 255], 0.68), border: hex};
}

/** A soft background, readable dark text and a border for one category color. */
export function tone(hex: string) {
  return {bg: mix(hex, [255, 255, 255], 0.8), text: mix(hex, [28, 30, 34], 0.58), border: hex};
}

// ---------------------------------------------------------------------------
// Calendar ranges
// ---------------------------------------------------------------------------

export function monthShift(month: string, delta: number) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}

export function monthDates(month: string) {
  const first = month + '-01';
  const offset = weekday(first);
  return Array.from({length: 42}, (_, i) => addDays(first, i - offset));
}

export function inMonthView(x: Item) {
  if (x.monthly !== undefined) return x.monthly;
  if (x.kind === 'note') return false;
  if (x.priority === '높음' || isDue(x)) return true;
  const title = x.title.replace(/\s+/g, '');
  // Do not hide an appointment just because its title mentions a meal or sleep.
  if (/면접|발표|세미나|출시|배포|마감|제출|시험|약속|예약|생일|기념일|여행|항공|진료|검진|결혼식|공연|행사|워크숍|커피챗|회식|컨퍼런스|이사날/.test(title)) return true;
  if (x.routine || /^(매일|일상|루틴)/.test(title)) return false;
  if (x.category === '개인 약속' || x.category === '회의') return true;
  if (/^(?:아침|점심|저녁|야식|조식|중식|석식|식사|밥|잠|취침|기상|수면|낮잠|샤워|양치|출근|퇴근|등교|하교|산책|스트레칭|물마시기|약먹기|운동)(?:밥|식사|시간|먹기|하기|자기|준비|루틴|및휴식|후휴식)*$/.test(title)) return false;
  return x.kind === 'event' || /회의|미팅|스터디|수업|강의|모임|인터뷰|상담|휴가|출장|병원|치과|발행|지원서접수/.test(title)
    || (!!x.time && x.duration >= 90 && ['공부', '프로젝트', '취업'].includes(x.category ?? ''));
}

export type CalendarMode = 'day' | '5day' | 'week' | 'month' | 'agenda' | 'year';

export const modeLabels: Record<CalendarMode, string> = {
  day: '하루', '5day': '5일', week: '주간', month: '월간', agenda: '아젠다', year: '연간',
};

/** Every date of one year, January 1st first. */
export function yearDates(year: string) {
  const first = `${year}-01-01`;
  const length = validDate(`${year}-02-29`) ? 366 : 365;
  return Array.from({length}, (_, i) => addDays(first, i));
}

/** Dates shown by a mode around an anchor date. */
export function visibleDates(mode: CalendarMode, anchor: string): string[] {
  if (mode === 'day') return [anchor];
  if (mode === '5day') return Array.from({length: 5}, (_, i) => addDays(anchor, i));
  if (mode === 'week') return Array.from({length: 7}, (_, i) => addDays(mondayOf(anchor), i));
  if (mode === 'agenda') return Array.from({length: 7}, (_, i) => addDays(anchor, i));
  if (mode === 'year') return yearDates(anchor.slice(0, 4));
  return monthDates(anchor.slice(0, 7));
}

export function shiftAnchor(mode: CalendarMode, anchor: string, direction: number) {
  if (mode === 'month') return monthShift(anchor.slice(0, 7), direction) + '-01';
  if (mode === 'year') {
    const next = `${Number(anchor.slice(0, 4)) + direction}${anchor.slice(4)}`;
    return validDate(next) ? next : next.slice(0, 8) + '28';
  }
  const step = {day: 1, '5day': 5, week: 7, agenda: 7}[mode];
  return addDays(anchor, step * direction);
}

/** Whole days from `from` to `to`. */
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / 86400000);

const relative = (n: number, unit: string, zero: string) => n === 0 ? zero : `${Math.abs(n)}${unit} ${n > 0 ? '뒤' : '전'}`;

/**
 * The swipe hint, counted from today: where the view would land, not how far the
 * fingers went. In the timetable it names the day the swipe brings into view, so
 * swiping back from 월–수 when today is 수 reads "3일 전".
 * `target` is days (timetable) or pages (월간, 연간) from the anchor.
 */
export function swipeLabel(mode: CalendarMode, anchor: string, target: number, direction: number, fullWeek: boolean, columns: number, now = today()) {
  if (mode === 'month') {
    const [y, m] = monthShift(anchor.slice(0, 7), target).split('-').map(Number);
    const [ty, tm] = now.split('-').map(Number);
    return relative((y - ty) * 12 + m - tm, '달', '이번 달');
  }
  if (mode === 'year') return relative(Number(anchor.slice(0, 4)) + target - Number(now.slice(0, 4)), '년', '올해');
  const start = addDays(anchor, target);
  if (fullWeek) return relative(Math.round(daysBetween(mondayOf(now), mondayOf(start)) / 7), '주', '이번 주');
  const shown = direction < 0 ? start : addDays(start, columns - 1);
  return relative(daysBetween(now, shown), '일', '오늘');
}

export function rangeTitle(mode: CalendarMode, anchor: string) {
  if (mode === 'month') return `${anchor.slice(0, 4)}년 ${Number(anchor.slice(5, 7))}월`;
  if (mode === 'year') return `${anchor.slice(0, 4)}년`;
  return datesTitle(visibleDates(mode, anchor));
}

/** 12월 9일 – 13일 style title for any run of dates. */
export function datesTitle(dates: string[]) {
  const first = dates[0], last = dates[dates.length - 1];
  if (first === last) return longDate(first);
  const tail = first.slice(0, 7) === last.slice(0, 7) ? `${Number(last.slice(8))}일` : shortDate(last);
  const year = first.slice(0, 4) !== last.slice(0, 4) ? `${first.slice(0, 4)}년 ` : '';
  return `${year}${shortDate(first)} – ${tail}`;
}

// ---------------------------------------------------------------------------
// Completion rate
// ---------------------------------------------------------------------------

/** Dated tasks are what a day is graded on; events and notes are not. */
export const counts = (x: Item) => x.kind === 'task' && !!x.date;

export type Progress = {total: number; done: number; rate: number};
const progress = (total: number, done: number): Progress => ({total, done, rate: total ? Math.round(done / total * 100) : 0});

/** Tasks and completed tasks per date, built once for a whole view. */
export function progressByDate(items: Item[]) {
  const map = new Map<string, {total: number; done: number}>();
  for (const x of items) {
    if (!counts(x)) continue;
    const row = map.get(x.date) ?? {total: 0, done: 0};
    row.total += 1;
    if (x.done) row.done += 1;
    map.set(x.date, row);
  }
  return (date: string): Progress => {
    const row = map.get(date);
    return progress(row?.total ?? 0, row?.done ?? 0);
  };
}

export function rangeProgress(items: Item[], dates: string[]): Progress {
  const set = new Set(dates);
  const list = items.filter(x => counts(x) && set.has(x.date));
  return progress(list.length, list.filter(x => x.done).length);
}

/** 0 = nothing planned, 1 = planned but nothing done, 2–5 = higher completion. */
export function progressLevel(p: Progress) {
  if (!p.total) return 0;
  if (!p.done) return 1;
  if (p.rate < 34) return 2;
  if (p.rate < 67) return 3;
  if (p.rate < 100) return 4;
  return 5;
}

/** The longest run of days, up to `until`, on which every planned task was done. */
export function streaks(dates: string[], at: (date: string) => Progress, until = today()) {
  let current = 0, best = 0;
  for (const date of dates) {
    if (date > until) break;
    const p = at(date);
    if (!p.total) continue; // a day without plans neither breaks nor extends a run
    if (date === until && p.done < p.total) continue; // today is still open
    current = p.done === p.total ? current + 1 : 0;
    best = Math.max(best, current);
  }
  return {current, best};
}

/** Side-by-side columns for overlapping timed items in one day. */
export function layoutDay(items: Item[]) {
  const sorted = [...items].sort((a, b) => a.time.localeCompare(b.time) || b.duration - a.duration);
  const result = new Map<string, {column: number; columns: number}>();
  let cluster: Item[] = [], clusterEnd = -1, columnsEnd: number[] = [];
  const flush = () => {
    for (const x of cluster) result.get(x.id)!.columns = columnsEnd.length;
    cluster = [];
    columnsEnd = [];
  };
  for (const x of sorted) {
    const start = minutes(x.time), end = start + x.duration;
    if (start >= clusterEnd) { flush(); clusterEnd = end; } else clusterEnd = Math.max(clusterEnd, end);
    let column = columnsEnd.findIndex(e => e <= start);
    if (column < 0) { column = columnsEnd.length; columnsEnd.push(end); } else columnsEnd[column] = end;
    cluster.push(x);
    result.set(x.id, {column, columns: 1});
  }
  flush();
  return result;
}
