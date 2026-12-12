import {test} from 'node:test';
import assert from 'node:assert/strict';
import {addDays, blank, type Item} from '../src/domain';
import {addMemory, cleanProfile, describeSchedule, dueSlot, emptyProfile, learnFacts, nextRun, profileForAgent, refreshMemory, routineNotice, type Routine} from '../src/profile';

const NOW = '2026-12-09'; // Wednesday
const r = (x: Partial<Routine>): Routine => ({id: 'r', title: '루틴', on: true, repeat: 'daily', time: '08:00', action: 'brief', notify: true, ...x});

test('routines run once per slot, catch up for a while, and respect days and pauses', () => {
  assert.equal(dueSlot(r({}), NOW, 7 * 60 + 59), undefined, 'not before its time');
  assert.equal(dueSlot(r({}), NOW, 8 * 60 + 5), `${NOW} 08:00`);
  assert.equal(dueSlot(r({lastRun: `${NOW} 08:00`}), NOW, 8 * 60 + 5), undefined, 'not twice');
  assert.equal(dueSlot(r({}), NOW, 12 * 60), undefined, 'too late to catch up');
  assert.equal(dueSlot(r({on: false}), NOW, 8 * 60), undefined);
  assert.equal(dueSlot(r({repeat: 'weekly', days: [0]}), NOW, 8 * 60), undefined, 'Sunday only');
  assert.equal(dueSlot(r({repeat: 'weekly', days: [3]}), NOW, 8 * 60), `${NOW} 08:00`);
  const every = r({repeat: 'interval', time: '06:30', every: 5, until: '21:30'});
  assert.equal(dueSlot(every, NOW, 11 * 60 + 40), `${NOW} 11:30`);
  assert.equal(nextRun(every, NOW, 11 * 60 + 40), `${NOW} 16:30`);
  assert.equal(nextRun(r({repeat: 'weekly', days: [0], time: '20:00'}), NOW, 0), '2026-12-13 20:00');
  assert.equal(describeSchedule(every), '매 5시간, 오전 6:30 – 오후 9:30');
  assert.equal(describeSchedule(r({repeat: 'weekly', days: [1, 2, 3, 4, 5]})), '평일 오전 8:00');
});

test('profile cleaning keeps good data and drops the rest', () => {
  const p = cleanProfile({memory: [{text: '  오전에 집중이 잘 돼요 ', source: 'me'}, {text: 'x', source: 'hack'}],
    routines: [r({}), {title: 'bad', time: '25:00', repeat: 'daily', action: 'brief'}, r({id: 'w', repeat: 'weekly', days: [9, 1, 1]})]});
  assert.deepEqual(p.memory.map(m => m.text), ['오전에 집중이 잘 돼요']);
  assert.deepEqual(p.routines.map(x => x.id), ['r', 'w', 'sleep-check', 'week-ahead']);
  assert.deepEqual(p.routines[1].days, [1]);
  assert.equal(cleanProfile(undefined).routines.length, emptyProfile().routines.length, 'defaults when empty');
});

test('memory learns from records, keeps what the person wrote, and forgets on request', () => {
  const items: Item[] = [];
  for (let i = 1; i <= 20; i++) {
    const d = addDays(NOW, -i);
    items.push({...blank(d), title: '[미션] 장바구니', kind: 'task', time: '10:00', duration: 120, done: true, category: '공부'});
    items.push({...blank(d), title: '취침', kind: 'event', time: '01:00', duration: 420, done: true, category: '생활·식사', routine: true});
    items.push({...blank(d), title: '점심', kind: 'event', time: '12:30', duration: 60, done: true, category: '생활·식사'});
  }
  const facts = learnFacts(items, NOW);
  const text = facts.map(f => f.text).join('\n');
  assert.match(text, /오전 10시–오후 2시에 집중 기록이 가장 많/);
  assert.match(text, /미션/);
  assert.match(text, /오전 1시쯤 잠들어요/);
  assert.match(text, /점심은 보통 오후 12시 30분/);

  let p = addMemory(emptyProfile(), '평일 오전엔 알고리즘');
  p = refreshMemory({...p, hidden: ['sleep']}, items, NOW);
  assert.ok(p.memory.some(m => m.source === 'me'));
  assert.ok(!p.memory.some(m => m.id === 'auto:sleep'), 'forgotten facts stay forgotten');
  assert.equal(p.learnedAt, NOW);
  const forAgent = profileForAgent(p);
  assert.ok(forAgent.about_me.includes('평일 오전엔 알고리즘'));
  assert.ok(forAgent.routines.some(x => x.includes('오늘 할 일 브리핑')));
  assert.match(routineNotice(r({action: 'backlog', title: '마무리'}), [], NOW, 22 * 60).body, /모두 끝냈어요/);
});
