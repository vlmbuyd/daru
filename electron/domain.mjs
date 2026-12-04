// src/domain.ts
var TIME_ZONE = "Asia/Seoul";
var today = (now = /* @__PURE__ */ new Date()) => new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
function nowMinutes(now = /* @__PURE__ */ new Date()) {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now).split(":").map(Number);
  return h * 60 + m;
}
var addDays = (date, n) => new Date(Date.parse(date + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
var weekday = (date) => (/* @__PURE__ */ new Date(date + "T12:00:00Z")).getUTCDay();
var mondayOf = (date) => addDays(date, -((weekday(date) + 6) % 7));
function validDate(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
}
function blank(date = "", time = "") {
  return {
    id: crypto.randomUUID(),
    title: "",
    kind: time ? "event" : "task",
    date,
    time,
    duration: 60,
    list: "\uBC1B\uC740\uD568",
    tags: "",
    priority: "\uBCF4\uD1B5",
    done: false,
    source: "\uC9C1\uC811 \uC785\uB825",
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
var minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
var clock = (value) => `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
var endTime = (item) => clock(Math.min(1440, minutes(item.time) + item.duration));
var WEEKDAYS = "\uC77C\uC6D4\uD654\uC218\uBAA9\uAE08\uD1A0";
var weekdayName = (date) => WEEKDAYS[weekday(date)];
var shortDate = (date) => `${Number(date.slice(5, 7))}\uC6D4 ${Number(date.slice(8))}\uC77C`;
var longDate = (date) => `${shortDate(date)} (${weekdayName(date)})`;
function koreanTime(time) {
  const m = minutes(time), h = Math.floor(m / 60);
  if (m >= 1440) return "\uC790\uC815";
  return `${h < 12 ? "\uC624\uC804" : "\uC624\uD6C4"} ${h % 12 || 12}:${String(m % 60).padStart(2, "0")}`;
}
function timeRange(start, end) {
  const a = koreanTime(start), b = koreanTime(end);
  return a.slice(0, 2) === b.slice(0, 2) ? `${a}\u2013${b.slice(3)}` : `${a}\u2013${b}`;
}
var AMBIGUOUS_DATE = "\uC0C1\uB300 \uB0A0\uC9DC\xB7\uC694\uC77C\xB7\uC5F0\uB3C4 \uC5C6\uB294 \uB0A0\uC9DC\uB294 \uC9C1\uC811 \uD655\uC778\uD574 \uC8FC\uC138\uC694.";
var AMBIGUOUS_HALF = "\uC624\uC804\xB7\uC624\uD6C4\uAC00 \uBAA8\uD638\uD569\uB2C8\uB2E4. \uC2DC\uAC04\uC744 \uACE8\uB77C \uC8FC\uC138\uC694.";
var TIME_TOKEN = String.raw`(?:(오전|오후|아침|새벽|저녁|밤|낮)\s*)?(\d{1,2})(?::(\d{2})|시(?!간)(?:\s*(\d{1,2})분|\s*(반))?)`;
function readTime(match, offset) {
  const word = match[offset];
  const hour = Number(match[offset + 1]);
  const minute = match[offset + 4] ? 30 : Number(match[offset + 2] || match[offset + 3] || 0);
  const half = !word ? void 0 : /오전|아침|새벽/.test(word) ? "\uC624\uC804" : "\uC624\uD6C4";
  const colon = match[offset + 2] !== void 0;
  const explicit = word === "\uC624\uC804" || word === "\uC624\uD6C4";
  const valid = hour <= 23 && minute <= 59 && (!explicit || hour >= 1 && hour <= 12);
  return { hour, minute, half, colon, valid };
}
function resolveTime(t) {
  if (t.half && t.hour <= 12) return [(t.hour % 12 + (t.half === "\uC624\uD6C4" ? 12 : 0)) * 60 + t.minute];
  if (t.half || t.colon || t.hour === 0 || t.hour > 12) return [t.hour * 60 + t.minute];
  return [t.hour % 12 * 60 + t.minute, (t.hour % 12 + 12) * 60 + t.minute];
}
function nextWeekday(base, target) {
  return addDays(base, (target - weekday(base) + 7) % 7);
}
function parse(line, base = today()) {
  const source = line.trim();
  const item = blank();
  item.source = line;
  item.title = source;
  const warnings = [];
  let rest = " " + source + " ";
  const cut = (text) => {
    rest = rest.replace(text, " ");
  };
  const note = source.match(/^(메모|아이디어)\s*[:：]\s*/);
  if (note) {
    item.kind = "note";
    item.title = source.slice(note[0].length).trim() || source;
    return { item, warnings };
  }
  item.kind = /회의|약속|미팅|면접|진료|예약|수업|강의/.test(source) ? "event" : "task";
  item.routine = /매일|매주|루틴|반복/.test(source);
  item.deadline = /마감/.test(source);
  if (/중요|급함/.test(source) || /!\s*$/.test(source)) item.priority = "\uB192\uC74C";
  rest = rest.replace(/!+\s*$/, " ");
  const tags = [];
  for (const m of source.matchAll(/#([^\s#]+)/g)) {
    const category = categoryFromWord(m[1]);
    if (category && !item.category) item.category = category;
    else tags.push(m[1]);
    cut(m[0]);
  }
  item.tags = tags.join(", ");
  const dates = [];
  let guessed = false;
  for (const [word, n] of [["\uC624\uB298", 0], ["\uB0B4\uC77C", 1], ["\uBAA8\uB808", 2], ["\uAE00\uD53C", 3]]) {
    const re = new RegExp(`(^|\\s)${word}(?=$|\\s|\uC5D0|\uC740|\uB294|\uAE4C\uC9C0|\uBD80\uD130|\uB3C4)`);
    if (re.test(source)) {
      dates.push(addDays(base, n));
      cut(word);
    }
  }
  const after = source.match(/(\d{1,2})\s*일\s*(후|뒤)/);
  if (after) {
    dates.push(addDays(base, Number(after[1])));
    cut(after[0]);
  }
  for (const date of source.match(/\d{4}-\d{2}-\d{2}/g) || []) {
    if (validDate(date)) dates.push(date);
    else warnings.push("\uC720\uD6A8\uD558\uC9C0 \uC54A\uC740 \uB0A0\uC9DC\uC785\uB2C8\uB2E4.");
    cut(date);
  }
  const withoutIso = source.replace(/\d{4}-\d{2}-\d{2}/g, " ");
  for (const m of withoutIso.matchAll(/(\d{1,2})\s*월\s*(\d{1,2})\s*일|(?<![\d:])(\d{1,2})\/(\d{1,2})(?![\d/])/g)) {
    const month = Number(m[1] || m[3]), day = Number(m[2] || m[4]);
    let date = `${base.slice(0, 4)}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (validDate(date) && date < addDays(base, -60)) date = `${Number(base.slice(0, 4)) + 1}-${date.slice(5)}`;
    if (validDate(date)) {
      dates.push(date);
      guessed = true;
    } else warnings.push("\uC720\uD6A8\uD558\uC9C0 \uC54A\uC740 \uB0A0\uC9DC\uC785\uB2C8\uB2E4.");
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
    dates.push(nextWeekday(base, 6));
    guessed = true;
    cut("\uC8FC\uB9D0");
  } else if (/다음\s*주|이번\s*주|다다음\s*주|담주/.test(source)) {
    guessed = true;
  }
  const unique = [...new Set(dates)];
  if (unique.length === 1) item.date = unique[0];
  else if (unique.length > 1) warnings.push("\uB0A0\uC9DC \uD45C\uD604\uC774 \uCDA9\uB3CC\uD569\uB2C8\uB2E4. \uB0A0\uC9DC\uB97C \uACE8\uB77C \uC8FC\uC138\uC694.");
  if (guessed) warnings.push(AMBIGUOUS_DATE);
  let timeChoices;
  const range = source.match(new RegExp(`${TIME_TOKEN}\\s*(?:\uBD80\uD130|~|-|\u2013)\\s*${TIME_TOKEN}\\s*(?:\uAE4C\uC9C0)?`));
  const singles = [...source.replace(/\d{4}-\d{2}-\d{2}/g, " ").matchAll(new RegExp(TIME_TOKEN, "g"))];
  const special = source.match(/정오|자정/);
  if (range) {
    const a = readTime(range, 1), b = readTime(range, 6);
    if (!a.half && b.half && b.hour !== 12) a.half = b.half;
    if (!a.valid || !b.valid) warnings.push("\uC2DC\uAC04 \uBC94\uC704\uB97C \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
    else {
      const starts = resolveTime(a);
      const start = starts[0];
      const ends = resolveTime(b).flatMap((e) => [e, e + 720, e + 1440]).sort((x, y) => x - y);
      const end = ends.find((e) => e >= start + 15) ?? start + 60;
      item.duration = Math.min(1440, Math.max(15, Math.round((end - start) / 15) * 15));
      const fitting = starts.filter((s) => s + item.duration <= 1440);
      if (fitting.length === 1) item.time = clock(fitting[0]);
      else if (!fitting.length) warnings.push("\uC2DC\uAC04 \uBC94\uC704\uB97C \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
      else {
        timeChoices = fitting.map(clock);
        warnings.push(AMBIGUOUS_HALF);
      }
    }
    cut(range[0]);
  } else if (singles.length === 1) {
    const t = readTime(singles[0], 1);
    if (!t.valid) warnings.push("\uC2DC\uAC04 \uBC94\uC704\uB97C \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
    else {
      const options = resolveTime(t);
      if (options.length === 1) item.time = clock(options[0]);
      else {
        timeChoices = options.map(clock);
        warnings.push(AMBIGUOUS_HALF);
      }
    }
    cut(singles[0][0]);
  } else if (singles.length > 1) {
    warnings.push("\uC5EC\uB7EC \uC2DC\uAC04 \uD45C\uD604\uC740 \uC9C1\uC811 \uC2DC\uC791 \uC2DC\uAC01\uACFC \uAE38\uC774\uB97C \uC815\uD574 \uC8FC\uC138\uC694.");
  } else if (special) {
    item.time = special[0] === "\uC815\uC624" ? "12:00" : "00:00";
    cut(special[0]);
  }
  const length = source.match(/(\d+(?:\.\d+)?)\s*시간(?:\s*(\d{1,2})\s*분)?(?!\s*(후|뒤|전))|(?<!시\s*)(?<!\d)(\d{2,3})\s*분\s*(?:동안|간)?/);
  if (length && !range) {
    const total = length[1] ? Number(length[1]) * 60 + Number(length[2] || 0) : Number(length[4]);
    if (total >= 15 && total <= 1440) item.duration = Math.round(total / 15) * 15;
    cut(length[0]);
  }
  if (!item.time && !timeChoices && /아침|저녁|점심|밤|언젠가|오전 중|오후 중/.test(source)) warnings.push("\uBAA8\uD638\uD55C \uC2DC\uAC04 \uD45C\uD604\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
  if ((item.time || timeChoices) && !item.date && !unique.length && !guessed) {
    item.date = base;
    warnings.push("\uB0A0\uC9DC\uAC00 \uC5C6\uC5B4 \uC624\uB298\uB85C \uB123\uC5C8\uC5B4\uC694. \uB0A0\uC9DC\uB97C \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
  }
  const title = rest.replace(/\s+/g, " ").split(" ").filter((token) => token && !/^(에|에는|부터|까지|쯤|동안|중요|급함|오전|오후)$/.test(token)).join(" ").trim();
  if (title) item.title = title;
  return { item, warnings, timeChoices };
}
function validate(items) {
  if (!Array.isArray(items) || items.length > 1e4) throw Error("\uC798\uBABB\uB41C \uB370\uC774\uD130");
  const ids = /* @__PURE__ */ new Set();
  for (const x of items) {
    if (x?.studyLog !== void 0 && (!x.studyLog || typeof x.studyLog !== "object" || Array.isArray(x.studyLog) || Object.entries(x.studyLog).some(([date, n]) => !validDate(date) || typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 1440)))
      throw Error("\uACF5\uBD80 \uAE30\uB85D\uC758 \uB0A0\uC9DC\uC640 \uC2DC\uAC04\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
    if (x?.category !== void 0 && typeof x.category !== "string" || x?.color !== void 0 && !/^#[0-9a-fA-F]{6}$/.test(x.color) || x?.monthly !== void 0 && typeof x.monthly !== "boolean" || x?.routine !== void 0 && typeof x.routine !== "boolean" || x?.deadline !== void 0 && typeof x.deadline !== "boolean")
      throw Error("\uBD84\uB958 \uC124\uC815\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
    if (!x || typeof x.id !== "string" || ids.has(x.id) || typeof x.title !== "string" || !x.title.trim() || x.title.length > 2e3 || !["task", "event", "note"].includes(x.kind) || typeof x.date !== "string" || x.date && !validDate(x.date) || typeof x.time !== "string" || x.time && (!x.date || !/^([01]\d|2[0-3]):[0-5]\d$/.test(x.time)) || !Number.isInteger(x.duration) || x.duration < 15 || x.duration > 1440 || typeof x.done !== "boolean" || !["\uBCF4\uD1B5", "\uB192\uC74C"].includes(x.priority) || ["list", "tags", "source", "updatedAt"].some((k) => typeof x[k] !== "string"))
      throw Error("\uD56D\uBAA9\uC758 \uC81C\uBAA9\xB7\uB0A0\uC9DC\xB7\uC2DC\uAC04\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
    ids.add(x.id);
  }
}
var taskFilters = ["\uC804\uCCB4", "\uC624\uB298", "\uC774\uBC88 \uC8FC", "\uB0A0\uC9DC \uC5C6\uC74C", "\uC2DC\uAC04 \uBBF8\uC815"];
function matches(x, filter, base = today()) {
  const monday = mondayOf(base);
  return filter === "\uC804\uCCB4" || filter === "\uC624\uB298" && x.date === base || filter === "\uC774\uBC88 \uC8FC" && x.date >= monday && x.date <= addDays(monday, 6) || filter === "\uB0A0\uC9DC \uC5C6\uC74C" && !x.date || filter === "\uC2DC\uAC04 \uBBF8\uC815" && !!x.date && !x.time;
}
function overlaps(item, items) {
  return !!item.time && items.some((x) => x.id !== item.id && !x.done && x.date === item.date && x.time && minutes(item.time) < minutes(x.time) + x.duration && minutes(x.time) < minutes(item.time) + item.duration);
}
function changeTime(item, mode, date, minute) {
  const next = { ...item, updatedAt: (/* @__PURE__ */ new Date()).toISOString() };
  minute = Math.round(minute / 15) * 15;
  if (mode === "move") {
    if (minute + item.duration > 1440) throw Error("\uB2E4\uC74C \uB0A0\uAE4C\uC9C0 \uC774\uC5B4\uC9C0\uB294 \uC774\uB3D9\uC740 \uC544\uC9C1 \uC9C0\uC6D0\uD558\uC9C0 \uC54A\uC544\uC694.");
    if (minute < 0 || minute > 1425) throw Error("\uC2DC\uC791 \uC2DC\uAC04\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
    next.date = date;
    next.time = clock(minute);
  } else {
    if (!item.time || date !== item.date) throw Error("\uAC19\uC740 \uB0A0\uC9DC \uC548\uC5D0\uC11C \uC870\uC808\uD574 \uC8FC\uC138\uC694.");
    const start = minutes(item.time), end = start + item.duration;
    if (mode === "resize-start") {
      if (minute < 0 || minute > end - 15 || minute > 1425) throw Error("\uC2DC\uC791\uC740 \uC885\uB8CC\uBCF4\uB2E4 \uBE68\uB77C\uC57C \uD574\uC694.");
      next.time = clock(minute);
      next.duration = end - minute;
    } else {
      if (minute < start + 15 || minute > 1440) throw Error("\uC885\uB8CC\uB294 \uC2DC\uC791\uBCF4\uB2E4 \uB2A6\uC5B4\uC57C \uD574\uC694.");
      next.duration = minute - start;
    }
  }
  validate([next]);
  return next;
}
var categories = {
  \uACF5\uBD80: "#70879D",
  \uCDE8\uC5C5: "#887998",
  \uD504\uB85C\uC81D\uD2B8: "#708D7C",
  "\uC0DD\uD65C\xB7\uC2DD\uC0AC": "#9B876E",
  \uBBF8\uBD84\uB958: "#899098"
};
var categoryName = (category) => !category ? "\uBBF8\uBD84\uB958" : category === "\uC0DD\uD65C" ? "\uC0DD\uD65C\xB7\uC2DD\uC0AC" : category;
function categoryFromWord(word) {
  const name = categoryName(word);
  if (name in categories) return name;
  if (word === "\uC2DD\uC0AC") return "\uC0DD\uD65C\xB7\uC2DD\uC0AC";
  return void 0;
}
function colorOf(item, palette = categories) {
  const name = categoryName(item.category);
  return item.color || palette[name] || categories[name] || categories.\uBBF8\uBD84\uB958;
}
function mix(hex, target, amount) {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return "#" + rgb.map((v, i) => Math.round(v + (target[i] - v) * amount).toString(16).padStart(2, "0")).join("");
}
function tone(hex) {
  return { bg: mix(hex, [255, 255, 255], 0.8), text: mix(hex, [28, 30, 34], 0.58), border: hex };
}
function monthShift(month, delta) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}
function monthDates(month) {
  const first = month + "-01";
  const offset = weekday(first);
  return Array.from({ length: 42 }, (_, i) => addDays(first, i - offset));
}
function inMonthView(x) {
  return x.monthly ?? (!x.routine && (x.kind === "event" || x.priority === "\uB192\uC74C" || !!x.deadline));
}
var modeLabels = {
  day: "\uC77C\uAC04",
  "5day": "5\uC77C",
  week: "\uC8FC\uAC04",
  month: "\uC6D4\uAC04",
  agenda: "\uC544\uC820\uB2E4"
};
function visibleDates(mode, anchor) {
  if (mode === "day") return [anchor];
  if (mode === "5day") return Array.from({ length: 5 }, (_, i) => addDays(anchor, i));
  if (mode === "week") return Array.from({ length: 7 }, (_, i) => addDays(mondayOf(anchor), i));
  if (mode === "agenda") return Array.from({ length: 7 }, (_, i) => addDays(anchor, i));
  return monthDates(anchor.slice(0, 7));
}
function shiftAnchor(mode, anchor, direction) {
  if (mode === "month") return monthShift(anchor.slice(0, 7), direction) + "-01";
  const step = { day: 1, "5day": 5, week: 7, agenda: 7 }[mode];
  return addDays(anchor, step * direction);
}
function rangeTitle(mode, anchor) {
  if (mode === "month") return `${anchor.slice(0, 4)}\uB144 ${Number(anchor.slice(5, 7))}\uC6D4`;
  const dates = visibleDates(mode, anchor);
  const first = dates[0], last = dates[dates.length - 1];
  if (first === last) return longDate(first);
  const tail = first.slice(0, 7) === last.slice(0, 7) ? `${Number(last.slice(8))}\uC77C` : shortDate(last);
  const year = first.slice(0, 4) !== last.slice(0, 4) ? `${first.slice(0, 4)}\uB144 ` : "";
  return `${year}${shortDate(first)} \u2013 ${tail}`;
}
function layoutDay(items) {
  const sorted = [...items].sort((a, b) => a.time.localeCompare(b.time) || b.duration - a.duration);
  const result = /* @__PURE__ */ new Map();
  let cluster = [], clusterEnd = -1, columnsEnd = [];
  const flush = () => {
    for (const x of cluster) result.get(x.id).columns = columnsEnd.length;
    cluster = [];
    columnsEnd = [];
  };
  for (const x of sorted) {
    const start = minutes(x.time), end = start + x.duration;
    if (start >= clusterEnd) {
      flush();
      clusterEnd = end;
    } else clusterEnd = Math.max(clusterEnd, end);
    let column = columnsEnd.findIndex((e) => e <= start);
    if (column < 0) {
      column = columnsEnd.length;
      columnsEnd.push(end);
    } else columnsEnd[column] = end;
    cluster.push(x);
    result.set(x.id, { column, columns: 1 });
  }
  flush();
  return result;
}
export {
  AMBIGUOUS_DATE,
  AMBIGUOUS_HALF,
  TIME_ZONE,
  addDays,
  blank,
  categories,
  categoryFromWord,
  categoryName,
  changeTime,
  clock,
  colorOf,
  endTime,
  inMonthView,
  koreanTime,
  layoutDay,
  longDate,
  matches,
  minutes,
  modeLabels,
  mondayOf,
  monthDates,
  monthShift,
  nowMinutes,
  overlaps,
  parse,
  rangeTitle,
  shiftAnchor,
  shortDate,
  taskFilters,
  timeRange,
  today,
  tone,
  validDate,
  validate,
  visibleDates,
  weekday,
  weekdayName
};
