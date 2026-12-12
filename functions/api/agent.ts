import {AGENT_RULES} from '../../src/rules';
import {RECAP_RULES} from '../../src/recapRules';
type Env = {SUPABASE_URL: string; SUPABASE_PUBLISHABLE_KEY: string; AI?: {run: (model: string, body: object) => Promise<{response?: string}>}};
const json = (message: string, status: number) => Response.json({message}, {status, headers:{'Cache-Control':'no-store'}});
export async function onRequestPost({request, env}: {request: Request; env: Env}) {
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return json('허용하지 않은 요청이에요.',403);
  if (!env.AI || !env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return json('AI 연결을 준비 중이에요. 기본 정리는 계속 사용할 수 있어요.',503);
  const authorization = request.headers.get('Authorization') || '';
  if (!authorization.startsWith('Bearer ') || authorization.length > 8192) return json('다시 로그인해 주세요.',401);
  const headers = {Authorization:authorization, apikey:env.SUPABASE_PUBLISHABLE_KEY};
  try {
  const user = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {headers,signal:AbortSignal.timeout(10_000)});
  if (!user.ok) return json('다시 로그인해 주세요.',401);
  // Bound the streamed request too; Content-Length alone is not trustworthy.
  const reader = request.body?.getReader();
  if (!reader) return json('메시지가 없어요.',400);
  let size = 0, text = ''; const decoder = new TextDecoder();
  while (true) {const {done,value} = await reader.read(); if(done)break; size += value.length; if(size > 100_000) {await reader.cancel(); return json('메시지를 조금 나눠 보내 주세요.',413);} text += decoder.decode(value,{stream:true});}
  text += decoder.decode();
  let messages: {role:string;content:string}[];
  let kind: 'chat'|'recap';
  try {const input = JSON.parse(text); messages = input.messages; kind = input.kind ?? 'chat'; if (kind !== 'chat' && kind !== 'recap') throw Error(); if(!Array.isArray(messages) || !messages.length || messages.length > 16 || messages.some(m => !['user','assistant'].includes(m.role) || typeof m.content !== 'string' || m.content.length > 48_000)) throw Error();} catch {return json('메시지 형식을 확인해 주세요.',400);}
  const quota = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/plop_take_ai_turn`, {method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(10_000)});
  if(!quota.ok) return json('사용량을 확인하지 못했어요. 잠시 뒤 다시 보내 주세요.',503);
  if(await quota.json() !== true) return json('오늘의 AI 사용량을 모두 썼어요. 일정 입력과 기본 정리는 계속 사용할 수 있어요.',429);
  try {
    const result = await env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', {messages:[{role:'system',content:kind==='recap'?RECAP_RULES:AGENT_RULES},...messages],max_tokens:3000,temperature:0.3});
    if(typeof result.response !== 'string' || result.response.length > 60_000) throw Error();
    return Response.json({reply:result.response},{headers:{'Cache-Control':'no-store'}});
  } catch {return json('AI가 잠시 답하지 못했어요. 입력한 내용은 남아 있어요.',503);}
  } catch {return json('연결을 확인하지 못했어요. 잠시 뒤 다시 보내 주세요.',503);}
}
