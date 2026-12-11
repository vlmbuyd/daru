import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdtemp, readFile, rm, writeFile, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {blank, validate, type Item} from '../src/domain';
import {mergeGoogle, previewGoogle} from '../src/googleCalendar';

const {createGoogleCalendar} = createRequire(import.meta.url)('../electron/googleCalendar.cjs');
const account = 'sample@example.invalid';
const date = '2026-12-09';
test('unconfigured direct sign-in never opens a file chooser or a browser', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'daru-calendar-no-client-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const fail = () => assert.fail('no external action');
  const calendar = createGoogleCalendar({app: {getPath: () => dir}, clientFile: '',
    safeStorage: {isEncryptionAvailable: () => true}, shell: {openExternal: fail}, dialog: {showOpenDialog: fail}});
  assert.equal((await calendar.status()).configured, false);
  await assert.rejects(calendar.connect(), /Mac 캘린더/);
  assert.equal((await calendar.status()).pending, false);
});

type Route = (url: URL, request: RequestInit) => Response;

test('Google preview links duplicates, preserves local details on explicit replacement and rejects stale versions', () => {
  const local = {...blank(date, '15:00'), title: '지원서 검토', done: true, category: '취업', monthly: false};
  const remote = {...local, id: 'google-event', google: {id: 'event', account, etag: 'v1'}};
  const link = previewGoogle([local], [remote]);
  assert.equal(link[0].action, 'link');
  const linked = mergeGoogle([local], link);
  assert.equal(linked.length, 1);
  assert.equal(linked[0].id, local.id);
  assert.equal(previewGoogle(linked, [remote])[0].action, 'unchanged');
  const changed = {...remote, time: '17:00', done: false, monthly: true, category: '미분류'};
  const preview = previewGoogle(linked, [changed]);
  assert.equal(preview[0].action, 'replace');
  assert.throws(() => mergeGoogle([{...linked[0], title: '새 제목'}], preview), /바뀌었어요/);
  const [updated] = mergeGoogle(linked, preview);
  assert.deepEqual([updated.time, updated.done, updated.monthly, updated.category], ['17:00', true, false, '취업']);
  assert.deepEqual(mergeGoogle(linked, previewGoogle(linked, [])), linked);
});

async function fixture(t: TestContext, route: Route) {
  const dir = await mkdtemp(join(tmpdir(), 'daru-google-test-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const clientFile = join(dir, 'installed.json');
  await writeFile(clientFile, JSON.stringify({installed: {client_id: 'demo.apps.googleusercontent.com'}}));
  let respond: (req: object, res: object) => void;
  let login: URL;
  let closed = false;
  const createServer = (handler: typeof respond) => {
    respond = handler;
    return {
      once() {},
      listen(port: number, host: string, start: () => void) {
        assert.equal(port, 0);
        assert.equal(host, '127.0.0.1');
        start();
      },
      address() { return {port: 1234}; },
      close() { closed = true; },
    };
  };
  const shell = {
    async openExternal(raw: string) {
      login = new URL(raw);
      assert.equal(login.origin, 'https://accounts.google.com');
      assert.equal(login.searchParams.get('redirect_uri'), 'http://127.0.0.1:1234/');
      assert.equal(login.searchParams.get('code_challenge_method'), 'S256');
      const state = login.searchParams.get('state');
      assert.ok(state);
      let status = 200;
      const res = {setHeader() {}, writeHead(n: number) { status = n; return this; }, end() {}};
      respond({url: '/?state=bad&code=wrong', method: 'GET'}, res);
      assert.equal(status, 400);
      respond({url: '/?state=' + state + '&code=right', method: 'GET'}, res);
    },
  };
  const request = async (input: string, options: RequestInit) => {
    const url = new URL(input);
    if (url.pathname === '/token') {
      const body = options.body as URLSearchParams;
      if (body.get('grant_type') === 'authorization_code') {
        assert.equal(body.get('code'), 'right');
        const challenge = createHash('sha256').update(body.get('code_verifier')!).digest('base64url');
        assert.equal(challenge, login.searchParams.get('code_challenge'));
        return Response.json({access_token: 'fixture', refresh_token: 'fixture-renew', expires_in: 3600, scope: login.searchParams.get('scope')});
      }
      assert.equal(body.get('refresh_token'), 'fixture-renew');
      return Response.json({access_token: 'renewed', expires_in: 3600});
    }
    if (url.pathname === '/revoke') return new Response(null, {status: 200});
    if (url.pathname === '/v1/userinfo') return Response.json({email: account, email_verified: true});
    assert.equal(url.origin, 'https://www.googleapis.com');
    assert.ok(url.pathname.startsWith('/calendar/v3/calendars/primary/events'));
    return route(url, options);
  };
  const open = () => createGoogleCalendar({
    app: {getPath: () => dir}, clientFile, createServer, shell, request,
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (s: string) => Buffer.from(s).reverse(),
      decryptString: (b: Buffer) => Buffer.from(b).reverse().toString(),
    },
  });
  return {open, dir, closed: () => closed};
}

test('Google calendar desktop sign-in, read-only permission, date bounds, pages and midnight fragments', async t => {
  let count = 0;
  const {open, dir, closed} = await fixture(t, url => {
    count++;
    const params = url.searchParams;
    assert.equal(params.get('timeMin'), date + 'T00:00:00+09:00');
    assert.equal(params.get('timeMax'), '2026-12-11T00:00:00+09:00');
    if (!params.has('pageToken')) return Response.json({
      nextPageToken: 'next', items: [
        {id: 'oneday', etag: 'v1', summary: '미팅', start: {dateTime: '2026-12-09T00:30:00Z'}, end: {dateTime: '2026-12-09T01:00:00Z'}},
        {id: 'two', etag: 'v2', summary: '야간', start: {dateTime: date + 'T23:55:00+09:00'}, end: {dateTime: '2026-12-10T00:45:00+09:00'}},
      ],
    });
    assert.equal(params.get('pageToken'), 'next');
    return Response.json({items: [
      {id: 'trip', etag: 'v3', summary: '여행', start: {date: '2026-12-08'}, end: {date: '2026-12-10'}},
      {id: 'x', status: 'cancelled', start: {date}, end: {date: '2026-12-10'}},
    ]});
  });
  const google = open();
  assert.equal((await google.status()).connected, false);
  const status = await google.connect({readOnly: true});
  assert.equal(closed(), true);
  assert.equal(status.writable, false);
  assert.equal(status.account, account);
  // Saved without the keychain, readable by this Mac user only.
  assert.equal(JSON.parse(await readFile(join(dir, 'google-calendar.json'), 'utf8')).account, account);
  assert.equal((await stat(join(dir, 'google-calendar.json'))).mode & 0o777, 0o600);
  await assert.rejects(google.send({...blank(date), title: '테스트'}), /수정 권한/);
  await assert.rejects(google.list('2026-02-30', date), /기간/);
  const restored = open();
  const items: Item[] = await restored.list(date, '2026-12-10');
  validate(items);
  assert.equal(count, 2);
  assert.deepEqual(items.map(x => [x.title, x.date, x.time, x.duration, x.google?.readOnly]), [
    ['미팅', date, '09:30', 30, undefined],
    ['야간', date, '23:55', 5, true],
    ['야간', '2026-12-10', '00:00', 45, true],
    ['여행', date, '', 60, true],
  ]);
  assert.deepEqual((await restored.list(date, '2026-12-10')).map((x: Item) => x.id), items.map(x => x.id));
  assert.equal((await restored.disconnect()).remoteRevoked, true);
  assert.equal((await open().status()).connected, false);
});

test('Google calendar sends only explicit event fields, refreshes once and rejects stale or foreign updates', async t => {
  let count = 0;
  let created: Record<string, unknown>;
  const {open} = await fixture(t, (url, req) => {
    count++;
    if (count === 1) return new Response(null, {status: 401});
    const headers = new Headers(req.headers);
    assert.equal(headers.get('Authorization'), 'Bearer renewed');
    if (req.method === 'POST') {
      const body = JSON.parse(req.body as string);
      if (count === 3) {
        assert.deepEqual(body, created);
        return new Response(null, {status: 409});
      }
      created = body;
      assert.equal(body.end.dateTime, '2026-12-09T15:00:00.000Z');
      assert.deepEqual(Object.keys(body).sort(), ['end', 'id', 'start', 'summary']);
      return Response.json({...body, etag: 'first'});
    }
    if (req.method === 'PATCH') {
      assert.equal(headers.get('If-Match'), 'first');
      assert.equal(JSON.parse(req.body as string).end.date, '2026-12-10');
      return new Response(null, {status: 412});
    }
    assert.ok(url.pathname.endsWith('/' + created.id));
    return Response.json({...created, etag: 'first'});
  });
  const google = open();
  assert.equal((await google.connect()).writable, true);
  const input = {...blank(date, '23:00'), title: '작업', tags: 'local-only'};
  const result = await google.send(input);
  assert.deepEqual(await google.send(input), result);
  assert.equal(result.google.etag, 'first');
  await assert.rejects(google.send({...result, time: ''}), /바뀌었어요/);
  await assert.rejects(google.send({...result, google: {...result.google, account: 'other'}}), /직접 수정/);
  await assert.rejects(google.send({...result, google: {...result.google, readOnly: true}}), /직접 수정/);
  assert.equal(count, 5);
});
