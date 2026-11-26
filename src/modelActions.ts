import {blank,validate,type Item} from './domain';

export function readSuggestion(reply:string, shared:Item[]):{text:string;draft?:Item}{
 let value;
 try { value=JSON.parse(reply.trim().replace(/^\x60\x60\x60(?:json)?\s*/,'').replace(/\s*\x60\x60\x60$/,'')); }
 catch { return {text:reply}; }
 if (!value || typeof value.message!=='string') return {text:reply};
 if(!value.action)return {text:value.message};
 const {action}=value;
 const target=shared.find(item=>item.id===action.id);
 const fail={text:'변경할 항목을 확인할 수 없어요. 원하는 날짜와 제목을 알려 주세요.'};
 if(action.op!=='create' && (action.op!=='update'||!target))return fail;
 const fields=action.fields;
 if(!fields||typeof fields!=='object'||Array.isArray(fields)||!Object.keys(fields).length||
   Object.keys(fields).some(key=>!['title','kind','date','time','duration','done'].includes(key)))return fail;
 const draft={...(action.op==='create'?blank():target),...fields,source:action.op==='create'?'ChatGPT 제안':target?.source};
 try{validate([draft]);}catch{return fail;}
 return {text:value.message,draft};
}
