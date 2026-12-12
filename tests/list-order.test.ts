import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,validate,type Item} from '../src/domain';
import {arrangeList,compareListItems} from '../src/listOrder';
const day='2026-12-08';
const task=(title:string,date=day):Item=>({...blank(date),title,category:'프로젝트'});
test('manual list ordering survives serialization without changing times, categories, or completion',()=>{
 const a={...task('A'),time:'09:00'},b={...task('B'),time:'14:00'},c={...task('C'),done:true};
 const before=[a,b,c];const next=arrangeList(before,b.id,{date:day,beforeId:a.id});
 assert.deepEqual(next.filter(x=>!x.done).sort(compareListItems).map(x=>x.title),['B','A']);
 assert.equal(next.find(x=>x.id===b.id)?.time,'14:00');assert.equal(next.find(x=>x.id===c.id),c);
 assert.equal(before[1],b);assert.equal(b.listOrder,undefined);
 const restored:Item[]=JSON.parse(JSON.stringify(next));validate(restored);assert.deepEqual(restored.sort(compareListItems).map(x=>x.title),['B','A','C']);
 assert.equal(arrangeList(next,a.id,{date:day}),next);
});
test('moving across days preserves deadline/time and turning a dumped note into a task keeps its id',()=>{
 const due={...task('제출'),time:'16:00',duration:90,deadline:true,dueTime:'18:00',priority:'높음' as const};
 const memo={...task('아이디어',''),kind:'note' as const};
 const moved=arrangeList([due,memo],due.id,{date:'2026-12-10'})[0];
 for(const key of ['id','title','time','duration','deadline','dueTime','priority','category'] as const)assert.equal(moved[key],due[key]);
 assert.equal(moved.date,'2026-12-10');
 const captured=arrangeList([due,memo],memo.id,{date:day})[1];assert.equal(captured.id,memo.id);assert.equal(captured.kind,'task');assert.equal(captured.date,day);
 const pooled=arrangeList([captured],captured.id,{date:''})[0];assert.equal(pooled.date,'');assert.equal(pooled.time,'');assert.equal(pooled.listOrder,undefined);
});
test('inbox rejects deadlines, completed history, read-only events and invalid dates',()=>{
 const item=task('일');
 for(const x of [{...item,deadline:true},{...item,done:true},{...item,kind:'event' as const}])assert.throws(()=>arrangeList([x],x.id,{date:''}));
 const locked={...item,google:{id:'e',etag:'v1',account:'a',readOnly:true}} as Item;
 assert.throws(()=>arrangeList([locked],locked.id,{date:day}));
 assert.throws(()=>arrangeList([item],item.id,{date:'2026-02-30'}));
 assert.throws(()=>validate([{...item,listOrder:-1}]));
});
