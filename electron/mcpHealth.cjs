const {spawn} = require('node:child_process');
function checkMcp({command,args,env,timeout=5000}) {
  return new Promise(resolve=>{
    let done=false,buffer='';
    const child=spawn(command,args,{env:{...process.env,...env},stdio:['pipe','pipe','pipe']});
    const finish=value=>{if(done)return;done=true;clearTimeout(timer);child.kill();resolve(value);};
    const timer=setTimeout(()=>finish({ok:false,message:'로컬 MCP 서버가 응답하지 않아요.'}),timeout);
    child.on('error',()=>finish({ok:false,message:'로컬 MCP 서버를 실행하지 못했어요.'}));
    child.on('close',()=>finish({ok:false,message:'로컬 MCP 서버가 연결을 종료했어요.'}));
    child.stdin.on('error',()=>{});child.stderr.resume();
    child.stdout.on('data',chunk=>{
      buffer+=chunk;if(buffer.length>128000)return finish({ok:false,message:'서버 응답을 읽지 못했어요.'});
      let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);let m;try{m=JSON.parse(line);}catch{continue;}
        if(m.id===1&&m.result){child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/list'})+'\n');}
        if(m.id===2){const tools=m.result?.tools;if(Array.isArray(tools)&&tools.some(t=>t.name==='daru_list'))finish({ok:true,tools:tools.length});else finish({ok:false,message:'플롭 도구 목록을 확인하지 못했어요.'});}
      }
    });
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'plop 연결 확인',version:'1'}}})+'\n');
  });
}
module.exports={checkMcp};
