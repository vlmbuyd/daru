import {cloudMessages} from './messages';
import {createClient, type SupabaseClient} from '@supabase/supabase-js';
export type CloudConfig = {url: string; publishableKey: string; ai: boolean};
let client: SupabaseClient | null = null;
let config: CloudConfig | null = null;
let accountActive = false;
export const setCloudAccountActive = (active: boolean) => { accountActive = active; };
export const cloudAIAvailable = () => accountActive && !!config?.ai;
export async function initializeCloud() {
  const env = import.meta.env || {};
  const url = env.VITE_SUPABASE_URL, publishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (url && publishableKey) config = {url, publishableKey, ai: !window.daru};
  else if (!window.daru) {
    try { const response = await fetch('/api/config', {cache: 'no-store',signal:AbortSignal.timeout(10_000)}); if (response.ok) config = await response.json(); } catch {}
  }
  if (!config?.url || !config.publishableKey || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(config.url)) { config = null; return null; }
  client ||= createClient(config.url, config.publishableKey, {auth: {flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true, storageKey: 'plop.auth'}});
  return client;
}
export const cloudClient = () => client;
export const cloudConfig = () => config;
export async function askCloud(history: {role: string; content: string}[], signal?: AbortSignal, kind: 'chat'|'recap' = 'chat') {
  const session = (await client?.auth.getSession())?.data.session;
  if (!session || !config?.ai) throw Error('로그인 후 AI 비서를 사용할 수 있어요.');
  const response = await fetch('/api/agent', {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`}, body: JSON.stringify({messages: cloudMessages(history), kind}), signal});
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(body.message || '잠시 연결하지 못했어요. 입력한 내용은 남아 있어요.');
  return String(body.reply || '');
}
