const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash, randomUUID} = require('node:crypto');
const {toItems, validDate} = require('./googleCalendar.cjs');

const DAY = 86400000;
const ACCOUNT = 'mac-calendar';
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const errors = {
  permission: '시스템 설정 → 개인정보 보호 및 보안 → 캘린더에서 플롭에 전체 접근을 허용해 주세요.',
  unavailable: '설치한 플롭 Mac 앱에서 캘린더를 연결해 주세요.',
  missing: '선택한 캘린더를 찾을 수 없어요. Mac에서 계정을 확인하고 캘린더를 다시 골라 주세요.',
  timeout: '캘린더 접근 요청 시간이 지났어요. 다시 시도해 주세요.',
  limit: '일정이 너무 많아요. 조회 기간을 줄여 주세요.',
  range: '불러올 기간을 366일 이내로 선택해 주세요.',
  read: 'Mac 캘린더를 읽지 못했어요. 캘린더 앱에서 계정과 동기화 상태를 확인해 주세요.',
};

function loadModule(app) {
  if (process.platform !== 'darwin') return;
  try {
    const dir = app.isPackaged ? process.resourcesPath : path.join(__dirname, '../native/build');
    return require(path.join(dir, 'daru-calendar.node'));
  } catch { /* Direct sign-in still works on unsupported builds. */ }
}

function validSelection(ids) {
  return Array.isArray(ids) && ids.length > 0 && ids.length <= 256 && new Set(ids).size === ids.length &&
    ids.every(id => typeof id === 'string' && /^[0-9a-f]{64}$/.test(id));
}

// Keep only opaque calendar identifiers between sessions. EventKit access is never
// requested on launch, while checking status or when forgetting the selection.
function createCalendarService({app, direct, native = loadModule(app)}) {
  const file = path.join(app.getPath('userData'), 'mac-calendars.json');
  let selection = [], pending = false;
  const ready = fs.readFile(file, 'utf8').then(raw => {
    const ids = JSON.parse(raw);
    if (validSelection(ids)) selection = ids;
  }).catch(() => { /* A missing or corrupt selection grants no access. */ });
  const available = !!native?.available;

  async function status() {
    await ready;
    const current = await direct.status();
    if (selection.length) return {
      method: 'mac', connected: true, account: ACCOUNT, writable: false, pending,
      configured: current.configured, macAvailable: available, macSelection: [...selection],
    };
    return {...current, method: 'google', macAvailable: available, pending: pending || current.pending};
  }

  async function run(action) {
    await ready;
    if (pending) throw Error('캘린더에서 처리 중인 요청이 있어요. 잠시 후 다시 시도해 주세요.');
    pending = true;
    try { return await action(); }
    finally { pending = false; }
  }

  async function read(args) {
    if (!available) throw Error(errors.unavailable);
    let result;
    try { result = JSON.parse(await native.run(JSON.stringify(args))); }
    catch { throw Error(errors.read); }
    if (result?.error) throw Error(errors[result.error] || errors.read);
    return result;
  }

  async function calendars(request) {
    if ((await direct.status()).connected) throw Error('먼저 Google 직접 연결을 해제해 주세요.');
    const result = await read({op: 'calendars', request});
    if (!Array.isArray(result?.calendars)) throw Error(errors.read);
    return new Map(result.calendars.filter(c => c?.id && typeof c.id === 'string').map(c => [hash(c.id), c]));
  }

  const choices = () => run(async () => {
    const options = await calendars(true);
    return [...options].map(([id, c]) => ({id, title: c.title || '이름 없는 캘린더', source: c.source || 'Mac 계정'}))
      .sort((a, b) => a.source.localeCompare(b.source, 'ko') || a.title.localeCompare(b.title, 'ko'));
  });

  async function select(ids) {
    await run(async () => {
      if (!validSelection(ids)) throw Error('캘린더를 1개 이상 256개 이하로 선택해 주세요.');
      const options = await calendars(false);
      if (ids.some(id => !options.has(id))) throw Error(errors.missing);
      const temp = file + '.' + randomUUID();
      try {
        await fs.mkdir(path.dirname(file), {recursive: true});
        await fs.writeFile(temp, JSON.stringify(ids), {mode: 0o600});
        await fs.rename(temp, file);
        selection = [...ids];
      } finally { await fs.rm(temp, {force: true}); }
    });
    return status();
  }

  const list = (from, to) => run(async () => {
    if (!selection.length) return direct.list(from, to);
    if (!validDate(from) || !validDate(to) || from > to || Date.parse(to) - Date.parse(from) >= 366 * DAY)
      throw Error(errors.range);
    const options = await calendars(false);
    const ids = selection.map(id => options.get(id)?.id);
    if (ids.some(id => !id)) throw Error(errors.missing);
    // One day of padding covers floating all-day dates outside Korea. Conversion
    // below clips the result to the exact requested Seoul days.
    const start = Date.parse(from + 'T00:00:00+09:00'), end = Date.parse(to + 'T00:00:00+09:00') + DAY;
    const {events} = await read({op: 'events', ids, from: start - DAY, to: end + DAY});
    if (!Array.isArray(events)) throw Error(errors.read);
    const items = new Map();
    for (const event of events) {
      if (!event?.id || !ids.includes(event.calendar)) continue;
      const id = hash([event.calendar, event.id, event.instance]);
      const etag = hash([event.summary, event.start, event.end]);
      for (const item of toItems({...event, id, etag, locked: true}, ACCOUNT, from, to)) {
        items.set(item.id, {...item, source: 'Mac 캘린더', list: 'Mac 캘린더'});
        if (items.size > 10000) throw Error(errors.limit);
      }
    }
    return [...items.values()];
  });

  async function connect(options) {
    await run(async () => {
      if (selection.length) throw Error('먼저 Mac 캘린더 연결을 해제해 주세요.');
      await direct.connect(options);
    });
    return status();
  }

  async function disconnect() {
    const remoteRevoked = await run(async () => {
      if (!selection.length) return (await direct.disconnect()).remoteRevoked;
      await fs.rm(file, {force: true});
      selection = [];
    });
    return {...await status(), remoteRevoked};
  }

  const send = item => run(() => {
    if (selection.length) throw Error('Mac 캘린더에서는 일정을 가져올 수만 있어요.');
    return direct.send(item);
  });

  return {status, choices, select, connect, disconnect, list, send};
}

module.exports = {createCalendarService};
