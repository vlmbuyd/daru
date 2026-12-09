import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';

const dom = new JSDOM('<body></body>', {url:'https://pickers.invalid', pretendToBeVisual:true});
Object.assign(globalThis, {window:dom.window, document:dom.window.document, HTMLElement:dom.window.HTMLElement});
const React = await import('react');
const {render, cleanup, fireEvent, within} = await import('@testing-library/react');
const {DatePicker, TimePicker} = await import('../src/components/SchedulePickers');

function mount() {
  let escaped = 0, submitted = 0, feedback = 0;
  function Editor() {
    const [date, setDate] = React.useState('2028-01-31');
    const [time, setTime] = React.useState('23:59');
    return React.createElement('form', {onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Escape') escaped++; },
      onSubmit: (e: React.FormEvent) => { e.preventDefault(); submitted++; }},
      React.createElement(DatePicker, {label:'날짜', value:date, onChange:setDate}),
      React.createElement(TimePicker, {label:'시작', value:time, onChange:setTime}),
      React.createElement('button', {type:'button'}, '밖'));
  }
  window.daru = {hapticStep: async () => { feedback++; }} as Window['daru'];
  const ui = render(React.createElement(Editor));
  const input = (label: string) => ui.getByLabelText(label) as HTMLInputElement;
  const click = (name: string) => fireEvent.click(ui.getByRole('button', {name}));
  return {ui, input, click, count: () => ({escaped, submitted, feedback})};
}

test('date and time keep accessible direct input, validate partial entries and support exact minute adjustment', () => {
  const {input, count} = mount();
  try {
    fireEvent.change(input('날짜'), {target:{value:'2028-03-02'}});
    assert.equal(input('날짜').value, '2028-03-02');
    fireEvent.change(input('날짜'), {target:{value:'2028-02-30'}});
    assert.equal(input('날짜').checkValidity(), false);
    fireEvent.keyDown(input('날짜'), {key:'Escape'});
    assert.equal(input('날짜').value, '2028-03-02');
    fireEvent.change(input('날짜'), {target:{value:'20280229'}});
    assert.equal(input('날짜').value, '2028-02-29');
    fireEvent.keyDown(input('날짜'), {key:'ArrowUp'});
    assert.equal(input('날짜').value, '2028-03-01');
    fireEvent.change(input('시작'), {target:{value:'14:07'}});
    assert.equal(input('시작').value, '14:07');
    fireEvent.change(input('시작'), {target:{value:'2450'}});
    assert.equal(input('시작').checkValidity(), false);
    fireEvent.change(input('시작'), {target:{value:'2359'}});
    assert.equal(input('시작').value, '23:59');
    fireEvent.keyDown(input('시작'), {key:'ArrowUp'});
    assert.equal(input('시작').value, '00:00');
    assert.deepEqual(count(), {escaped:0, submitted:0, feedback:0});
  } finally { cleanup(); }
});

test('calendar handles leap months, keyboard movement, dismissal and one haptic per scroll step', () => {
  const {ui, input, click, count} = mount();
  try {
    click('날짜 달력 열기');
    const pop = ui.getByRole('group', {name:'날짜 선택기'});
    const day = (name:string) => within(pop).getByRole('button', {name});
    assert.equal(document.activeElement, day('2028-01-31'));
    fireEvent.wheel(day('2028-01-31'), {deltaY:4});
    assert.equal(count().feedback, 0);
    fireEvent.wheel(day('2028-01-31'), {deltaY:55});
    assert.equal(count().feedback, 1);
    assert.ok(within(pop).getByText('2028년 2월'));
    assert.equal(input('날짜').value, '2028-01-31');
    fireEvent.keyDown(day('2028-02-29'), {key:'ArrowRight'});
    assert.equal(document.activeElement, day('2028-03-01'));
    fireEvent.keyDown(day('2028-03-01'), {key:'Enter'});
    assert.equal(input('날짜').value, '2028-03-01');
    assert.ok(!ui.queryByRole('group', {name:'날짜 선택기'}));
    click('날짜 달력 열기');
    click('이전 달');
    click('2028-02-29');
    assert.equal(input('날짜').value, '2028-02-29');
    click('날짜 달력 열기');
    fireEvent.keyDown(ui.getByRole('button', {name:'2028-02-29'}), {key:'Escape'});
    assert.equal(document.activeElement, ui.getByRole('button', {name:'날짜 달력 열기'}));
    assert.deepEqual(count(), {escaped:0, submitted:0, feedback:1});
  } finally { cleanup(); }
});

test('clock dials wrap separately, preview edits until applied, cancel on Escape and work without a Mac bridge', () => {
  const {ui, input, click, count} = mount();
  try {
    click('시작 시각 선택');
    const spin = (name: string) => ui.getByRole('spinbutton', {name});
    fireEvent.wheel(spin('시'), {deltaY:100});
    assert.equal(spin('시').getAttribute('aria-valuenow'), '0');
    fireEvent.wheel(spin('분'), {deltaY:90});
    assert.equal(spin('분').getAttribute('aria-valuenow'), '0');
    assert.equal(count().feedback, 2);
    assert.equal(input('시작').value, '23:59');
    fireEvent.keyDown(spin('분'), {key:'Escape'});
    assert.equal(input('시작').value, '23:59');
    assert.ok(!ui.queryByRole('spinbutton'));
    window.daru = undefined;
    fireEvent.keyDown(input('시작'), {key:'Enter'});
    fireEvent.wheel(spin('시'), {deltaY:-80});
    click('15분');
    click('22:15 적용');
    assert.equal(input('시작').value, '22:15');
    click('시작 시각 선택');
    fireEvent.keyDown(spin('분'), {key:'ArrowUp'});
    fireEvent.keyDown(spin('분'), {key:'Enter'});
    assert.equal(input('시작').value, '22:16');
    click('시작 시각 선택');
    fireEvent.pointerDown(ui.getByRole('button', {name:'밖'}));
    assert.ok(!ui.queryByRole('spinbutton'));
    assert.deepEqual(count(), {escaped:0, submitted:0, feedback:2});
  } finally { cleanup(); }
});
