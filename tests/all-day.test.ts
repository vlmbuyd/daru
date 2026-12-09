import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {addDays, blank, shortDate, today, type Item} from '../src/domain';
import {PREFS_KEY} from '../src/prefs';

test('deadline and unscheduled rows share calendar records, keep overflow reachable and support dragging', async () => {
  const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://rows.invalid', pretendToBeVisual: true});
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    localStorage: dom.window.localStorage, requestAnimationFrame: dom.window.requestAnimationFrame,
    cancelAnimationFrame: dom.window.cancelAnimationFrame, Event: dom.window.Event, StorageEvent: dom.window.StorageEvent,
  });
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};
  const React = await import('react');
  const {cleanup, fireEvent, render, waitFor, within} = await import('@testing-library/react');
  const {App} = await import('../src/App');
  const date = today(), tomorrow = addDays(date, 1), later = addDays(date, 2);
  const row = (title: string, time = '', day = date) => ({...blank(day, time), title, category: '공부'});
  const due = {...row('원고 제출', '15:00'), deadline: true, dueTime: '18:30'};
  const inferred = row('신청 마감');
  const task = row('준비물 챙기기');
  const many = Array.from({length: 13}, (_, index) => row(`과제 ${String(index + 1).padStart(2, '0')}`, '', tomorrow));
  const key = 'daru.preview.records.v1';
  localStorage.setItem(key, JSON.stringify([
    due, inferred, task, ...many, row('약속', '17:00'), {...row('숨은 메모'), kind: 'note'},
  ]));
  localStorage.setItem(PREFS_KEY, JSON.stringify({hourHeight: 60, panelOpen: false, sound: false, morning: {enabled: false}}));
  const records = () => JSON.parse(localStorage.getItem(key)!) as Item[];
  const read = (x: Item) => records().find(item => item.id === x.id)!;
  const ui = render(React.createElement(App));
  const lane = (kind: string) => ui.container.querySelector<HTMLElement>(`.tl-lane.is-${kind}`)!;
  const cell = (kind: string, d = date) => lane(kind).querySelector<HTMLElement>(`[data-allday-date="${d}"]`)!;
  const dialog = () => within(ui.getByRole('dialog'));
  const save = async (title: string) => {
    fireEvent.change(dialog().getByLabelText('제목'), {target: {value: title}});
    fireEvent.click(dialog().getByRole('button', {name: /저장$/}));
    await waitFor(() => assert.equal(Boolean(ui.queryByRole('dialog')), false));
  };
  const drag = (source: HTMLElement, x: number, y: number) => {
    fireEvent.pointerDown(source, {pointerType: 'mouse', button: 0, clientX: 10, clientY: 10});
    fireEvent.pointerMove(window, {pointerType: 'mouse', clientX: x, clientY: y});
    fireEvent.pointerUp(window, {pointerType: 'mouse', clientX: x, clientY: y});
  };
  try {
    await waitFor(() => assert.equal((ui.getByTestId(`slot-${date}-15`) as HTMLButtonElement).disabled, false));
    assert.equal(lane('due').nextElementSibling === lane('task'), true);
    const icon = (kind: string) => lane(kind).querySelector('.tl-lane-label svg path')!.getAttribute('d');
    assert.notEqual(icon('due'), icon('task'));
    assert.equal(cell('due').querySelectorAll('.tl-lane-card').length, 2);
    assert.equal(cell('task').querySelectorAll('.tl-lane-card').length, 1);
    assert.ok(within(cell('due')).getByLabelText('신청 마감 수정'));
    assert.ok(within(cell('task')).getByLabelText('준비물 챙기기 수정'));
    for (const [kind, item, title] of [['due', due, '18:30 원고 제출'], ['task', task, task.title]] as const) {
      const check = () => within(cell(kind)).getByLabelText(`${title} 완료`) as HTMLInputElement;
      fireEvent.click(check());
      await waitFor(() => assert.equal(read(item).done, true));
      assert.equal(check().checked, true);
      if (kind === 'due') {
        assert.equal(ui.container.querySelector<HTMLInputElement>(`[data-col-date="${date}"] [data-item-id="${due.id}"] input`)!.checked, true);
      }
      fireEvent.click(check());
      await waitFor(() => assert.equal(read(item).done, false));
    }
    fireEvent.click(within(cell('task')).getByLabelText('준비물 챙기기 수정'));
    await save('준비물 확인');
    assert.equal(read(task).title, '준비물 확인');

    fireEvent.click(ui.getByLabelText('마감 목록 접기'));
    assert.equal(cell('due').querySelectorAll('.tl-lane-card').length, 0);
    assert.equal(cell('task').querySelectorAll('.tl-lane-card').length, 1);
    fireEvent.click(ui.getByLabelText(`${shortDate(date)} 마감 2개 펼치기`));
    fireEvent.click(ui.getByLabelText(`${shortDate(tomorrow)} 할 일 12개 더 보기`));
    assert.equal(cell('task', tomorrow).querySelectorAll('.tl-lane-card').length, 13);
    assert.equal(lane('task').style.getPropertyValue('--lane-lines'), '5');
    fireEvent.click(within(cell('task', tomorrow)).getByLabelText('과제 13 완료'));
    await waitFor(() => assert.equal(read(many[12]).done, true));
    fireEvent.click(ui.getByLabelText(`${shortDate(tomorrow)} 할 일 줄이기`));
    assert.equal(cell('task', tomorrow).querySelectorAll('.tl-lane-card').length, 1);

    for (const [kind, name, title] of [['due', '마감', '접수'], ['task', '할 일', '장보기']]) {
      fireEvent.click(within(cell(kind, later)).getByLabelText(`${shortDate(later)} ${name} 추가`));
      assert.equal(dialog().getByRole('button', {name: '마감'}).getAttribute('aria-pressed'), String(kind === 'due'));
      await save(title);
      const created = records().find(x => x.title === title)!;
      assert.deepEqual([created.date, created.time, !!created.deadline], [later, '', kind === 'due']);
    }

    const bounds = (element: HTMLElement, x: number, y: number, h = 50) => {
      element.getBoundingClientRect = () => new dom.window.DOMRect(x, y, 100, h);
    };
    bounds(cell('due'), 0, 0);
    bounds(cell('task'), 0, 50);
    bounds(cell('due', tomorrow), 100, 0);
    bounds(ui.container.querySelector('[data-timeline-scroll]')!, 0, 100, 1440);
    bounds(ui.container.querySelector(`[data-col-date="${date}"]`)!, 0, 100, 1440);
    drag(within(cell('due')).getByLabelText('18:30 원고 제출 수정'), 125, 20);
    await waitFor(() => assert.equal(read(due).date, tomorrow));
    assert.equal(read(due).time, '15:00');
    assert.equal(read(due).dueTime, '18:30');
    bounds(cell('task', tomorrow), 100, 50);
    drag(within(cell('due', tomorrow)).getByLabelText('18:30 원고 제출 수정'), 125, 65);
    await waitFor(() => assert.equal(read(due).deadline, false));
    assert.equal(read(due).dueTime, undefined);
    drag(within(cell('due')).getByLabelText('신청 마감 수정'), 50, 80);
    await waitFor(() => assert.equal(read(inferred).deadline, false));
    assert.ok(within(cell('task')).getByLabelText('신청 마감 수정'));
    drag(within(cell('task')).getByLabelText('신청 마감 수정'), 50, 20);
    await waitFor(() => assert.equal(read(inferred).deadline, true));
    fireEvent.keyDown(document.body, {code: 'KeyZ', key: 'z', metaKey: true});
    await waitFor(() => assert.equal(read(inferred).deadline, false));
    drag(within(cell('task')).getByLabelText('준비물 확인 수정'), 50, 700);
    await waitFor(() => assert.equal(read(task).time, '10:00'));
    const body = ui.container.querySelector<HTMLElement>(`[data-col-date="${date}"] [data-item-id="${task.id}"] .ev-body`)!;
    drag(body, 50, 75);
    await waitFor(() => assert.equal(read(task).time, ''));
    assert.equal(records().filter(x => x.id === task.id).length, 1);
  } finally {
    cleanup();
    dom.window.close();
  }
});
