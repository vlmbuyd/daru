const {createHash, randomBytes, randomUUID} = require('node:crypto');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');

const EVENTS = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const SCOPE = 'https://www.googleapis.com/auth/calendar.events.owned';
const DAY = 86400000;
const KST = 9 * 3600000;
const digest = value => createHash('sha256').update(value).digest('hex');
const random = () => randomBytes(32).toString('base64url');
const isoDate = ms => new Date(ms).toISOString().slice(0, 10);
const validDate = date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
  && Number.isFinite(Date.parse(date)) && isoDate(Date.parse(date)) === date;
const midnight = date => date + 'T00:00:00+09:00';
const linkError = () => Error('Google 캘린더 연결이 만료됐어요. 설정에서 다시 연결해 주세요.');
const validRemoteId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,1024}$/.test(id);

async function authorize(client, scope, shell, createServer) {
  const verifier = random(), state = random();
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  let resolve, reject, timer;
  const authorization = new Promise((accept, fail) => { resolve = accept; reject = fail; });
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const url = URL.parse(req.url, 'http://127.0.0.1');
    if (req.method !== 'GET' || url?.pathname !== '/' || url.searchParams.get('state') !== state) {
      res.writeHead(400).end('Google에서 연 로그인 창을 확인해 주세요.');
      return;
    }
    const code = url.searchParams.get('code');
    if (!code || url.searchParams.has('error')) {
      res.end('연결을 취소했어요. 다루로 돌아가세요.');
      reject(Error('Google 캘린더 연결을 취소했어요.'));
      return;
    }
    res.end('다루로 돌아가 연결 결과를 확인해 주세요. 이 창은 닫아도 돼요.');
    resolve(code);
  });
  try {
    await new Promise((accept, fail) => {
      server.once('error', fail);
      server.listen(0, '127.0.0.1', accept);
    });
    const redirect = 'http://127.0.0.1:' + server.address().port + '/';
    const params = new URLSearchParams({
      client_id: client.client_id, redirect_uri: redirect, response_type: 'code',
      access_type: 'offline', prompt: 'consent', scope: 'openid email ' + scope,
      state, code_challenge: challenge, code_challenge_method: 'S256',
    });
    timer = setTimeout(() => reject(Error('Google 로그인 시간이 지났어요. 다시 연결해 주세요.')), 180000);
    const [code] = await Promise.all([authorization, shell.openExternal('https://accounts.google.com/o/oauth2/v2/auth?' + params)]);
    return {grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect};
  } finally {
    clearTimeout(timer);
    server.close();
    server.closeIdleConnections?.();
  }
}

// A timed event uses the Seoul clock. Google all-day dates already describe
// calendar days, and the end of an all-day event is exclusive.
function toItems(event, account, from, to) {
  if (!validRemoteId(event?.id) || event.status === 'cancelled') return [];
  const allDay = !!event.start?.date;
  const start = allDay ? Date.parse(event.start.date) : Date.parse(event.start?.dateTime) + KST;
  const end = allDay ? Date.parse(event.end?.date) : Date.parse(event.end?.dateTime) + KST;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return [];
  const startDay = Math.floor(start / DAY) * DAY;
  const lastDay = Math.floor((end - 1) / DAY) * DAY;
  const split = startDay !== lastDay;
  const readOnly = split || event.locked || event.organizer?.self === false || !event.etag ||
    (event.eventType && event.eventType !== 'default') || !!event.recurringEventId;
  const id = 'google-' + digest(JSON.stringify([account, event.id]));
  const rows = [];
  for (let day = Math.max(startDay, Date.parse(from)); day <= Math.min(lastDay, Date.parse(to)); day += DAY) {
    const date = isoDate(day);
    const first = Math.max(start, day);
    const last = Math.min(end, day + DAY);
    const duration = Math.ceil((last - day) / 60000) - Math.floor((first - day) / 60000);
    rows.push({
      id: split ? id + '-' + date : id,
      google: {id: event.id, etag: event.etag ?? '', account, ...(readOnly ? {readOnly: true} : {})},
      title: event.summary?.trim().slice(0, 2000) || '제목 없는 일정',
      kind: 'event', date, time: allDay ? '' : new Date(first).toISOString().slice(11, 16),
      duration: allDay ? 60 : duration, list: 'Google 캘린더', tags: '', priority: '보통',
      done: false, source: 'Google 캘린더', updatedAt: event.updated || new Date().toISOString(),
    });
  }
  return rows;
}

function outgoing(item, account) {
  if (item?.kind === 'note' || !validDate(item?.date) || typeof item?.id !== 'string' || !item.id
      || typeof item.title !== 'string' || !item.title.trim() || typeof item.time !== 'string')
    throw Error('보낼 일정의 제목과 날짜를 확인해 주세요.');
  const linked = item.google;
  if (linked && (linked.account !== account || !validRemoteId(linked.id) || !linked.etag || linked.readOnly))
    throw Error('이 일정은 Google 캘린더에서 직접 수정해 주세요.');
  const body = {summary: item.title};
  // A retry after an interrupted save must not create a second event.
  if (!linked) body.id = 'da' + digest(JSON.stringify([account, item.id]));
  if (item.time) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(item.time) || !Number.isInteger(item.duration) || item.duration < 1 || item.duration > 1440)
      throw Error('보낼 일정의 시간을 확인해 주세요.');
    const start = item.date + 'T' + item.time + ':00+09:00';
    const end = Date.parse(start) + item.duration * 60000;
    if (end > Date.parse(midnight(item.date)) + DAY) throw Error('하루 안에 끝나는 일정만 보낼 수 있어요.');
    const timed = dateTime => ({dateTime, timeZone: 'Asia/Seoul', ...(linked ? {date: null} : {})});
    body.start = timed(start);
    body.end = timed(new Date(end).toISOString());
  } else {
    const allDay = date => ({date, ...(linked ? {dateTime: null, timeZone: null} : {})});
    body.start = allDay(item.date);
    body.end = allDay(isoDate(Date.parse(item.date) + DAY));
  }
  return body;
}

function createGoogleCalendar({app, shell, safeStorage, dialog, request = fetch, createServer = http.createServer,
  clientFile = process.env.DARU_GOOGLE_CLIENT_FILE}) {
  const file = path.join(app.getPath('userData'), 'google-calendar.enc');
  const encrypted = () => safeStorage?.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text';
  let session, pending = false;
  const ready = (async () => {
    if (!encrypted()) return;
    try {
      const saved = JSON.parse(safeStorage.decryptString(await fs.readFile(file)));
      if (saved?.client?.client_id && saved.account && saved.refresh) session = saved;
    } catch { /* No usable account saved on this Mac. */ }
  })();

  async function save(next) {
    if (!encrypted()) throw Error('Mac 키체인을 사용할 수 없어요. 잠금을 해제한 뒤 다시 연결해 주세요.');
    const temp = file + '.' + randomUUID();
    try {
      await fs.mkdir(path.dirname(file), {recursive: true});
      await fs.writeFile(temp, safeStorage.encryptString(JSON.stringify(next)), {mode: 0o600});
      await fs.rename(temp, file);
      session = next;
    } finally {
      await fs.rm(temp, {force: true});
    }
  }

  async function status() {
    await ready;
    return {
      connected: !!session, pending, configured: !!(clientFile || session?.client),
      account: session?.account, writable: !!session?.writable,
    };
  }

  // Prevent a refresh or a second window racing a sign-out or account change.
  async function run(fn) {
    await ready;
    if (pending) throw Error('Google 캘린더에서 처리 중인 요청이 있어요. 잠시 후 다시 시도해 주세요.');
    pending = true;
    try { return await fn(); }
    finally { pending = false; }
  }

  async function config() {
    if (session?.client) return session.client;
    let fileName = clientFile;
    if (!fileName) {
      const choice = await dialog.showOpenDialog({
        title: 'Google에서 받은 데스크톱 앱 설정 파일을 선택하세요', buttonLabel: '설정 파일 선택',
        properties: ['openFile'], filters: [{name: 'Google 설정 파일', extensions: ['json']}],
      });
      if (choice.canceled) return;
      fileName = choice.filePaths[0];
    }
    try {
      if ((await fs.stat(fileName)).size > 65536) throw Error();
      const {installed} = JSON.parse(await fs.readFile(fileName, 'utf8'));
      if (!/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(installed?.client_id)) throw Error();
      const client = {client_id: installed.client_id};
      if (typeof installed.client_secret === 'string') client.client_secret = installed.client_secret;
      return client;
    } catch { throw Error('Google Cloud에서 데스크톱 앱용으로 받은 JSON 파일을 선택해 주세요.'); }
  }

  async function fetchGoogle(url, options = {}) {
    try { return await request(url, {redirect: 'error', signal: AbortSignal.timeout(20000), ...options}); }
    catch { throw Error('Google에 연결할 수 없어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.'); }
  }

  async function token(client, fields) {
    const response = await fetchGoogle('https://oauth2.googleapis.com/token', {
      method: 'POST', body: new URLSearchParams({...client, ...fields}),
    });
    const data = await response.json().catch(() => ({}));
    if (data.error === 'invalid_grant' && fields.grant_type === 'refresh_token') {
      await fs.rm(file, {force: true});
      session = undefined;
      throw linkError();
    }
    if (!response.ok || !data.access_token || !Number.isFinite(data.expires_in) || data.expires_in <= 0)
      throw Error('Google 로그인 정보를 확인할 수 없어요. 계정을 다시 연결해 주세요.');
    return {
      access: data.access_token, expires: Date.now() + data.expires_in * 1000,
      refresh: data.refresh_token ?? fields.refresh_token, scope: data.scope,
    };
  }

  async function connect({readOnly = false} = {}) {
    await run(async () => {
      if (!encrypted()) throw Error('Mac 키체인을 사용할 수 없어요. 잠금을 해제하고 다시 시도해 주세요.');
      const client = await config();
      if (!client) return;
      const scope = readOnly ? SCOPE + '.readonly' : SCOPE;
      const grant = await token(client, await authorize(client, scope, shell, createServer));
      if (!grant.refresh || !grant.scope?.split(/\s+/).includes(scope)) throw Error('Google 로그인에서 캘린더 접근을 허용해 주세요.');
      const info = await fetchGoogle('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: {Authorization: 'Bearer ' + grant.access},
      });
      const profile = await info.json().catch(() => ({}));
      if (!info.ok || !profile.email_verified || !profile.email) throw Error('Google 계정의 이메일 주소를 확인하지 못했어요.');
      await save({...grant, client, account: profile.email, writable: !readOnly});
    });
    return status();
  }

  async function disconnect() {
    const remoteRevoked = await run(async () => {
      const previous = session;
      await fs.rm(file, {force: true});
      session = undefined;
      if (!previous) return true;
      try {
        const response = await fetchGoogle('https://oauth2.googleapis.com/revoke', {
          method: 'POST', body: new URLSearchParams({token: previous.refresh}),
        });
        return response.ok;
      } catch { return false; }
    });
    return {...await status(), remoteRevoked};
  }

  async function api(suffix, options = {}, retry = true) {
    if (!session) throw linkError();
    if (session.expires <= Date.now() + 30000) {
      const grant = await token(session.client, {grant_type: 'refresh_token', refresh_token: session.refresh});
      await save({...session, ...grant});
    }
    const response = await fetchGoogle(EVENTS + suffix, {
      ...options, headers: {...options.headers, Authorization: 'Bearer ' + session.access},
    });
    if (response.status === 401 && retry) {
      session.expires = 0;
      return api(suffix, options, false);
    }
    if (response.status === 401) throw linkError();
    if (response.status === 403) throw Error('캘린더 권한과 Google Cloud의 Calendar API 사용 설정을 확인해 주세요.');
    if (response.status === 412) throw Error('Google에서 일정이 바뀌었어요. 일정을 다시 불러와 확인해 주세요.');
    if (response.status === 404 || response.status === 410) throw Error('Google에서 일정을 찾지 못했어요. 캘린더를 확인해 주세요.');
    if (response.status === 409 && options.method === 'POST') return null;
    if (!response.ok) throw Error('Google 캘린더 요청을 완료하지 못했어요. 잠시 후 다시 시도해 주세요.');
    return response.json();
  }

  const list = (from, to) => run(async () => {
    if (!validDate(from) || !validDate(to) || from > to || Date.parse(to) - Date.parse(from) >= 366 * DAY)
      throw Error('불러올 기간을 366일 이내로 선택해 주세요.');
    const params = new URLSearchParams({
      timeMin: midnight(from), timeMax: midnight(isoDate(Date.parse(to) + DAY)), timeZone: 'Asia/Seoul',
      singleEvents: 'true', orderBy: 'startTime', maxResults: '2500', showDeleted: 'false',
      fields: 'nextPageToken,items(id,etag,status,updated,start,end,summary,eventType,locked,organizer/self,recurringEventId)',
    });
    const items = new Map(), seen = new Set();
    while (true) {
      const page = await api('?' + params);
      for (const event of page.items ?? []) {
        for (const x of toItems(event, session.account, from, to)) items.set(x.id, x);
        if (items.size > 10000) throw Error('일정이 너무 많아요. 기간을 줄여 주세요.');
      }
      if (!page.nextPageToken) return [...items.values()];
      if (seen.has(page.nextPageToken)) throw Error('다음 일정을 불러오지 못했어요. 기간을 줄여 다시 시도해 주세요.');
      seen.add(page.nextPageToken);
      params.set('pageToken', page.nextPageToken);
    }
  });

  const send = item => run(async () => {
    if (!session) throw linkError();
    if (!session.writable) throw Error('Google 캘린더에 일정을 보내려면 수정 권한으로 다시 연결해 주세요.');
    const body = outgoing(item, session.account);
    const linked = item.google;
    const headers = {'Content-Type': 'application/json'};
    if (linked) headers['If-Match'] = linked.etag;
    let event = await api(linked ? '/' + linked.id : '', {
      method: linked ? 'PATCH' : 'POST', headers, body: JSON.stringify(body),
    });
    if (!event) {
      event = await api('/' + body.id);
      const [prior] = toItems(event, session.account, item.date, item.date);
      if (!prior || prior.google.readOnly || prior.title !== item.title || prior.time !== item.time ||
        (item.time && prior.duration !== item.duration))
        throw Error('이미 보낸 일정이 Google에 있어요. 다시 불러와 확인해 주세요.');
    }
    if (!validRemoteId(event.id) || !event.etag) throw Error('Google에서 보낸 결과를 확인하지 못했어요. 다시 불러와 주세요.');
    return {...item, google: {id: event.id, etag: event.etag, account: session.account}};
  });

  return {status, connect, disconnect, list, send};
}

module.exports = {createGoogleCalendar};
