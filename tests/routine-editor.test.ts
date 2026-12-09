import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {emptyProfile, type Profile} from '../src/profile';
import {SLEEP_CHECK} from '../src/daily';

test('the open reminder editor follows the saved wake time and preserves independent edits and toggles', async () => {
  const dom = new JSDOM('<body></body>', {url: 'https://routines.invalid', pretendToBeVisual: true});
  const {window} = dom;
  Object.assign(globalThis, {window, document: window.document, HTMLElement: window.HTMLElement, Event: window.Event});
  const React = await import('react');
  const {render, fireEvent, act, cleanup} = await import('@testing-library/react');
  const {RoutinesView} = await import('../src/components/RoutinesView');
  let saved = emptyProfile();
  let fail = false;
  Object.assign(window, {daru: {
    onProfileChanged: () => () => {},
    getProfile: async () => saved,
    setProfile: async (next: Profile) => {
      if (fail) throw Error('Mock save failure');
      saved = next;
      return saved;
    },
  }});
  const check = () => saved.routines.find(r => r.id === SLEEP_CHECK)!;
  try {
    const ui = render(React.createElement(RoutinesView, {onRun() {}}));
    const click = async (el: HTMLElement) => act(async () => { fireEvent.click(el); });
    const set = (name: string, value: string) => fireEvent.change(ui.getByLabelText(name), {target: {value}});
    const save = () => click(ui.getByRole('button', {name:'저장'}));
    await click(await ui.findByLabelText('취침 시간 묻기 루틴 편집'));
    assert.ok(ui.getByLabelText('취침 매일 표시'));
    assert.doesNotMatch(ui.container.textContent!, /수면/);
    assert.equal(ui.queryByRole('radio', {name:'몇 시간마다'}), null);
    set('이름', '잠든 시간 확인');
    set('기상 시간', '09:30');
    await click(ui.getByText('시간 저장'));
    assert.equal((ui.getByLabelText('시간') as HTMLInputElement).value, '09:30');
    await click(ui.getByLabelText('취침 시간 묻기 켜기'));
    await save();
    assert.deepEqual([check().time, check().title, check().on], ['09:30', '잠든 시간 확인', false]);
    await click(ui.getByLabelText('잠든 시간 확인 루틴 편집'));
    set('시간', '10:15');
    set('기상 시간', '08:30');
    await click(ui.getByText('시간 저장'));
    assert.equal((ui.getByLabelText('시간') as HTMLInputElement).value, '10:15');
    fail = true;
    await save();
    assert.ok(ui.getByRole('alert'));
    assert.equal((ui.getByLabelText('시간') as HTMLInputElement).value, '10:15');
    fail = false;
    await save();
    assert.equal(check().time, '10:15');
    set('기상 시간', '08:45');
    await click(ui.getByText('시간 저장'));
    assert.equal(check().time, '10:15');
    assert.equal(saved.daily.slots.sleep.end, '08:45');
  } finally {
    cleanup();
    dom.window.close();
  }
});
