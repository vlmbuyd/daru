import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank, splitAtMidnight} from '../src/domain';
import {syncOvernightEdits} from '../src/series';
import {commitment, weekAhead} from '../src/reminders';
import {activityTitle} from '../src/insights';

const day = '2026-12-08';
test('linked overnight edits propagate either way and preserve independent records', () => {
  const [a,b] = splitAtMidnight({...blank(day,'23:00'), title:'원고 작성',duration:120},'next');
  const c = {...b,id:'other',continuationOf:undefined};
  const rows = [a,b,c];
  assert.deepEqual(syncOvernightEdits(rows,[{...a,title:'글쓰기'},b,c]).map(x=>x.title),['글쓰기','글쓰기','원고 작성']);
  assert.equal(syncOvernightEdits(rows,[a,{...b,title:'검토'},c])[0].title,'검토');
  assert.deepEqual(syncOvernightEdits(rows,[{...a,done:true},b,c]).map(x => x.done),[true,true,false]);
  const first = {...a,title:'영화 보기 A'};
  const second = {...c,title:'영화 이어 보기 A'};
  const edited = {...first,title:'영화 보기 B'};
  assert.equal(syncOvernightEdits([first,second],[edited,second])[1].title,'영화 이어 보기 B');
  const duplicate = {...first,id:'dup'};
  assert.equal(syncOvernightEdits([first,second,duplicate],[edited,second,duplicate])[1].title,second.title);
});
test('upcoming commitments exclude a running appointment, solo viewing and ordinary meals', () => {
  const sample = {...blank(day,'13:00'),kind:'event' as const};
  for (const title of ['영화 이어 보기','영화 보기','점심 식사','취침','스터디 준비']) assert.ok(!commitment({...sample,title}));
  const study = {...sample,title:'네트워크 스터디'};
  const meal = {...sample,title:'민지와 점심',time:'14:00'};
  assert.deepEqual(weekAhead([study,meal],day,800),[meal]);
  assert.equal(activityTitle('네트워크 공부 (1장부터 7장까지)'), '네트워크 공부');
});
