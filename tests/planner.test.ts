import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,validate} from '../src/domain';
import {readSuggestion} from '../src/modelActions';
test('model can propose changes only to shared IDs and supported fields',()=>{
 const item={...blank(),title:'가상 일정'};
 const plan=(id:string,fields:object)=>readSuggestion(JSON.stringify({message:'변경 제안',action:{op:'update',id,fields}}),[item]);
 assert.equal(plan(item.id,{done:true}).draft?.done,true);
 assert.equal(item.done,false);
 assert.equal(plan('other',{done:true}).draft,undefined);
 assert.equal(plan(item.id,{time:'26:33'}).draft,undefined);
 assert.equal(plan(item.id,{source:'other'}).draft,undefined);
});
test('dated study logs stay independent of planned day and accept legacy records',()=>{
 const item={...blank('2026-12-01'),title:'가상 독서'};
 validate([item]);validate([{...item,studyLog:{'2026-11-27':25}}]);
 assert.throws(()=>validate([{...item,studyLog:{'2026-02-31':25}}]));
 assert.throws(()=>validate([{...item,studyLog:{'2026-11-27':-5}}]));
});
