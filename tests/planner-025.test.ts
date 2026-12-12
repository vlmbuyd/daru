import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank} from '../src/domain';
import {canPlanItem} from '../src/components/ChatPlanner';
import {readRecap,recapParagraphs,recapEvidence} from '../src/components/RecapNarrative';
import {cloudMessages} from '../src/cloud/messages';
const day='2026-12-12';
test('planning does not reschedule deadlines, fixed events, future work, completed or synced read-only items',()=>{
 const task={...blank('2026-12-10'),title:'정리'};
 assert.equal(canPlanItem(task,day),true);
 assert.equal(canPlanItem({...task,date:'',kind:'note'},day),true);
 for(const item of [{...task,deadline:true},{...task,kind:'event' as const},{...task,date:'2026-12-15'},{...task,done:true},{...task,routine:true}]) assert.equal(canPlanItem(item,day),false);
});
test('recap preserves paragraph output and keeps unfinished evidence distinct from accomplishments',()=>{
 const prose=readRecap(JSON.stringify({paragraphs:['프로젝트를 마무리했어요.','전시도 다녀왔어요.'],actions:[{op:'delete'}]}));
 assert.deepEqual(recapParagraphs(prose),['프로젝트를 마무리했어요.','전시도 다녀왔어요.']);
 const block='프로젝트의 화면을 다듬으며 여러 차례 새로운 구성을 시험해 보았어요. '.repeat(8);
 assert.equal(recapParagraphs(block).length,4);
 const data=recapEvidence([{...blank(day),done:true,title:'발표'},{...blank(day),title:'자료 정리'},{...blank('2026-12-15'),title:'미래 작업'}],[day,'2026-12-15'],day,{}, {},'month');
 assert.equal(data.total.activities.length,1);
 assert.deepEqual(data.open_work.map(x=>x.title),['자료 정리']);
});
test('Korean cloud context fits byte limit, retains original instructions and latest lookup as valid JSON',()=>{
 const original={request:'8월 활동을 요약해 줘',now:day,records:Array.from({length:150},(_,i)=>({id:String(i),title:'한글로 작성한 긴 기록 '.repeat(30)}))};
 const lookup={lookup_results:[{records:Array.from({length:150},(_,i)=>({id:'new'+i,title:'조회된 주요 활동 '.repeat(40)}))}],note:'last lookup'};
 const history=[{role:'user',content:'오래된 대화 '.repeat(2000)},{role:'user',content:JSON.stringify(original)},{role:'assistant',content:'lookup one'},{role:'user',content:JSON.stringify(lookup)},{role:'assistant',content:'lookup two'},{role:'user',content:JSON.stringify(lookup)}];
 const result=cloudMessages(history);
 assert.ok(new TextEncoder().encode(JSON.stringify({messages:result})).length<=90_000);
 assert.equal(JSON.parse(result[0].content).request,original.request);
 assert.equal(JSON.parse(result.at(-1)!.content).note,'last lookup');
 assert.ok(JSON.parse(result.at(-1)!.content).lookup_results[0].records.length>0);
 assert.equal(history[1].content,JSON.stringify(original),'does not mutate the source history');
});
