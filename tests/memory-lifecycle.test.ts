import {test} from 'node:test';
import assert from 'node:assert/strict';
import {addMemory,cleanProfile,emptyProfile,learnFacts,profileForAgent,retireMemories} from '../src/profile';
import {blank} from '../src/domain';
import {readSuggestion} from '../src/modelActions';
test('old category commands are retained in archive and never sent to an agent',()=>{
 const p=cleanProfile({...emptyProfile(),memory:[{id:'a',text:'발표 검수는 공부가 아니라 프로젝트로 분류하기 원함',source:'me',at:''},{id:'b',text:'오전에 집중이 잘 돼요',source:'me',at:''}]});
 assert.equal(p.memory[0].archived,'instruction');assert.equal(p.memory.length,2);
 assert.deepEqual(profileForAgent(p).about_me,['오전에 집중이 잘 돼요']);
 assert.equal(addMemory(p,'일정을 내일로 옮겨 줘'),p);
 assert.equal(readSuggestion('{"message":"변경했어요","remember":"발표를 프로젝트로 분류"}',[]).remember,undefined);
});
test('commitments retire only with matching explicit completion or an end date',()=>{
 let p=addMemory(emptyProfile(),{text:'네트워크 스터디에 매주 참여해요',kind:'commitment',topic:'네트워크 스터디'},'conversation');
 p.memory[0].at='2026-11-01T00:00:00Z';
 const ended={...blank('2026-12-01'),title:'네트워크 스터디 종료',done:true};
 assert.equal(retireMemories(p,[{...ended,done:false}],'2026-12-12'),p);
 assert.equal(retireMemories(p,[{...ended,title:'다른 스터디 종료'}],'2026-12-12'),p);
 assert.equal(retireMemories(p,[],'2026-12-12'),p,'missing records are not proof of ending');
 const next=retireMemories(p,[ended],'2026-12-12');assert.equal(next.memory[0].archived,'ended');assert.equal(profileForAgent(next).about_me.length,0);
 const dated=addMemory(emptyProfile(),{text:'독서 모임에 참여해요',kind:'commitment',until:'2026-12-11'});
 assert.equal(retireMemories(dated,[],'2026-12-12').memory[0].archived,'ended');
});
test('one focus record and unfinished meal plans do not become personal habits',()=>{
 const items=[{...blank('2026-12-12','09:00'),title:'프로젝트 개발',duration:60,done:true,category:'프로젝트'}];
 assert.ok(!learnFacts(items,'2026-12-12').some(x=>x.key==='focus-weekday'||x.key==='focus-peak'));
});
