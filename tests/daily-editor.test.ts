import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {JSDOM} from 'jsdom';
import {SLEEP_CHECK, changeDailyTimes, dailyItems, dailyTimeDraft, isDailyPlan} from '../src/daily';
import {emptyProfile, type Profile} from '../src/profile';
import {defaultPrefs} from '../src/prefs';
import {blank, type Item} from '../src/domain';

const dom = new JSDOM('<body></body>', {url: 'https://routine.invalid', pretendToBeVisual: true});
Object.assign(globalThis, {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
  localStorage: dom.window.localStorage, Event: dom.window.Event});
const React = await import('react');
const {render, fireEvent, cleanup, act} = await import('@testing-library/react');
const {Editor} = await import('../src/components/Editor');
const today = '2026-12-09', tomorrow = '2026-12-10';
const plans = (p: Profile) => dailyItems([], p, [today, tomorrow], today);
const at = (p: Profile, key: string, date = today) => plans(p).find(x => x.id === 'daily:' + date + ':' + key)!;

function mount(t: TestContext, item: Item, original: Profile) {
  t.after(cleanup);
  const records: Item[] = [];
  const saved: Profile[] = [];
  let closed = 0, fail = false;
  const {palette, categoryLabels} = defaultPrefs();
  function Fixture() {
    const [profile, setProfile] = React.useState(original);
    return React.createElement(Editor, {
      draft: item, isNew: false, items: [item], palette, categoryLabels, warnings: [], busy: false, profile,
      onClose: () => { closed++; }, onSave: (next: Item) => { records.push(next); }, onDelete: () => assert.fail(),
      saveProfile: async change => {
        if (fail) return false;
        const next = change(profile);
        saved.push(next);
        setProfile(next);
        return true;
      },
    });
  }
  const ui = render(React.createElement(Fixture));
  const button = (name: string) => ui.getByRole('button', {name}) as HTMLButtonElement;
  const click = (name: string) => act(async () => { fireEvent.click(button(name)); });
  const field = (name: string) => ui.getByRole('textbox', {name}) as HTMLInputElement;
  const set = (name: string, value: string) => fireEvent.change(field(name), {target: {value}});
  return {ui, saved, records, button, click, set, field, closed: () => closed, fail: (next: boolean) => { fail = next; }};
}

test('default edit only saves one occurrence, with independent drafts and no template writes on cancel', async t => {
  const p = emptyProfile();
  const {button, click, set, field, records, saved} = mount(t, at(p, 'lunch'), p);
  assert.equal(button('이날만').getAttribute('aria-pressed'), 'true');
  set('시작', '12:20');
  await click('매일');
  assert.equal(field('점심 식사 시작').value, '12:20');
  assert.equal(field('점심 식사 종료').value, '13:20');
  set('점심 식사 종료', '12:30');
  assert.equal(button('반복 시간 저장').disabled, true);
  await click('취소');
  assert.equal(field('시작').value, '12:20');
  await click('완료');
  assert.equal(records[0].time, '12:20');
  assert.equal(saved.length, 0);
});

test('template changes preserve other unsaved fields and manual records even after a failed write', async t => {
  const p = emptyProfile();
  p.daily.skipped.push('daily:' + tomorrow + ':dinner');
  const manual = {...at(p, 'lunch'), time: '13:40', done: true, updatedAt: '2026-12-09T07:15:00Z'};
  const {ui, click, set, field, records, saved, closed, fail} = mount(t, manual, p);
  set('제목', '점심 식사와 산책');
  await click('매일');
  assert.equal(field('점심 식사 시작').value, '12:00');
  set('점심 식사 시작', '12:15');
  await click('이날만');
  assert.equal(field('제목').value, '점심 식사와 산책');
  await click('매일');
  fail(true);
  await click('반복 시간 저장');
  assert.match(ui.getByRole('alert').textContent!, /저장하지 못했어요/);
  assert.equal(field('점심 식사 시작').value, '12:15');
  fail(false);
  await click('반복 시간 저장');
  assert.equal(records.length, 0);
  assert.equal(closed(), 0);
  assert.equal(field('제목').value, '점심 식사와 산책');
  assert.equal(field('시작').value, '13:40');
  const items = dailyItems([manual], saved[0], [today, tomorrow], today);
  assert.deepEqual(items.filter(x => !isDailyPlan(x)), [manual]);
  assert.equal(items.find(x => x.id === 'daily:' + tomorrow + ':lunch')?.time, '12:15');
  assert.ok(!items.some(x => x.id === 'daily:' + tomorrow + ':dinner'));
  assert.equal(items.filter(x => x.id.endsWith(':lunch')).length, 2);
});

test('both halves of an overnight template use the full range and follow only an aligned wake reminder', async t => {
  const p = changeDailyTimes(emptyProfile(), {sleep: {start: '23:20', end: '07:10'}});
  const bed = at(p, 'bed');
  const morning = at(p, 'sleep', tomorrow);
  const slot = p.daily.slots.sleep;
  assert.deepEqual(dailyTimeDraft(slot, bed, {...bed, time: '23:40'}), {start: '23:40', end: '07:10'});
  assert.deepEqual(dailyTimeDraft(slot, morning, {...morning, duration: 445}), {start: '23:20', end: '07:25'});
  const {ui, click, set, field, button, records, saved, closed} = mount(t, morning, p);
  await click('매일');
  assert.equal(field('취침 시간').value, '23:20');
  assert.equal(field('기상 시간').value, '07:10');
  assert.ok(ui.getByText('다음 날'));
  set('기상 시간', '23:30');
  assert.equal(button('반복 시간 저장').disabled, true);
  set('기상 시간', '08:00');
  await click('반복 시간 저장');
  assert.equal(closed(), 1);
  assert.equal(records.length, 0);
  assert.equal(saved[0].routines.find(r => r.id === SLEEP_CHECK)?.time, '08:00');
  assert.equal(at(saved[0], 'sleep', tomorrow).duration, 480);
  assert.equal(at(saved[0], 'bed').duration, 40);
  const customized = {...p, routines: p.routines.map(r => r.id === SLEEP_CHECK ? {...r, time: '10:30'} : r)};
  const next = changeDailyTimes(customized, {sleep: {start: '22:45', end: '07:55'}});
  assert.equal(next.routines.find(r => r.id === SLEEP_CHECK)?.time, '10:30');
});

test('a delayed midnight plan does not silently become the bedtime for every day', () => {
  const p = emptyProfile();
  const movie = {...blank(today, '00:00'), title: '영화', duration: 60};
  const delayed = dailyItems([movie], p, [today], today).find(x => x.id.endsWith(':sleep'))!;
  assert.equal(delayed.time, '01:00');
  const slot = p.daily.slots.sleep;
  assert.equal(dailyTimeDraft(slot, delayed, delayed).start, '00:00');
  assert.deepEqual(dailyTimeDraft(slot, delayed, {...delayed, duration: 420}), {start: '00:00', end: '08:00'});
});
