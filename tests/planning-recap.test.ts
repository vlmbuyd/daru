import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank, validate} from '../src/domain';
import {regroup,groupLabels,groupPalette} from '../src/categoryGroups';
import {narrativeRecap,retrospective} from '../src/insights';
import {actionToDraft,modelCategories} from '../src/modelActions';
const day='2026-12-12';
test('five categories retain record identity, distinguish ceremonies and keep actual submission deadlines',()=>{
 const a={...blank(day),title:'교육 과정 수료',category:'공부',done:true,deadline:true};
 const b={...blank(day),title:'채용 지원서 제출',category:'취업',deadline:true};
 const c={...blank(day),title:'네트워크 스터디',category:'회의'};
 const next=regroup([a,b,c],{});validate(next);
 assert.equal(Object.keys(groupPalette).length,5);
 assert.deepEqual(next.map(x=>x.id),[a.id,b.id,c.id]);
 assert.deepEqual([next[0].category,next[0].kind,next[0].done,next[0].deadline],['개인 약속','event',true,false]);
 assert.equal(next[1].category,'프로젝트');assert.equal(next[1].deadline,true);assert.equal(next[2].category,'공부');
 assert.deepEqual([...modelCategories(groupLabels).keys()],Object.values(groupLabels));
});
test('recap covers sustained activity and a memorable event without claiming unfinished work',()=>{
 const rows=[{...blank(day),title:'앱 화면 개발',category:'프로젝트',done:true},
 {...blank('2026-12-11'),title:'앱 화면 개발',category:'프로젝트',done:true},
 {...blank(day),title:'영화 감상',category:'생활·식사',done:true},
 {...blank(day),title:'아직 안 한 발표',category:'공부'}];
 const text=narrativeRecap(retrospective(rows,['2026-12-11',day],day)).join(' ');
 assert.match(text,/앱 화면 개발/);assert.match(text,/여러 날/);assert.doesNotMatch(text,/\d+(?:일|건|%)/);assert.doesNotMatch(text,/꾸준히 한 일과 기억할 만한/);assert.doesNotMatch(text,/아직 안 한 발표/);
});
test('agent keeps a concise interpreted title and stores timing and done separately',()=>{
 const draft=actionToDraft({op:'create',fields:{title:'  동문   모임  ',kind:'event',date:'2026-12-11',time:'20:00',duration:180,done:true,category:'약속·이벤트'}},[],[],0,'AI',modelCategories(groupLabels));
 assert.equal(draft?.item.title,'동문 모임');assert.equal(draft?.item.done,true);assert.equal(draft?.item.time,'20:00');
 assert.equal(draft?.item.category,'개인 약속');
});
