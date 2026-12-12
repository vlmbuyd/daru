import{test}from'node:test';import assert from'node:assert/strict';import{blank,changeTime,monthDates,monthShift,inMonthView}from'../src/domain';
test('15 minute snap, start resize preserves end, end resize preserves start',()=>{const x={...blank('2026-12-31','10:00'),title:'샘플',duration:120};const moved=changeTime(x,'move','2027-01-01',617);assert.equal(moved.time,'10:15');assert.equal(moved.date,'2027-01-01');const a=changeTime(x,'resize-start',x.date,630);assert.equal(a.time,'10:30');assert.equal(a.duration,90);const b=changeTime(a,'resize',x.date,735);assert.equal(b.time,'10:30');assert.equal(b.duration,105);assert.throws(()=>changeTime(x,'resize-start',x.date,720));assert.throws(()=>changeTime(x,'resize',x.date,590));});
test('month navigation and six-week calendar cover leap and year boundaries',()=>{assert.equal(monthShift('2026-12',1),'2027-01');assert.equal(monthShift('2027-01',-1),'2026-12');assert.ok(monthDates('2028-02').includes('2028-02-29'));assert.equal(monthDates('2026-11').length,42);assert.equal(new Date(monthDates('2026-11')[0]+'T12:00:00Z').getUTCDay(),0);});
test('monthly selection hides ordinary tasks and routines without deleting data',()=>{const task={...blank(),title:'샘플'};assert.equal(inMonthView(task),false);assert.equal(inMonthView({...task,kind:'event'}),true);assert.equal(inMonthView({...task,kind:'event',routine:true}),false);assert.equal(inMonthView({...task,routine:true,monthly:true}),true);assert.equal(inMonthView({...task,priority:'높음'}),true);assert.equal(inMonthView({...task,priority:'높음',monthly:false}),false);});
import{quickCommand}from'../src/commands';
test('quick commands use actual records and ambiguous requests never write',()=>{const a=quickCommand([],'샘플 작업');assert.equal(a.items.length,1);const b=quickCommand(a.items,'수정 샘플 작업 => 샘플 변경');assert.equal(b.items[0].title,'샘플 변경');const c=quickCommand(b.items,'완료 샘플 변경');assert.equal(c.items[0].done,true);assert.equal(quickCommand(c.items,'되돌리기 샘플 변경').items[0].done,false);assert.equal(quickCommand(c.items,'내일 3시 회의').changed,false);assert.equal(quickCommand(c.items,'목록').changed,false);});

import {makeScale} from '../src/timeline';
test('cards starting at midnight stay below the folded band',()=>{
 const scale=makeScale(56,{start:0,end:7,folded:true});
 assert.deepEqual(scale.visible(0,450),{start:420,end:450});
 assert.equal(scale.visible(0,420),null);
 assert.equal(scale.y(scale.visible(0,450)!.start),scale.y(420));
 const middle=makeScale(56,{start:2,end:7,folded:true});
 assert.deepEqual(middle.visible(60,420),{start:60,end:120});
});
