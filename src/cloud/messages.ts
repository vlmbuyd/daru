type Message = {role: string; content: string};
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
/** Preserve the original request and newest lookup. Bound UTF-8 bytes, not Korean character count. */
export function cloudMessages(history: Message[]) {
  let messages=history.map(m=>({...m}));
  const original=messages.findIndex(m=>{try{return typeof JSON.parse(m.content).request==='string';}catch{return false;}});
  if(original>0 && (bytes({messages})>90_000 || messages.length>16)) messages=messages.slice(original);
  // Older conversation can be dropped, but never remove the original request or newest lookup pair.
  while(messages.length>3 && (bytes({messages})>90_000 || messages.length>16)) messages.splice(1,2);
  while(bytes({messages})>90_000) {
    let shortened=false;
    for(const message of messages) {
      try {
        const data=JSON.parse(message.content);
        for(const rows of [data.records,data.history,...(Array.isArray(data.lookup_results)?data.lookup_results.map((r:{records?:unknown[]})=>r.records):[])]) {
          if(Array.isArray(rows)&&rows.length>1){rows.splice(Math.max(1,Math.floor(rows.length*.65)));shortened=true;}
        }
        if(shortened){data.context_shortened=true;message.content=JSON.stringify(data);}
      } catch {}
    }
    if(!shortened) throw Error('내용이 길어 한 번에 보내기 어려워요. 요청을 조금 나눠 주세요.');
  }
  return messages;
}
