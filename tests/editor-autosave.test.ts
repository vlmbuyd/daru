import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {defaultPrefs, loadPrefs} from '../src/prefs';
import {blank, categoryLabel, isCategoryIcon, type Item} from '../src/domain';
import {applyCategoryOps} from '../src/categoryOps';
import {iconPath, iconText} from '../src/lineIcons';

const dom = new JSDOM('<body></body>', {url: 'https://autosave.invalid', pretendToBeVisual: true});
Object.assign(globalThis, {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
  localStorage: dom.window.localStorage, Event: dom.window.Event});
dom.window.matchMedia = (() => ({matches: true})) as unknown as typeof dom.window.matchMedia;
const React = await import('react');
const {render, fireEvent, cleanup, waitFor} = await import('@testing-library/react');
const {Editor} = await import('../src/components/Editor');
const {toneStyle} = await import('../src/components/cards');

function mount(item: Item, isNew = false) {
  const saved: Item[] = [];
  let closed = 0, managed = 0;
  const {palette, categoryLabels} = defaultPrefs();
  const ui = render(React.createElement(Editor, {draft: item, isNew, items: [item], palette, categoryLabels, warnings: [], busy: false,
    onSave: (next: Item) => { saved.push(next); }, onDelete: () => {}, onClose: () => { closed++; }, onManageCategories: () => { managed++; }}));
  return {ui, saved, closed: () => closed, managed: () => managed};
}
const meeting = {...blank('2026-12-11', '09:00'), title: '플롭 앱 개선', category: '프로젝트'};

test('an existing item saves what changed when the window closes, and 되돌리기 leaves it as it was', async () => {
  try {
    const first = mount(meeting);
    assert.equal(first.ui.queryByRole('button', {name: '취소'}), null);
    assert.ok(first.ui.getByRole('button', {name: '완료'}));
    fireEvent.click(first.ui.getByRole('radio', {name: /약속·이벤트/}));
    assert.match(first.ui.container.querySelector('.ed-autosave')!.textContent!, /닫으면 저장/);
    fireEvent.keyDown(first.ui.getByRole('dialog'), {key: 'Escape'});
    assert.equal(first.saved.length, 1);
    assert.equal(first.saved[0].category, '개인 약속');
    cleanup();

    const second = mount(meeting);
    fireEvent.click(second.ui.getByRole('radio', {name: /약속·이벤트/}));
    fireEvent.click(second.ui.getByRole('button', {name: '되돌리기'}));
    await waitFor(() => assert.equal(second.closed(), 1));
    assert.equal(second.saved.length, 0);
    cleanup();

    const untouched = mount(meeting);
    fireEvent.click(untouched.ui.getByRole('button', {name: '닫기'}));
    await waitFor(() => assert.equal(untouched.closed(), 1));
    assert.equal(untouched.saved.length, 0, 'closing without changes saves nothing');
    fireEvent.click(untouched.ui.getByRole('button', {name: '분류 편집'}));
    assert.equal(untouched.managed(), 1);
    cleanup();

    const fresh = mount({...meeting, title: '새 일정'}, true);
    fireEvent.click(fresh.ui.getByRole('button', {name: '취소'}));
    await waitFor(() => assert.equal(fresh.closed(), 1));
    assert.equal(fresh.saved.length, 0, 'a new item still waits for 저장');
  } finally { cleanup(); }
});

test('the editor no longer shows 목록 and 태그', () => {
  try {
    const {ui} = mount(meeting);
    fireEvent.click(ui.getByRole('button', {name: '더보기'}));
    assert.equal(ui.queryByLabelText('목록'), null);
    assert.equal(ui.queryByLabelText('태그'), null);
  } finally { cleanup(); }
});

test('생활·식사 shows as 생활 unless a category already took that name', () => {
  assert.equal(categoryLabel('생활·식사'), '생활');
  assert.equal(categoryLabel('생활·식사', {'생활·식사': '일상'}), '일상');
  localStorage.setItem('daru.preview.prefs.v1', JSON.stringify({palette: {...defaultPrefs().palette, 'custom:11111111-1111-4111-8111-111111111111': '#123456'},
    categoryLabels: {'custom:11111111-1111-4111-8111-111111111111': '생활'}}));
  assert.equal(loadPrefs().categoryLabels['생활·식사'], '생활·식사');
  localStorage.clear();
});

test('category icons: built-in line icons, emoji and safe drawn paths', () => {
  assert.ok(isCategoryIcon('line:coffee'));
  assert.ok(isCategoryIcon('☕'));
  assert.ok(isCategoryIcon('svg:M4 12h16 M12 4v16'));
  for (const bad of ['svg:<script>', 'svg:M4 4" onload="x', 'svg:url(#a)', 'line:Coffee!', 'svg:' + 'M1 1'.repeat(400)]) assert.equal(isCategoryIcon(bad), false, bad);
  assert.equal(iconPath('line:coffee')?.startsWith('M'), true);
  assert.equal(iconText('svg:M4 12h16'), '새로 그린 아이콘');
  const set = {palette: defaultPrefs().palette, categoryLabels: {}, categoryIcons: {}};
  assert.ok('error' in applyCategoryOps(set, [{op: 'update', name: '프로젝트', icon: 'line:nothing'}]));
  const drawn = applyCategoryOps(set, [{op: 'update', name: '프로젝트', icon: 'svg:M5 5h14v10H5z'}]);
  assert.ok(!('error' in drawn) && drawn.set.categoryIcons.프로젝트 === 'svg:M5 5h14v10H5z');
});

test('sleep and meals take the quiet theme colors', () => {
  const lunch = {...blank('2026-12-11', '12:00'), title: '점심 식사', category: '생활·식사'};
  assert.equal((toneStyle(lunch, defaultPrefs().palette) as Record<string, string>)['--c-bg'], 'var(--routine-bg)');
  assert.notEqual((toneStyle({...lunch, color: '#123456'}, defaultPrefs().palette) as Record<string, string>)['--c-bg'], 'var(--routine-bg)');
  assert.notEqual((toneStyle(meeting, defaultPrefs().palette) as Record<string, string>)['--c-bg'], 'var(--routine-bg)');
});

test('AI drawing asks the connected model for one path and keeps only a safe icon', async () => {
  const {drawIcon} = await import('../src/iconDraw');
  const w = window as unknown as {daru?: unknown};
  try {
    assert.match((await drawIcon('커피챗') as {error: string}).error, /ChatGPT나 Claude/);
    localStorage.setItem('daru.agent.choice', JSON.stringify({provider: 'claude', model: 'm'}));
    let asked = '';
    w.daru = {askAgent: async (_p: string, history: {content: string}[]) => { asked = history[0].content;
      return JSON.stringify({message: '그렸어요', categories: [{op: 'update', name: '커피챗', icon: 'svg:M5 9h11v5a5 5 0 0 1-11 0z'}]}); }};
    assert.deepEqual(await drawIcon('커피챗'), {icon: 'svg:M5 9h11v5a5 5 0 0 1-11 0z'});
    assert.match(JSON.parse(asked).request, /커피챗/);
    w.daru = {askAgent: async () => JSON.stringify({message: 'x', categories: [{op: 'update', name: '커피챗', icon: 'svg:<path onload=x>'}]})};
    assert.ok('error' in await drawIcon('커피챗'));
  } finally { delete w.daru; localStorage.clear(); }
});
