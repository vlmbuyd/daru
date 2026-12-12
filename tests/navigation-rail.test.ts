import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {DEFAULT_RAIL, loadPrefs, PREFS_KEY, type RailPage} from '../src/prefs';

const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://rail.invalid', pretendToBeVisual: true});
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
  localStorage: dom.window.localStorage, Event: dom.window.Event, StorageEvent: dom.window.StorageEvent,
  requestAnimationFrame: dom.window.requestAnimationFrame, cancelAnimationFrame: dom.window.cancelAnimationFrame,
});
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
const React = await import('react');
const {render, cleanup, fireEvent, waitFor, within} = await import('@testing-library/react');
const {App} = await import('../src/App');
const {NavigationRail} = await import('../src/components/NavigationRail');

function transfer() {
  const dataTransfer = {setData() {}, effectAllowed: 'none', dropEffect: 'none'};
  return (element: HTMLElement, type: string, clientY = 0) => {
    const event = new dom.window.MouseEvent(type, {bubbles: true, cancelable: true, clientY});
    Object.defineProperty(event, 'dataTransfer', {value: dataTransfer});
    return fireEvent(element, event);
  };
}

test('invalid, repeated and obsolete page IDs are removed while preserving saved order', () => {
  localStorage.clear();
  assert.deepEqual(loadPrefs().railOrder, DEFAULT_RAIL);
  localStorage.setItem(PREFS_KEY, JSON.stringify({railOrder: ['stats', 'unknown', 'stats', {}, 'update', 'chat']}));
  assert.deepEqual(loadPrefs().railOrder, ['stats', 'chat', 'calendar', 'routines', 'settings']);
  localStorage.setItem(PREFS_KEY, JSON.stringify({railOrder: 'calendar'}));
  assert.deepEqual(loadPrefs().railOrder, DEFAULT_RAIL);
});

test('dragging settings, keyboard moves, undo and restart retain the active page and accessible labels', async () => {
  localStorage.clear();
  localStorage.setItem(PREFS_KEY, JSON.stringify({morning: {enabled: false}}));
  let ui = render(React.createElement(App));
  const rail = () => ui.getByRole('navigation', {name: '주요 메뉴'});
  const button = (name: string) => within(rail()).getByRole('button', {name});
  const order = () => within(rail()).getAllByRole('button').filter(el => el.dataset.railId).map(el => el.dataset.railId);
  const active = () => rail().querySelector('[aria-current=page]')?.getAttribute('aria-label');
  const saved = () => JSON.parse(localStorage.getItem(PREFS_KEY)!).railOrder;
  try {
    await ui.findByLabelText('보기');
    assert.deepEqual(order(), DEFAULT_RAIL);
    assert.equal(active(), '내 할 일');
    assert.equal(button('설정').draggable, true);
    assert.ok(button('설정').classList.contains('rail-bottom'));
    const drag = transfer();
    within(rail()).getAllByRole('button').filter(el => el.dataset.railId).forEach((el, i) => {
      const top = i === 4 ? 560 : 12 + i * 52;
      el.getBoundingClientRect = () => new dom.window.DOMRect(6, top, 48, 48);
    });
    drag(button('설정'), 'dragstart', 575);
    assert.equal(drag(button('플롭'), 'dragover', 68), false);
    assert.equal(button('플롭').dataset.dropEdge, 'before');
    assert.deepEqual(saved(), DEFAULT_RAIL, 'drag previews leave saved preferences alone');
    drag(button('플롭'), 'drop', 68);
    drag(button('설정'), 'dragend');
    const dragged = ['calendar', 'settings', 'chat', 'stats', 'routines'];
    assert.deepEqual(order(), dragged);
    assert.deepEqual(saved(), dragged);
    assert.equal(active(), '내 할 일');
    assert.equal(button('설정').classList.contains('rail-bottom'), false);
    fireEvent.keyDown(button('설정'), {ctrlKey: true, key: 'z', code: 'KeyZ'});
    await waitFor(() => {
      assert.deepEqual(order(), DEFAULT_RAIL);
      assert.deepEqual(saved(), DEFAULT_RAIL);
    });
    button('플롭').focus();
    fireEvent.keyDown(button('플롭'), {altKey: true, key: 'ArrowUp'});
    assert.deepEqual(order(), ['chat', 'calendar', 'stats', 'routines', 'settings']);
    assert.equal(document.activeElement, button('플롭'));
    assert.match(rail().querySelector('[aria-live]')!.textContent!, /플롭.*1번째/);
    assert.equal(active(), '내 할 일');
    fireEvent.keyDown(button('플롭'), {altKey: true, key: 'ArrowUp'});
    fireEvent.keyDown(button('플롭'), {metaKey: true, key: 'ㅋ', code: 'KeyZ'});
    await waitFor(() => assert.deepEqual(order(), DEFAULT_RAIL));
    fireEvent.keyDown(button('플롭'), {key: 'ArrowDown'});
    assert.equal(document.activeElement, button('통계'));
    fireEvent.keyDown(button('통계'), {altKey: true, key: 'ArrowDown'});
    const final = ['calendar', 'chat', 'routines', 'stats', 'settings'];
    assert.deepEqual(saved(), final);
    cleanup();
    ui = render(React.createElement(App));
    await ui.findByLabelText('보기');
    assert.deepEqual(order(), final);
    assert.equal(active(), '내 할 일');
    fireEvent.click(button('통계'));
    assert.equal(active(), '통계');
  } finally { cleanup(); }
});

test('drag cancellation, outside drags and the temporary update button never modify the stored list', () => {
  const changes: RailPage[][] = [];
  let installs = 0;
  const ui = render(React.createElement(NavigationRail, {section: 'chat', order: [...DEFAULT_RAIL], onChoose() {},
    onReorder: next => changes.push(next), updateReady: '1.2.3', onInstall: () => { installs++; }}));
  const button = (name: string) => ui.getByRole('button', {name});
  const drag = transfer();
  try {
    const update = button('새 버전 1.2.3 설치하고 다시 열기');
    assert.equal(update.draggable, false);
    drag(button('통계'), 'drop');
    drag(button('루틴'), 'dragstart');
    drag(button('내 할 일'), 'dragover');
    drag(button('루틴'), 'dragend');
    assert.equal(ui.container.querySelector('[data-drop-edge]'), null);
    drag(button('내 할 일'), 'drop');
    drag(button('루틴'), 'dragstart');
    drag(update, 'dragover');
    drag(update, 'drop');
    assert.equal(installs, 0);
    assert.equal(changes.length, 0);
    drag(button('내 할 일'), 'dragstart');
    drag(button('통계'), 'dragover');
    drag(button('통계'), 'drop');
    assert.deepEqual(changes, [['chat', 'stats', 'calendar', 'routines', 'settings']]);
    fireEvent.click(update);
    assert.equal(installs, 1);
  } finally { cleanup(); }
});

test('sidebar checks updates before download and exposes install only after a verified release is ready', () => {
  let checks=0, installs=0;
  const props={section:'calendar' as const,order:[...DEFAULT_RAIL],onChoose(){},onReorder(){},updateReady:'',onCheck(){checks++;},onInstall(){installs++;}};
  const ui=render(React.createElement(NavigationRail,{...props,updateStatus:{version:'0.25.1',phase:'idle'}}));
  try {
    fireEvent.click(ui.getByRole('button',{name:'업데이트 확인'}));
    assert.equal(checks,1);assert.equal(installs,0);
    for(const phase of ['checking','downloading','installing'] as const){
      ui.rerender(React.createElement(NavigationRail,{...props,updateStatus:{version:'0.25.1',phase}}));
      const button=ui.container.querySelector<HTMLButtonElement>('.rail-update')!;
      assert.equal(button.disabled,true);fireEvent.click(button);assert.equal(checks,1);
    }
    ui.rerender(React.createElement(NavigationRail,{...props,updateStatus:{version:'0.25.1',phase:'ready',nextVersion:'0.26.0'},updateReady:'0.26.0'}));
    fireEvent.click(ui.getByRole('button',{name:'새 버전 0.26.0 설치하고 다시 열기'}));
    assert.equal(installs,1);assert.equal(checks,1);
    ui.rerender(React.createElement(NavigationRail,{...props,updateStatus:{version:'0.25.1',phase:'error'}}));
    fireEvent.click(ui.getByRole('button',{name:'업데이트 다시 확인'}));assert.equal(checks,2);
    ui.rerender(React.createElement(NavigationRail,{...props,updateStatus:{version:'0.25.1',phase:'disabled'}}));
    assert.equal(ui.container.querySelector('.rail-update')===null,true);
  }finally{cleanup();}
});
