import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ChatReply} from '../src/components/ChatReply';
import {briefingText, runAgent} from '../src/agent';
import {blank, today} from '../src/domain';

Object.assign(globalThis, {window: {}});
const render = (text: string) => JSDOM.fragment(renderToStaticMarkup(createElement(ChatReply, {text})));
const clocks = (root: DocumentFragment) => [...root.querySelectorAll('.reply-clock')].map(x => x.textContent);

test('short answers, emphasis and contiguous lists keep their reading order', () => {
  const dom = render('**오늘** 할 일이 있어요.\r\n- 오전 9:00–10:30 회의\r\n· **오후 3시 20분** 발표\n\n1. 원고 확인\n2) 자료 보내기\n다음은 18:30이에요.');
  assert.equal(dom.querySelector('strong')?.textContent, '오늘');
  assert.equal(dom.querySelectorAll('ul > li').length, 2);
  assert.equal(dom.querySelectorAll('ol > li').length, 2);
  assert.equal(dom.querySelector('li strong .reply-clock')?.textContent, '오후 3시 20분');
  assert.deepEqual(clocks(dom), ['오전 9:00', '10:30', '오후 3시 20분', '18:30']);
  assert.deepEqual(clocks(render('3시간 25:30 12:81 120:00 09:00:15 자정 24:00')), ['24:00']);
});

test('markup stays plain text and code keeps its spacing and punctuation', () => {
  const code = '  <widget>12:00</widget>\n- **강조**\n  `sample`';
  const dom = render(['<widget>그대로</widget> `오후 3시`', '```html', code, '```', '15:30에 확인해 주세요.'].join('\n'));
  assert.equal(dom.querySelector('widget'), null);
  assert.equal(dom.querySelector('p')?.textContent, '<widget>그대로</widget> 오후 3시');
  assert.equal(dom.querySelector('p code')?.textContent, '오후 3시');
  assert.equal(dom.querySelector('pre code')?.textContent, code);
  assert.deepEqual(clocks(dom), ['15:30']);
  assert.equal(dom.querySelector('strong, ul'), null);
  assert.equal(render('**끝나지 않은 문장 `그대로').textContent, '**끝나지 않은 문장 `그대로');
  assert.equal(render('```\n' + code).querySelector('pre')?.textContent, code);
});

test('a short briefing names current, next and deadline items once even with older tasks', () => {
  const date = '2026-12-09';
  const older = Array.from({length: 7}, (_, i) => ({...blank(date), time: '07:00', title: '할 일 ' + i}));
  const items = [...older, {...blank(date), time: '11:30', duration: 60, title: '팀 회의'},
    {...blank(date), time: '13:30', title: '발표 연습'},
    {...blank(date), time: '15:00', title: '자료 제출', deadline: true, dueTime: '18:45'}];
  const {text} = briefingText(items, date, 12 * 60);
  assert.equal(text.match(/팀 회의/g)?.length, 1);
  assert.equal(text.match(/발표 연습/g)?.length, 1);
  assert.equal(text.match(/자료 제출/g)?.length, 1);
  assert.match(text, /지금.*오전 11:30–오후 12:30.*팀 회의/);
  assert.match(text, /다음.*발표 연습/);
  assert.match(text, /자료 제출.*오후 6:45.*마감/);
  assert.match(text, /외 5개/);
  assert.equal(render(text).querySelectorAll('li').length, 5);
});

test('asking about a deadline shows its due time, not the time booked for work', async () => {
  const item = {...blank(today()), time: '09:00', dueTime: '17:30', deadline: true, title: '자료 전달'};
  const result = await runAgent('오늘 마감', [item], {provider: 'local', model: ''}, [], '');
  assert.deepEqual(clocks(render(result.text)), ['오후 5:30']);
  assert.equal(result.next, undefined);
});
