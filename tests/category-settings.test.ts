import {workspaceStorage} from '../src/workspaceStorage';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {addDays, blank, categories, categoryKey, colorOf, inMonthView, isCustomCategory, today, type Item} from '../src/domain';
import {entriesOf, summarize} from '../src/insights';
import {modelCategories} from '../src/modelActions';
import {defaultPrefs, loadPrefs, savePrefs} from '../src/prefs';
import {planInput} from '../src/commands';
import {runAgent} from '../src/agent';
import {classify} from '../src/rules';
import {toneStyle} from '../src/components/cards';

const dom = new JSDOM('<!DOCTYPE html><body></body>', {url: 'https://categories.invalid', pretendToBeVisual: true});
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, localStorage: dom.window.localStorage,
  requestAnimationFrame: dom.window.requestAnimationFrame, cancelAnimationFrame: dom.window.cancelAnimationFrame,
  Event: dom.window.Event, StorageEvent: dom.window.StorageEvent,
});
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
const React = await import('react');
const {render, cleanup, fireEvent, waitFor, within} = await import('@testing-library/react');
const {App} = await import('../src/App');
const {TodayWindow} = await import('../src/components/Popups');
const prefs = 'daru.preview.prefs.v1', records = 'daru.preview.records.v1';
const date = today();

test('new built-ins preserve existing labels, hashtags, colors and saved records across restarts', () => {
  localStorage.clear();
  const key = 'custom:' + crypto.randomUUID();
  const old = {palette:{공부:'#7392E2', 프로젝트:'#ABCDEF', [key]:'#813551'}, categoryLabels:{프로젝트:'개인 약속', [key]:'회의'}};
  const raw = JSON.stringify([{...blank(date), title:'팀 회의', category:key}]);
  localStorage.setItem(records, raw);
  localStorage.setItem(prefs, JSON.stringify(old));
  const loaded = loadPrefs();
  assert.equal(loaded.palette.공부, categories.공부);
  assert.equal(loaded.palette.프로젝트, '#ABCDEF');
  assert.equal(loaded.palette[key], '#813551');
  assert.equal(loaded.categoryLabels[key], '회의');
  assert.equal(loaded.categoryLabels.프로젝트, '개인 약속');
  const allowed = modelCategories(loaded.categoryLabels);
  assert.equal(allowed.get('회의'), key);
  assert.equal(allowed.get('개인 약속'), '프로젝트');
  assert.equal(allowed.get('회의 (기본)'), '회의');
  assert.equal(allowed.get('개인 약속 (기본)'), '개인 약속');
  const tagged = planInput([], '내일 팀 미팅 #회의\n내일 점심 #개인약속');
  assert.ok(tagged.type === 'drafts');
  assert.deepEqual(tagged.drafts.map(d => d.item.category), [key, '프로젝트']);
  loaded.palette.공부 = '#7392E2';
  savePrefs(loaded);
  assert.deepEqual(loadPrefs(), loaded);
  assert.equal(localStorage.getItem(records), raw);
});

test('explicit labels win over automatic categories and only meetings count as focus time', () => {
  localStorage.clear();
  const input = planInput([], '팀 회의 #개인약속\n점심 #개인 약속\n고객 만남 #회의\n팀 미팅 #미분류\n점심 식사');
  assert.ok(input.type === 'drafts');
  assert.deepEqual(input.drafts.map(d => [d.item.title, d.item.category]), [
    ['팀 회의','개인 약속'], ['점심','개인 약속'], ['고객 만남','회의'], ['팀 미팅','미분류'], ['점심 식사','생활·식사'],
  ]);
  const items = [1, 2, 4].map(i => ({...input.drafts[i].item, date, time:'12:00', duration:45, done:true}));
  assert.deepEqual(items.map(inMonthView), [true, true, false]);
  assert.deepEqual(summarize(entriesOf(items), [date], date).byCategory, {회의:45});
  assert.equal(new Set(items.map(x => colorOf(x))).size, 3);
});

test('migrate the old meal color once, keep deliberate custom colors and give daily entries the same tone', () => {
  localStorage.clear();
  localStorage.setItem(prefs, JSON.stringify({palette: {'생활·식사': '#D59C66', 공부: '#135790'}}));
  const migrated = loadPrefs();
  assert.equal(migrated.palette['생활·식사'], categories['생활·식사']);
  assert.equal(migrated.palette.공부, '#135790');
  migrated.palette['생활·식사'] = '#D59C66';
  assert.equal(savePrefs(migrated), true);
  assert.equal(loadPrefs().palette['생활·식사'], '#D59C66');
  const base = {...blank(date), category: '공부'};
  // Every category and routine shares one tone recipe, so nothing reads duller than the rest.
  assert.deepEqual(toneStyle(base, migrated.palette), toneStyle({...base, routine: true}, migrated.palette));
  assert.equal(colorOf({...base, color: '#85aacc'}, migrated.palette), '#85aacc');
  assert.equal(colorOf({...base, category: '생활'}, migrated.palette), '#D59C66');
});

test('failed preference writes keep the chosen hashtag usable without replacing the saved preferences', () => {
  localStorage.clear();
  const before = defaultPrefs();
  savePrefs(before);
  const store = workspaceStorage.setItem;
  try {
    workspaceStorage.setItem = () => {throw new Error('quota');};
    assert.equal(savePrefs({...before, categoryLabels: {공부: '예습'}}), false);
    const plan = planInput([], '오늘 복습 #예습');
    assert.ok(plan.type === 'drafts');
    assert.equal(plan.drafts[0].item.category, '공부');
  } finally {
    workspaceStorage.setItem = store;
    assert.deepEqual(loadPrefs(), before);
    savePrefs(before);
  }
});

test('the separate today window follows palette changes from the main window', async () => {
  localStorage.clear();
  localStorage.setItem(records, JSON.stringify([{...blank(date, '14:00'), title: '원고 검토', category: '프로젝트'}]));
  const current = defaultPrefs();
  savePrefs(current);
  const ui = render(React.createElement(TodayWindow));
  try {
    const button = await ui.findByRole('button', {name: '원고 검토 플롭에서 열기'});
    const row = button.closest('li')!;
    assert.equal(row.style.getPropertyValue('--c'), categories.프로젝트);
    savePrefs({...current, palette: {...current.palette, 프로젝트: '#678910'}});
    fireEvent(window, new StorageEvent('storage', {key: prefs}));
    assert.equal(row.style.getPropertyValue('--c'), '#678910');
  } finally { cleanup(); }
});

test('subscription models use the exact display names offered in this turn, never a deleted or invented category', async () => {
  localStorage.clear();
  const key = 'custom:' + crypto.randomUUID();
  const custom = {...defaultPrefs(), palette: {...categories, [key]: '#286788'}, categoryLabels: {공부: '개인 공부', [key]: '독서'}};
  savePrefs(custom);
  const item = {...blank(date), title: '가상독서모임 발표', category: key};
  const items = [item, {...item, id: crypto.randomUUID(), title: '가상독서모임 준비'}];
  assert.equal(classify('가상독서모임', items), key);
  let replyCategory = '개인 공부', removeBeforeReply = false;
  const requests: string[] = [];
  window.daru = {askAgent: async (_provider: string, messages: {content: string}[]) => {
    requests.push(messages.at(-1)!.content);
    if (removeBeforeReply) savePrefs(defaultPrefs());
    return JSON.stringify({message: '분류 변경', actions: [{op: 'update', id: item.id, fields: {category: replyCategory}}]});
  }} as unknown as NonNullable<Window['daru']>;
  const ask = (provider: 'chatgpt' | 'claude') => runAgent('분류 변경', items, {provider, model: 'test'}, []);
  try {
    const renamed = await ask('chatgpt');
    assert.equal(renamed.next?.[0].category, '공부');
    assert.match(renamed.changes![0], /개인 공부/);
    const request = JSON.parse(requests[0]);
    assert.equal(request.records[0].category, '독서');
    assert.ok(request.category_options.includes('개인 공부'));
    assert.ok(request.category_options.includes('개인 약속'));
    assert.ok(request.category_options.includes('회의'));
    assert.ok(request.category_options.includes('독서'));
    assert.ok(!requests[0].includes(key));
    replyCategory = '독서';
    assert.equal((await ask('claude')).next?.[0].category, key);
    for (const invalid of ['공부', '없는 분류', key, 'constructor']) {
      replyCategory = invalid;
      assert.equal((await ask('chatgpt')).next, undefined);
    }
    replyCategory = '독서';
    removeBeforeReply = true;
    assert.equal((await ask('claude')).next, undefined);
    assert.notEqual(classify('가상독서모임', items), key);
  } finally {
    delete window.daru;
    savePrefs(defaultPrefs());
  }
});

test('editing and deleting categories updates the schedule, month, statistics, filters and chat after restart', async () => {
  localStorage.clear();
  const item: Item = {...blank(date, '15:00'), kind: 'task', title: '복습', category: '공부', done: true, monthly: true};
  const extra: Item = {...blank(addDays(date, 1)), title: '새 메모 정리', category: '프로젝트'};
  const upcoming: Item = {...blank(addDays(date, 2)), title: '다음 강의', category: '공부'};
  localStorage.setItem(records, JSON.stringify([item, extra, upcoming, {...blank(date), title: '오늘 스터디'}]));
  const initial = defaultPrefs();
  savePrefs({...initial, panelOpen: true, panelView: 'upcoming', sound: false, morning: {...initial.morning, enabled: false}});
  let ui = render(React.createElement(App));
  const click = (name: string) => fireEvent.click(ui.getByRole('button', {name}));
  const change = (label: string, value: string) => fireEvent.change(ui.getByLabelText(label), {target: {value}});
  const card = (selector = '.ev') => ui.container.querySelector<HTMLElement>(selector + '[data-item-id="' + item.id + '"]');
  const ready = () => waitFor(() => assert.ok(card()));
  const color = (selector?: string) => card(selector)?.style.getPropertyValue('--c-bd');
  const assigned = () => (JSON.parse(localStorage.getItem(records)!) as Item[]).find(x => x.id === item.id)!;
  const checkChat = (tag: string, key: string) => {
    const plan = planInput([], '오늘 15시 강의 #' + tag);
    assert.ok(plan.type === 'drafts');
    assert.equal(plan.drafts[0].item.category, key);
    assert.equal(plan.drafts[0].item.title, '강의');
  };
  try {
    await ready();
    click('설정');
    click('학습·성장 분류 수정');
    change('분류 이름', '개인 공부');
    change('학습·성장 색', '#123456');
    change('학습·성장 색', '#654321');
    assert.equal(loadPrefs().palette.공부, categories.공부, 'color picker previews are not history entries');
    click('저장');
    assert.equal(loadPrefs().palette.공부, '#654321');
    assert.equal(assigned().category, '공부');
    checkChat('개인공부', '공부');
    click('분류 추가');
    change('분류 이름', '개인공부');
    assert.match(ui.getByRole('alert').textContent!, /이미/);
    change('분류 이름', '독서');
    change('새 분류 색', '#123456');
    click('저장');
    const key = Object.keys(loadPrefs().palette).find(isCustomCategory)!;
    assert.ok(key);
    checkChat('독서', key);
    click('내 할 일');
    await ready();
    assert.equal(color(), '#654321');
    const filters = within(ui.getByRole('complementary', {name: '할 일 패널'}));
    assert.ok(filters.getByRole('button', {name: '개인 공부'}));
    assert.equal(filters.queryByText('오늘 스터디'), null);
    assert.ok(filters.getByText('다음 강의'));
    change('보기', 'month');
    assert.equal(color('.m-entry'), '#654321');
    fireEvent.click(card('.m-entry')!.querySelector<HTMLButtonElement>('button[aria-label="복습 수정"]')!);
    const editor = within(ui.getByRole('dialog'));
    assert.equal(editor.getByRole('radio', {name: '개인 공부'}).getAttribute('aria-checked'), 'true');
    fireEvent.click(editor.getByRole('radio', {name: '독서'}));
    fireEvent.click(editor.getByRole('button', {name: '더보기'}));
    fireEvent.change(editor.getByLabelText('이 항목 색'), {target: {value: '#aabbcc'}});
    assert.ok(editor.getByText(/따로 지정한 색을 써요/));
    fireEvent.click(editor.getByRole('button', {name: '분류 색으로'}));
    fireEvent.click(editor.getByRole('button', {name: /^(저장|완료)$/}));
    await waitFor(() => assert.equal(assigned().category, key));
    assert.equal(color('.m-entry'), '#123456');
    cleanup();
    ui = render(React.createElement(App));
    await ready();
    assert.equal(color(), '#123456');
    click('통계');
    const legend = () => ui.container.querySelector('.st-legend')!;
    assert.equal(legend().textContent, '독서');
    assert.equal(legend().querySelector('i')!.style.background, 'rgb(18, 52, 86)');
    click('설정');
    click('독서 분류 수정');
    change('분류 이름', '책 읽기');
    click('저장');
    assert.equal(loadPrefs().categoryLabels[key], '책 읽기');
    click('책 읽기 분류 수정');
    click('분류 지우기');
    assert.match(ui.getByRole('group', {name: '분류 삭제 확인'}).textContent!, /1개/);
    click('분류 지우기');
    assert.equal(categoryKey(assigned().category, loadPrefs().palette), '미분류');
    assert.equal(assigned().title, item.title);
    click('통계');
    assert.equal(legend().textContent, '미분류');
    fireEvent.keyDown(document.body, {key: 'z', code: 'KeyZ', ctrlKey: true});
    await waitFor(() => assert.equal(legend().textContent, '책 읽기'));
  } finally {
    cleanup();
  }
});

test('a color set and every name change at once, and colors picked on single items can follow the categories', async () => {
  localStorage.clear();
  const own = {...blank(date, '09:00'), title:'따로 칠한 일정', category:'공부', color:'#123456'};
  localStorage.setItem(records, JSON.stringify([own]));
  localStorage.setItem(prefs, JSON.stringify({panelOpen:false, sound:false, morning:{enabled:false}}));
  const {CategorySettings, themes, themePalette} = await import('../src/components/CategorySettings');
  const start = defaultPrefs().palette;
  let saved: {palette: Record<string,string>; labels: Record<string,string>} | undefined;
  let items: Item[] | undefined;
  const ui = render(React.createElement(CategorySettings, {items:[own], palette:start, labels:{}, busy:false,
    onSave: (palette, labels) => { saved = {palette, labels}; }, onItems: async next => { items = next; return true; }}));
  try {
    fireEvent.click(ui.getByRole('button', {name:/한 번에 편집/}));
    const bulk = within(ui.getByRole('group', {name:'분류 한 번에 편집'}));
    fireEvent.click(bulk.getByRole('button', {name:/파스텔/}));
    assert.equal(bulk.getByRole('button', {name:/파스텔/}).getAttribute('aria-pressed'), 'true');
    fireEvent.change(bulk.getByLabelText('프로젝트 이름'), {target:{value:'공부'}});
    assert.equal(bulk.getAllByRole('alert').length, 2);
    assert.ok((bulk.getByRole('button', {name:'모두 저장'}) as HTMLButtonElement).disabled);
    fireEvent.change(bulk.getByLabelText('프로젝트 이름'), {target:{value:'구직'}});
    fireEvent.click(bulk.getByLabelText(/따로 고른 색 1개/));
    fireEvent.click(bulk.getByRole('button', {name:'모두 저장'}));
    await waitFor(() => assert.ok(saved));
    const pastel = themePalette(start, themes.find(t => t.name === '파스텔')!);
    assert.deepEqual(saved!.palette, pastel);
    assert.equal(saved!.palette.미분류, categories.미분류);
    assert.deepEqual(saved!.labels, {프로젝트:'구직'});
    assert.equal(items![0].color, undefined);
    assert.equal(colorOf(items![0], saved!.palette), pastel.공부);
  } finally { cleanup(); }
});

test('opening a dropdown scrolls only its own menu, never the schedule around it', async () => {
  const {Select} = await import('../src/components/Select');
  const calls: Element[] = [];
  const proto = dom.window.HTMLElement.prototype;
  const original = proto.scrollIntoView;
  proto.scrollIntoView = function (this: Element) { calls.push(this); };
  const ui = render(React.createElement(Select, {'aria-label': '보기', value: 'x', onChange: () => {}},
    ...['하루', '5일', '주간', '월간', '연간'].map(v => React.createElement('option', {key: v, value: v === '5일' ? 'x' : v}, v))));
  try {
    fireEvent.click(ui.getByRole('button', {name: /보기/}));
    assert.ok(ui.getByRole('listbox'));
    fireEvent.keyDown(ui.getByRole('listbox'), {key: 'ArrowDown'});
    assert.equal(calls.length, 0);
  } finally { ui.unmount(); proto.scrollIntoView = original; }
});
